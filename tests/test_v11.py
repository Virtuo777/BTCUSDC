import unittest
from datetime import datetime,timezone
from calibration import calibrate
from paper import advance
from macro_calendar import parse_bea
from signals import signal
class V11Tests(unittest.TestCase):
    def test_calendar_timezone(self):
        rows=parse_bea("<table><tr><td>December 23 8:30 AM</td><td>News</td><td>GDP</td></tr></table>",2026,"https://www.bea.gov/news/schedule")
        self.assertEqual(rows[0]["utc"],"2026-12-23T13:30:00+00:00")
    def test_uncalibrated(self):
        f={"1H":{"direction":"WZROST"}}
        calibrate(f,[],datetime.now(timezone.utc))
        self.assertIsNone(f["1H"]["confidence"])
    def test_stop_first(self):
        p={"direction":"LONG","entry":100,"tp1":105,"tp2":110,"sl":95,"qty":10,"remaining":10,"net":0,"cursor":0,"tp1_hit":False}
        advance(p,[[0,100,111,94,105]])
        self.assertEqual(p["remaining"],0)
        self.assertLess(p["net"],-50)
    def test_no_signal(self):
        self.assertEqual(signal({})["direction"],"WSTRZYMAJ SIĘ")
