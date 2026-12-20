import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import stats as st

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)


def vid(vid_id, views, days, likes=0, comments=0):
    return {"video_id": vid_id, "views": views, "likes": likes, "comments": comments, "published_at": (NOW - timedelta(days=days)).isoformat()}


class StatsTests(unittest.TestCase):
    def test_iso_duration(self):
        self.assertEqual(st.iso_duration("PT58S"), 58.0)
        self.assertEqual(st.iso_duration("PT1M5S"), 65.0)
        self.assertEqual(st.iso_duration("PT1H2M3S"), 3723.0)
        self.assertIsNone(st.iso_duration("nonsense"))

    def test_views_are_compared_per_day_and_to_your_median(self):
        vs = [vid("a", 1000, 10), vid("b", 600, 3), vid("c", 100, 10), vid("d", 5000, 0.2, likes=100, comments=20), vid("e", 0, 4)]
        median = st.normalise(vs, NOW)
        by = {v["video_id"]: v for v in vs}
        self.assertEqual(by["a"]["views_per_day"], 100.0)
        self.assertEqual(by["b"]["views_per_day"], 200.0)
        self.assertEqual(median, 55.0)                        # median of 100, 200, 10 and 0; d is under a day old: too new to count
        self.assertEqual(by["b"]["relative"], 3.64)
        self.assertEqual(by["c"]["relative"], 0.18)
        self.assertEqual(by["d"]["engagement_per_1000"], 24.0)
        self.assertEqual(by["e"]["engagement_per_1000"], 0.0)

    def test_no_baseline_with_too_few_videos(self):
        vs = [vid("a", 100, 5), vid("b", 50, 6)]
        self.assertIsNone(st.normalise(vs, NOW))
        self.assertIsNone(vs[0]["relative"])

    def test_retention_interpolates(self):
        rows = [[0.0, 1.0], [0.1, 0.8], [0.5, 0.4], [1.0, 0.2]]
        self.assertEqual(st.retention_at(rows, 50, 5), 0.8)       # 5 s of 50 s = 0.1
        self.assertEqual(st.retention_at(rows, 50, 15), 0.6)      # 0.3 is halfway between 0.1 (0.8) and 0.5 (0.4)
        self.assertIsNone(st.retention_at([], 50, 5))

    def test_analytics_parse(self):
        calls = []

        class R:
            def __init__(self, js, code=200):
                self.status_code, self._j, self.text = code, js, ""

            def json(self):
                return self._j

        def fake_get(url, headers=None, params=None, timeout=0):
            calls.append(params["dimensions"])
            if params["dimensions"] == "video":
                return R({"columnHeaders": [{"name": "video"}, {"name": "averageViewDuration"}, {"name": "averageViewPercentage"}, {"name": "shares"}, {"name": "subscribersGained"}],
                          "rows": [["v1", 31.5, 72.4, 9, 3]]})
            return R({"rows": [[0.0, 1.0], [0.5, 0.5], [1.0, 0.2]]})

        st.requests.get = fake_get
        vids = [{"video_id": "v1", "views": 500, "duration_s": 40.0}, {"video_id": "v2", "views": 10, "duration_s": 40.0}]
        out = st.analytics_stats(vids, "TOKEN", NOW)
        self.assertEqual(out["v1"]["avg_view_pct"], 72.4)
        self.assertEqual(out["v1"]["shares"], 9)
        self.assertIn("s3", out["v1"]["retention"])
        self.assertNotIn("v2", out)                                # no data: stays missing, nothing invented
        self.assertEqual(calls.count("elapsedVideoTimeRatio"), 1)  # retention only for clips with enough views


if __name__ == "__main__":
    unittest.main()
