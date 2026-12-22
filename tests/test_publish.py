import json
import os
import sys
import tempfile
import types
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import publish as pb

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)
REAL_GIT = pb.git   # the other tests replace pb.git with a fake; this one keeps the real thing


def item(i="a", rev=1, when=None, platform="youtube"):
    return {"id": i, "platform": platform, "repo": "o/r", "run": 5, "file": "x_clip_01.mp4", "title": f"Title {i}", "description": "d",
            "tags": ["a", "A", "b<c>"], "when": when, "rev": rev}


class PureTests(unittest.TestCase):
    def test_publish_time_conversion(self):
        future = (NOW + timedelta(hours=5)).isoformat()
        self.assertEqual(pb.to_publish_at(future, NOW), (True, "2026-12-03T17:00:00.000Z"))
        self.assertEqual(pb.to_publish_at((NOW - timedelta(hours=1)).isoformat(), NOW), (False, None))      # past: now
        self.assertEqual(pb.to_publish_at((NOW + timedelta(seconds=60)).isoformat(), NOW), (False, None))   # too close: now
        self.assertEqual(pb.to_publish_at(None, NOW), (False, None))
        ist = "2026-12-03T23:30:00+05:30"                                                                    # time zones are honoured
        self.assertEqual(pb.to_publish_at(ist, NOW), (True, "2026-12-03T18:00:00.000Z"))

    def test_private_when_scheduled_public_when_not(self):
        body, scheduled, at = pb.build_body(item(when=(NOW + timedelta(hours=2)).isoformat()), NOW)
        self.assertEqual((body["status"]["privacyStatus"], scheduled), ("private", True))
        self.assertEqual(body["status"]["publishAt"], at)
        body, scheduled, _ = pb.build_body(item(), NOW)
        self.assertEqual((body["status"]["privacyStatus"], scheduled), ("public", False))
        self.assertEqual(body["snippet"]["tags"], ["a", "bc"])         # de-duplicated, angle brackets removed

    def test_idempotency_key(self):
        self.assertEqual(pb.idem_key(item("a", 1)), pb.idem_key(item("a", 1)))
        self.assertNotEqual(pb.idem_key(item("a", 1)), pb.idem_key(item("a", 2)))
        self.assertNotEqual(pb.idem_key(item("a", 1)), pb.idem_key(item("b", 1)))

    def test_migrations_accept_old_and_new_formats(self):
        self.assertEqual(len(pb.migrate_queue([item("a"), "junk", {"nope": 1}])), 1)
        self.assertEqual(len(pb.migrate_queue({"schema_version": 2, "items": [item("a"), item("b")]})), 2)
        self.assertEqual(pb.migrate_queue(None), [])
        self.assertEqual(pb.migrate_status({"a": {"state": "uploaded"}}), {"a": {"state": "uploaded"}})
        self.assertEqual(pb.migrate_status({"schema_version": 2, "items": {"a": {"state": "failed"}}}), {"a": {"state": "failed"}})
        self.assertEqual(pb.migrate_status(None), {})

    def test_todo_rules(self):
        st = {"a": {"state": "uploaded", "rev": 1}, "b": {"state": "uploading", "rev": 1}, "c": {"state": "check", "rev": 1},
              "d": {"state": "failed", "rev": 1, "attempts": 3}, "e": {"state": "failed", "rev": 1, "attempts": 1}}
        self.assertFalse(pb.todo(item("a"), st))
        self.assertFalse(pb.todo(item("b"), st))          # claimed: never uploaded again by itself
        self.assertFalse(pb.todo(item("c"), st))          # needs a human look
        self.assertFalse(pb.todo(item("d"), st))          # three failures
        self.assertTrue(pb.todo(item("d", rev=2), st))    # editing / retrying starts fresh
        self.assertTrue(pb.todo(item("e"), st))
        self.assertTrue(pb.todo(item("new"), st))
        self.assertFalse(pb.todo(item("z", platform="instagram"), st))
        self.assertTrue(pb.todo(item("a", rev=2), st))    # a retry of an item the user asked to redo

    def test_stale_claims_become_check(self):
        st = {"a": {"state": "uploading", "started_at": (NOW - timedelta(minutes=30)).isoformat()},
              "b": {"state": "uploading", "started_at": (NOW - timedelta(minutes=2)).isoformat()}}
        self.assertTrue(pb.settle_stale_claims(st, NOW))
        self.assertEqual((st["a"]["state"], st["b"]["state"]), ("check", "uploading"))

    def test_daily_limit_count(self):
        st = {"a": {"state": "uploaded", "uploaded_at": (NOW - timedelta(hours=3)).isoformat()},
              "b": {"state": "uploaded", "uploaded_at": (NOW - timedelta(hours=30)).isoformat()}, "c": {"state": "failed"}}
        self.assertEqual(pb.uploaded_last_24h(st, NOW), 1)

    def test_rotation_moves_only_old_finished_items(self):
        q = [item("old"), item("new"), item("waiting")]
        st = {"old": {"state": "uploaded", "uploaded_at": (NOW - timedelta(days=90)).isoformat()},
              "new": {"state": "uploaded", "uploaded_at": (NOW - timedelta(days=5)).isoformat()}}
        keep, st2, archived = pb.rotate(q, st, NOW)
        self.assertEqual([x["id"] for x in keep], ["new", "waiting"])
        self.assertEqual([a["item"]["id"] for a in archived], ["old"])
        self.assertNotIn("old", st2)


class FileTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cwd = os.getcwd()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.cwd)
        self.tmp.cleanup()

    def test_atomic_write_leaves_no_partial_file(self):
        pb.write_atomic("f.json", {"a": 1})
        with self.assertRaises(TypeError):
            pb.write_atomic("f.json", {"a": object()})       # cannot be saved
        self.assertEqual(json.loads(Path("f.json").read_text()), {"a": 1})   # the old file is untouched
        self.assertEqual([p.name for p in Path(".").iterdir() if p.suffix == ".tmp"], [])

    def test_corrupt_file_is_set_aside_and_backup_used(self):
        Path("status.json").write_text("{broken")
        Path("status.json.bak").write_text(json.dumps({"x": {"state": "uploaded"}}))
        self.assertEqual(pb.load_json("status.json", {}), {"x": {"state": "uploaded"}})
        self.assertTrue(any(p.name.startswith("status.json.corrupt-") for p in Path(".").iterdir()))
        Path("queue.json").write_text("nope")
        self.assertEqual(pb.load_json("queue.json", []), [])           # no backup: start fresh, never crash

    def test_control_defaults_and_bad_values(self):
        self.assertEqual(pb.load_control(), {"paused": False, "daily_limit": 0})
        Path("control.json").write_text(json.dumps({"paused": True, "daily_limit": "3"}))
        self.assertEqual(pb.load_control(), {"paused": True, "daily_limit": 3})
        Path("control.json").write_text(json.dumps({"daily_limit": "many"}))
        self.assertEqual(pb.load_control()["daily_limit"], 0)


class RealGitTests(unittest.TestCase):
    """The claim must really reach GitHub, with only status.json present (no archive.json, as in a normal repo)."""

    def test_status_is_committed_and_pushed_even_without_archive_json(self):
        import subprocess
        pb.git = REAL_GIT
        with tempfile.TemporaryDirectory() as d:
            remote, work = os.path.join(d, "remote.git"), os.path.join(d, "work")
            run = lambda *a, cwd=None: subprocess.run(a, cwd=cwd, capture_output=True, text=True, check=True)
            run("git", "init", "--bare", "-b", "main", remote)
            run("git", "clone", remote, work)
            run("git", "config", "user.email", "t@t", cwd=work)
            run("git", "config", "user.name", "t", cwd=work)
            Path(work, "README.md").write_text("x")
            run("git", "add", "-A", cwd=work)
            run("git", "commit", "-m", "init", cwd=work)
            run("git", "push", "origin", "HEAD:main", cwd=work)
            cwd = os.getcwd()
            os.chdir(work)
            try:
                self.assertFalse(Path("archive.json").exists())
                self.assertTrue(pb.save_status({"a": {"state": "uploading"}}))
            finally:
                os.chdir(cwd)
            shown = run("git", "--git-dir", remote, "show", "main:status.json").stdout
            self.assertEqual(json.loads(shown)["items"]["a"]["state"], "uploading")     # it is on the remote

    def test_a_failed_push_is_reported_not_hidden(self):
        pb.git = REAL_GIT
        with tempfile.TemporaryDirectory() as d:
            cwd = os.getcwd()
            os.chdir(d)
            try:
                import subprocess
                subprocess.run(["git", "init", "-q", "-b", "main"], check=True)
                self.assertFalse(pb.save_status({}))       # there is no remote: the push fails, and the caller is told
            finally:
                os.chdir(cwd)


