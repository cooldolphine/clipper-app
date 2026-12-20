#!/usr/bin/env python3
"""Collect how your uploads perform -> performance.json (the clipper reads it to learn what works).

Always: public numbers (views, likes, comments) with YT_API_KEY, normalised so a 3-day-old clip and a 30-day-old
clip can be compared: views per day, performance relative to YOUR recent median, likes+comments per 1,000 views.

Optional (labelled 'analytics'): with YT_ANALYTICS_REFRESH_TOKEN (needs the yt-analytics.readonly permission) it adds
average % viewed, average view duration, shares, subscribers gained and audience retention at 1 s, 3 s and 10 s.
Without it the numbers are only an ESTIMATE of quality, because views depend on timing, topic and luck.
Checks at most every 3 hours.
"""
import os
import re
import statistics
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

from publish import load_json, migrate_queue, migrate_status, parse_time, save_status_like, utcnow, write_atomic  # noqa: F401

STATUS, QUEUE, PERF = Path("status.json"), Path("queue.json"), Path("performance.json")
EVERY = timedelta(hours=3)
SCHEMA = 2


# ---------- pure helpers (unit tested) ----------
def iso_duration(s):
    """'PT1M5S' -> 65.0 seconds."""
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?", str(s or ""))
    if not m:
        return None
    d, h, mi, sec = (float(x or 0) for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + sec


def normalise(videos, now=None):
    """Adds age_days, views_per_day, relative (to the channel median) and engagement_per_1000. Returns the median."""
    now = now or utcnow()
    for v in videos:
        if v.get("views") is None or not v.get("published_at"):
            continue
        v["age_days"] = round(max(0.5, (now - parse_time(v["published_at"])).total_seconds() / 86400), 2)
        v["views_per_day"] = round(v["views"] / v["age_days"], 2)
        v["engagement_per_1000"] = round((v.get("likes", 0) + v.get("comments", 0)) / v["views"] * 1000, 2) if v["views"] else 0.0
    mature = [v["views_per_day"] for v in videos if v.get("views_per_day") is not None and v.get("age_days", 0) >= 1]
    median = statistics.median(mature) if len(mature) >= 3 else None
    for v in videos:
        if v.get("views_per_day") is not None:
            v["relative"] = round(v["views_per_day"] / median, 2) if median else None
    return median


def retention_at(rows, duration, seconds):
    """rows: [[elapsedVideoTimeRatio, audienceWatchRatio], ...]; share of viewers still watching at `seconds`."""
    if not rows or not duration:
        return None
    r = min(1.0, seconds / duration)
    pts = sorted((float(a), float(b)) for a, b in rows)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= r <= x1:
            return round(y0 + (y1 - y0) * ((r - x0) / (x1 - x0) if x1 > x0 else 0), 3)
    return round(pts[-1][1], 3) if r > pts[-1][0] else round(pts[0][1], 3)


# ---------- YouTube ----------
def public_stats(ids, key):
    out = {}
    for i in range(0, len(ids), 50):
        r = requests.get("https://www.googleapis.com/youtube/v3/videos",
                         params={"part": "statistics,contentDetails", "id": ",".join(ids[i:i + 50]), "key": key}, timeout=30)
        if r.status_code != 200:
            raise RuntimeError(f"YouTube answered {r.status_code}: {r.text[:200]}")
        for it in r.json().get("items", []):
            s = it.get("statistics", {})
            out[it["id"]] = {"views": int(s.get("viewCount", 0)), "likes": int(s.get("likeCount", 0)),
                             "comments": int(s.get("commentCount", 0)),
                             "duration_s": iso_duration(it.get("contentDetails", {}).get("duration"))}
    return out


def analytics_token():
    r = requests.post("https://oauth2.googleapis.com/token", data={
        "client_id": os.environ["YT_CLIENT_ID"], "client_secret": os.environ["YT_CLIENT_SECRET"],
        "refresh_token": os.environ["YT_ANALYTICS_REFRESH_TOKEN"], "grant_type": "refresh_token"}, timeout=30)
    return r.json().get("access_token")


def analytics_stats(videos, token, now=None):
    """Average % viewed, view duration, shares, subscribers gained, and retention at 1/3/10 s. Missing data stays missing."""
    now = now or utcnow()
    head = {"Authorization": f"Bearer {token}"}
    start = (now - timedelta(days=400)).strftime("%Y-%m-%d")
    end = now.strftime("%Y-%m-%d")
    out = {}
    ids = [v["video_id"] for v in videos]
    for i in range(0, len(ids), 100):
        r = requests.get("https://youtubeanalytics.googleapis.com/v2/reports", headers=head, timeout=30, params={
            "ids": "channel==MINE", "startDate": start, "endDate": end, "dimensions": "video",
            "metrics": "averageViewDuration,averageViewPercentage,shares,subscribersGained",
            "filters": "video==" + ",".join(ids[i:i + 100])})
        if r.status_code != 200:
            print(f"analytics: {r.status_code} {r.text[:150]}")
            return out
        cols = [c["name"] for c in r.json().get("columnHeaders", [])]
        for row in r.json().get("rows", []):
            d = dict(zip(cols, row))
            out[d["video"]] = {"avg_view_duration": round(float(d.get("averageViewDuration", 0)), 1),
                               "avg_view_pct": round(float(d.get("averageViewPercentage", 0)), 1),
                               "shares": int(d.get("shares", 0)), "subs_gained": int(d.get("subscribersGained", 0))}
    for v in videos:  # retention curve: only for clips with enough views (saves quota)
        if (v.get("views") or 0) < 100 or not v.get("duration_s") or v["video_id"] not in out:
            continue
        r = requests.get("https://youtubeanalytics.googleapis.com/v2/reports", headers=head, timeout=30, params={
            "ids": "channel==MINE", "startDate": start, "endDate": end, "dimensions": "elapsedVideoTimeRatio",
            "metrics": "audienceWatchRatio", "filters": f"video=={v['video_id']}"})
        if r.status_code == 200 and r.json().get("rows"):
            rows = r.json()["rows"]
            out[v["video_id"]]["retention"] = {f"s{t}": retention_at(rows, v["duration_s"], t) for t in (1, 3, 10)}
    return out


# ---------- main ----------
def main():
    key = os.environ.get("YT_API_KEY")
    if not key:
        print("No YT_API_KEY secret, skipping the performance check.")
        return 0
    perf = load_json(PERF, {"updated_at": None, "videos": []})
    if perf.get("updated_at") and utcnow() - parse_time(perf["updated_at"]) < EVERY:
        print("Checked recently, skipping.")
        return 0

    status, queue = migrate_status(load_json(STATUS, {})), {q["id"]: q for q in migrate_queue(load_json(QUEUE, []))}
    known = {v["video_id"]: v for v in perf.get("videos", [])}
    for qid, st in status.items():
        if st.get("state") != "uploaded" or not st.get("video_id"):
            continue
        item = queue.get(qid, {})
        published = st.get("publish_at") if st.get("scheduled") and st.get("publish_at") else st.get("uploaded_at")
        entry = known.setdefault(st["video_id"], {"video_id": st["video_id"]})
        entry.update(title=st.get("title") or item.get("title", ""), meta=st.get("meta") or item.get("meta") or {}, published_at=published)

    live = [v for v in known.values() if v.get("published_at") and parse_time(v["published_at"]) <= utcnow()]
    try:
        pub = public_stats([v["video_id"] for v in live], key)
    except RuntimeError as e:
        print(e)
        return 1
    for v in live:
        if v["video_id"] in pub:
            v.update(pub[v["video_id"]], checked_at=utcnow().isoformat(), source="public")
    analytics = False
    if os.environ.get("YT_ANALYTICS_REFRESH_TOKEN"):
        try:
            tok = analytics_token()
            if tok:
                for vid, d in analytics_stats(live, tok).items():
                    known[vid].update(d, source="analytics")
                    analytics = True
        except Exception as e:  # the extra data is optional: never fail the run for it
            print(f"analytics skipped: {type(e).__name__}")
    videos = sorted(known.values(), key=lambda v: v.get("published_at") or "", reverse=True)
    median = normalise(videos)
    write_atomic(PERF, {"schema_version": SCHEMA, "updated_at": utcnow().isoformat(), "median_views_per_day": median,
                        "analytics": analytics, "videos": videos})
    print(f"Updated numbers for {len(live)} videos" + (" (with analytics)." if analytics else " (public numbers only: an estimate)."))
    save_status_like(PERF)
    return 0


if __name__ == "__main__":
    sys.exit(main())
