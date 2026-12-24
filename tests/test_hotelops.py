import os
from pathlib import Path
import sys
import unittest
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ops"))
import hotelops


@patch.dict(os.environ, HMS_ET_URL="https://et.example.org", HMS_SO_URL="https://so.example.org",
            HMS_MONITOR_PING="https://alerts.example.org/monitor", HMS_BACKUP_PING="https://alerts.example.org/backup",
            HMS_DRILL_PING="https://alerts.example.org/drill")
class Monitoring(unittest.TestCase):
    @patch.object(hotelops, "request")
    def test_both_countries_before_success(self, send):
        hotelops.job("monitor")
        self.assertEqual(send.call_args_list, [
            call("https://et.example.org/api/health"), call("https://so.example.org/api/health"),
            call("https://alerts.example.org/monitor", True)])

    @patch.object(hotelops, "request", side_effect=[TimeoutError(), None, None])
    def test_outage_alert(self, send):
        with self.assertRaises(RuntimeError):
            hotelops.job("monitor")
        self.assertEqual(send.call_args_list[-1], call("https://alerts.example.org/monitor/fail", True))
        self.assertEqual(send.call_count, 3)

    @patch.object(hotelops, "request")
    def test_backup_and_drill_failures(self, send):
        with patch.object(hotelops, "database", side_effect=RuntimeError()), patch.object(
            hotelops, "drill", side_effect=RuntimeError()
        ):
            for name in ("backup", "drill"):
                with self.assertRaises(RuntimeError):
                    hotelops.job(name)
                send.assert_called_with("https://alerts.example.org/" + name + "/fail", True)

    def test_reject_plaintext(self):
        with self.assertRaises(RuntimeError):
            hotelops.request("http://example.org")
        with patch.dict(os.environ, PGSSLMODE="disable", PGDATABASE="hms", PGUSER="hms", PGHOST="db"):
            with self.assertRaises(RuntimeError):
                hotelops.database()


if __name__ == "__main__":
    unittest.main()
