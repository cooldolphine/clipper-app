#!/usr/bin/env python3
"""Upload queued clips to YouTube. Runs every 15 minutes on GitHub Actions.

Files (all written atomically, all carry a schema version):
  queue.json    the schedule, written by the phone app            {"schema_version": 2, "items": [...]}
  status.json   what happened to each item, written here          {"schema_version": 2, "items": {id: {...}}}
  control.json  pause switch and daily limit, written by the app  {"schema_version": 1, "paused": false, "daily_limit": 0}
  archive.json  old finished items, moved here after 60 days

Safety rules:
  * at most once: an item is marked "uploading" and pushed BEFORE the upload starts. If a run dies in between,
    the item becomes "check" (look in YouTube Studio) and is never uploaded again automatically.
  * paused: nothing is uploaded while control.json says paused.
  * daily limit: no more than N uploads in 24 hours, when N is set.
  * corrupt files are set aside and replaced from the last backup instead of crashing every run.
Scheduled clips are uploaded as PRIVATE with a publish time, so YouTube makes them public at that exact minute.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

QUEUE, STATUS, CONTROL, ARCHIVE = Path("queue.json"), Path("status.json"), Path("control.json"), Path("archive.json")
SCHEMA = 2
MAX_ATTEMPTS = 3
CLAIM_TIMEOUT = timedelta(minutes=15)
ARCHIVE_AFTER = timedelta(days=60)


# ---------- small helpers ----------
def utcnow():
    return datetime.now(timezone.utc)


def parse_time(s):
    d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def idem_key(item):
    """Same item + same version = same key, so a retry can never be mistaken for a new upload."""
    return hashlib.sha1(f"{item['id']}:{item.get('rev', 1)}".encode()).hexdigest()[:16]


def to_publish_at(when, now=None, min_lead=timedelta(minutes=2)):
    """-> (scheduled?, publishAt string for YouTube or None). A time in the past (or almost now) means 'public now'."""
    now = now or utcnow()
    if not when:
        return False, None
    t = parse_time(when)
    if t <= now + min_lead:
        return False, None
    return True, t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


# ---------- files: atomic writes, versions, corruption ----------
def write_atomic(path, data):
    path = Path(path)
    fd, tmp = tempfile.mkstemp(dir=path.parent or ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=1, ensure_ascii=False)
        os.replace(tmp, path)  # a crash never leaves half a file
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def load_json(path, default):
    """Read a JSON file. A corrupt file is set aside and the last backup (if any) is used instead."""
    path = Path(path)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default
    except ValueError:
        stamp = utcnow().strftime("%Y%m%d%H%M%S")
        shutil.move(str(path), f"{path}.corrupt-{stamp}")
        print(f"warning: {path} was damaged; kept as {path}.corrupt-{stamp}")
        bak = Path(f"{path}.bak")
        try:
            return json.loads(bak.read_text(encoding="utf-8"))
        except Exception:
            return default


def migrate_queue(raw):
    """Old format: a plain list. New: {"schema_version": 2, "items": [...]}."""
    items = raw if isinstance(raw, list) else (raw or {}).get("items", [])
    return [q for q in items if isinstance(q, dict) and q.get("id")]


def migrate_status(raw):
    """Old format: a plain {id: record}. New: {"schema_version": 2, "items": {id: record}}."""
    if isinstance(raw, dict) and "items" in raw and isinstance(raw["items"], dict):
        return raw["items"]
    return {k: v for k, v in (raw or {}).items() if isinstance(v, dict)} if isinstance(raw, dict) else {}


def load_control():
    c = load_json(CONTROL, {})
    try:
        limit = max(0, int(c.get("daily_limit", 0)))
    except (TypeError, ValueError):
        limit = 0
    return {"paused": bool(c.get("paused", False)), "daily_limit": limit}


# ---------- git ----------
def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True)


def save_status(status):
    """Write status.json (keeping a backup) and push it, so an upload is never repeated."""
    if STATUS.exists():
        shutil.copy2(STATUS, f"{STATUS}.bak")
    write_atomic(STATUS, {"schema_version": SCHEMA, "items": status})
    git("config", "user.name", "clipper-bot")
    git("config", "user.email", "bot@users.noreply.github.com")
    for name in ("status.json", "archive.json", "queue.json"):  # only files that exist: one missing name would make git add save nothing
        if Path(name).exists():
            git("add", name)
    if git("diff", "--cached", "--quiet").returncode == 0:
        return True
    git("commit", "-m", "update post status")
    for _ in range(4):
        git("pull", "--rebase", "--autostash")
        if git("push").returncode == 0:
            return True
    print("  warning: could not push status.json")
    return False


def save_status_like(path):
    """Commit and push one data file (used by stats.py for performance.json)."""
    git("config", "user.name", "clipper-bot")
    git("config", "user.email", "bot@users.noreply.github.com")
    git("add", str(path))
    if git("diff", "--cached", "--quiet").returncode == 0:
        return True
    git("commit", "-m", f"update {path}")
    for _ in range(4):
        git("pull", "--rebase", "--autostash")
        if git("push").returncode == 0:
            return True
    print(f"  warning: could not push {path}")
    return False


# ---------- YouTube ----------
def err_text(r):
    try:
        e = r.json()["error"]
        reason = (e.get("errors") or [{}])[0].get("reason", "")
        return f"YouTube error {r.status_code}: {e.get('message', '')} ({reason})"
    except Exception:
        return f"YouTube error {r.status_code}: {r.text[:200]}"


def access_token():
    r = requests.post("https://oauth2.googleapis.com/token", data={
        "client_id": os.environ["YT_CLIENT_ID"],
        "client_secret": os.environ["YT_CLIENT_SECRET"],
        "refresh_token": os.environ["YT_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }, timeout=30)
    j = r.json()
    if "access_token" not in j:
        raise RuntimeError("YouTube sign-in failed: " + j.get("error_description", j.get("error", "unknown")))
    return j["access_token"]


def fetch_clip(item, dest):
    """Download the clip from the (possibly private) clipper repo's release."""
    repo = item["repo"]
    h = {"Authorization": f"Bearer {os.environ['CLIPPER_READ_TOKEN']}", "Accept": "application/vnd.github+json"}
    rel = requests.get(f"https://api.github.com/repos/{repo}/releases/tags/run-{item['run']}", headers=h, timeout=30)
    if rel.status_code == 404:
        raise RuntimeError(f"Release run-{item['run']} was not found (old releases are deleted automatically).")
    rel.raise_for_status()
    asset = next((a for a in rel.json()["assets"] if a["name"] == item["file"]), None)
    if not asset:
        raise RuntimeError(f"Clip {item['file']} is not in release run-{item['run']}.")
    with requests.get(asset["url"], headers={**h, "Accept": "application/octet-stream"}, stream=True, timeout=300) as r:
        r.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)