class RunTests(unittest.TestCase):
    """The whole upload loop with a fake YouTube and a fake git."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cwd = os.getcwd()
        os.chdir(self.tmp.name)
        self.uploads = []
        self.now = NOW
        pb.utcnow = lambda: self.now
        pb.git = lambda *a: types.SimpleNamespace(returncode=0, stdout="", stderr="")
        pb.access_token = lambda: "TOKEN"

        def fake_fetch(it, dest):
            Path(dest).write_bytes(b"video")

        def fake_upload(it, path, token):
            self.uploads.append(it["id"])
            return f"VID_{it['id']}", False, None

        pb.fetch_clip, pb.upload = fake_fetch, fake_upload

    def tearDown(self):
        os.chdir(self.cwd)
        self.tmp.cleanup()

    def queue(self, *items):
        pb.write_atomic("queue.json", {"schema_version": 2, "items": list(items)})

    def status(self):
        return pb.migrate_status(json.loads(Path("status.json").read_text()))

    def test_uploads_each_item_once(self):
        self.queue(item("a"), item("b"))
        self.assertEqual(pb.main(), 0)
        self.assertEqual(self.uploads, ["a", "b"])
        self.assertEqual(self.status()["a"]["state"], "uploaded")
        self.assertEqual(pb.main(), 0)
        self.assertEqual(self.uploads, ["a", "b"])                     # the second run does nothing

    def test_crash_after_claim_is_never_uploaded_again(self):
        self.queue(item("a"))

        def dies(it, dest):
            raise SystemExit("runner killed")

        pb.fetch_clip = dies
        with self.assertRaises(SystemExit):
            pb.main()
        self.assertEqual(self.status()["a"]["state"], "uploading")     # the claim was saved BEFORE the work began
        pb.fetch_clip = lambda it, dest: Path(dest).write_bytes(b"v")
        self.now = NOW + timedelta(minutes=5)
        pb.main()
        self.assertEqual(self.uploads, [])                             # fresh claim: left alone
        self.now = NOW + timedelta(minutes=40)
        pb.main()
        self.assertEqual(self.status()["a"]["state"], "check")         # becomes 'check', needs a human
        self.assertEqual(self.uploads, [])
        pb.write_atomic("queue.json", {"schema_version": 2, "items": [item("a", rev=2)]})   # the user taps Retry
        pb.main()
        self.assertEqual(self.uploads, ["a"])

    def test_paused_uploads_nothing(self):
        self.queue(item("a"))
        pb.write_atomic("control.json", {"schema_version": 1, "paused": True, "daily_limit": 0})
        self.assertEqual(pb.main(), 0)
        self.assertEqual(self.uploads, [])
        pb.write_atomic("control.json", {"schema_version": 1, "paused": False, "daily_limit": 0})
        pb.main()
        self.assertEqual(self.uploads, ["a"])

    def test_daily_limit(self):
        self.queue(item("a"), item("b"), item("c"))
        pb.write_atomic("control.json", {"schema_version": 1, "paused": False, "daily_limit": 2})
        pb.main()
        self.assertEqual(self.uploads, ["a", "b"])
        pb.main()
        self.assertEqual(self.uploads, ["a", "b"])                     # still within the same 24 h
        self.now = NOW + timedelta(hours=25)
        pb.main()
        self.assertEqual(self.uploads, ["a", "b", "c"])

    def test_failures_stop_after_three_and_old_queue_format_still_works(self):
        Path("queue.json").write_text(json.dumps([item("a")]))         # the old plain-list format
        calls = []

        def boom(it, path, token):
            calls.append(1)
            raise RuntimeError("quota")

        pb.upload = boom
        for _ in range(5):
            pb.main()
        self.assertEqual(len(calls), 3)
        self.assertEqual(self.status()["a"]["state"], "failed")
        self.assertIn("quota", self.status()["a"]["error"])


if __name__ == "__main__":
    unittest.main()