def clean_tags(tags):
    out, total, seen = [], 0, set()
    for t in tags:
        t = re.sub(r"[<>]", "", str(t)).strip()
        if not t or t.lower() in seen:
            continue
        cost = len(t) + (2 if " " in t else 0) + 1
        if total + cost > 480:
            break
        out.append(t)
        seen.add(t.lower())
        total += cost
    return out


def build_body(item, now=None):
    scheduled, publish_at = to_publish_at(item.get("when"), now)
    state = {"privacyStatus": "private" if scheduled else "public", "selfDeclaredMadeForKids": False}
    if scheduled:
        state["publishAt"] = publish_at
    title = re.sub(r"[<>]", "", item["title"]).strip()[:100]
    if not title:
        raise RuntimeError("The title is empty.")
    return {"snippet": {"title": title, "description": re.sub(r"[<>]", "", item.get("description", ""))[:4800],
                        "tags": clean_tags(item.get("tags", [])), "categoryId": "20"}, "status": state}, scheduled, publish_at


def upload(item, path, token):
    body, scheduled, publish_at = build_body(item)
    size = path.stat().st_size
    init = requests.post(
        "https://www.googleapis.com/upload/youtube/v3/videos",
        params={"uploadType": "resumable", "part": "snippet,status"},
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json; charset=UTF-8",
                 "X-Upload-Content-Length": str(size), "X-Upload-Content-Type": "video/mp4"},
        data=json.dumps(body), timeout=60)
    if init.status_code != 200:
        raise RuntimeError(err_text(init))
    with open(path, "rb") as f:
        up = requests.put(init.headers["Location"], data=f,
                          headers={"Content-Length": str(size), "Content-Type": "video/mp4"}, timeout=900)
    if up.status_code not in (200, 201):
        raise RuntimeError(err_text(up))
    return up.json()["id"], scheduled, publish_at


# ---------- what to do ----------
def attempts_so_far(item, status):
    st = status.get(item["id"], {})
    return st.get("attempts", 0) if st.get("rev") == item.get("rev", 1) else 0


def todo(item, status):
    """Should this item be uploaded now? 'uploading' and 'check' are never retried by themselves."""
    if item.get("platform") != "youtube":
        return False
    st = status.get(item["id"], {})
    if st.get("rev") == item.get("rev", 1) and st.get("state") in ("uploaded", "uploading", "check"):
        return False
    return attempts_so_far(item, status) < MAX_ATTEMPTS


def settle_stale_claims(status, now):
    """An item still 'uploading' long after it started was interrupted: the upload may or may not have happened."""
    changed = False
    for st in status.values():
        if st.get("state") == "uploading" and st.get("started_at") and now - parse_time(st["started_at"]) > CLAIM_TIMEOUT:
            st["state"] = "check"
            st["error"] = "The upload was interrupted. Check YouTube Studio; tap Retry only if the video is not there."
            changed = True
    return changed


def uploaded_last_24h(status, now):
    return sum(1 for st in status.values() if st.get("state") == "uploaded" and st.get("uploaded_at")
               and now - parse_time(st["uploaded_at"]) < timedelta(hours=24))


def rotate(queue, status, now):
    """Move finished items older than 60 days out of the live files. Returns (queue, status, archived records)."""
    keep, archived = [], []
    for q in queue:
        st = status.get(q["id"], {})
        if st.get("state") == "uploaded" and st.get("uploaded_at") and now - parse_time(st["uploaded_at"]) > ARCHIVE_AFTER:
            archived.append({"item": q, "status": st})
        else:
            keep.append(q)
    gone = {a["item"]["id"] for a in archived}
    return keep, {k: v for k, v in status.items() if k not in gone}, archived


def main():
    now = utcnow()
    queue = migrate_queue(load_json(QUEUE, []))
    status = migrate_status(load_json(STATUS, {}))
    control = load_control()
    live = {q["id"] for q in queue}
    status = {k: v for k, v in status.items() if k in live}  # forget removed items
    changed = settle_stale_claims(status, now)
    queue, status, archived = rotate(queue, status, now)
    if archived:
        old = load_json(ARCHIVE, {"schema_version": 1, "items": []})
        write_atomic(ARCHIVE, {"schema_version": 1, "items": (old.get("items", []) + archived)[-500:]})
        write_atomic(QUEUE, {"schema_version": SCHEMA, "items": queue})
        changed = True
        print(f"archived {len(archived)} finished item(s)")
    work = [q for q in queue if todo(q, status)]
    print(f"{len(queue)} in the queue, {len(work)} waiting" + (" (uploads are PAUSED)" if control["paused"] else ""))
    if control["paused"] or not work:
        if changed:
            save_status(status)
        return 0
    if control["daily_limit"]:
        room = max(0, control["daily_limit"] - uploaded_last_24h(status, now))
        if room < len(work):
            print(f"daily limit of {control['daily_limit']} reached: {len(work) - room} item(s) wait for tomorrow")
        work = work[:room]
        if not work:
            if changed:
                save_status(status)
            return 0

    failed = 0
    try:
        token = access_token()
    except Exception as e:
        for it in work:
            status[it["id"]] = {"state": "failed", "error": str(e)[:300], "rev": it.get("rev", 1), "attempts": attempts_so_far(it, status) + 1}
        save_status(status)
        print(e)
        return 1

    for it in work:
        print(f"\nUploading: {it['title']}")
        prev_attempts = attempts_so_far(it, status)
        # 1) claim it and make that durable BEFORE uploading (at most once)
        status[it["id"]] = {"state": "uploading", "started_at": utcnow().isoformat(), "rev": it.get("rev", 1),
                            "attempts": prev_attempts + 1, "idem": idem_key(it)}
        if not save_status(status):
            print("  could not save the claim, so it will not be uploaded now (nothing is lost)")
            status[it["id"]] = {"state": "failed", "error": "Could not save progress to GitHub; will try again.", "rev": it.get("rev", 1), "attempts": prev_attempts}
            continue
        try:
            with tempfile.TemporaryDirectory() as tmp:
                clip = Path(tmp) / "clip.mp4"
                fetch_clip(it, clip)
                vid, scheduled, publish_at = upload(it, clip, token)
            status[it["id"]] = {"state": "uploaded", "video_id": vid, "url": f"https://youtu.be/{vid}",
                                "scheduled": scheduled, "publish_at": publish_at, "rev": it.get("rev", 1),
                                "uploaded_at": utcnow().isoformat(), "title": it.get("title", ""), "meta": it.get("meta") or {},
                                "idem": idem_key(it)}
            print(f"  done: https://youtu.be/{vid}" + (f" (goes public {publish_at})" if scheduled else ""))
        except Exception as e:
            failed += 1
            status[it["id"]] = {"state": "failed", "error": str(e)[:300], "rev": it.get("rev", 1), "attempts": prev_attempts + 1}
            print(f"  failed: {e}")
        save_status(status)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
