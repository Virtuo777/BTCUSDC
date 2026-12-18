import unittest
from analysis import forecasts
from indicators import indicators
class ForecastTests(unittest.TestCase):
    def test_flat(self):
        s={"points":[[i,100] for i in range(60)],"partial":False,"source":"test"}
        f=forecasts({"1H":s})["1H"]
        self.assertEqual(f["direction"],"STABILIZACJA")
        self.assertIsNone(f["confidence"])
        self.assertLess(f["low_usdc"],100)
        self.assertGreater(f["high_usdc"],100)
    def test_short(self):
        self.assertEqual(forecasts({"1H":{"points":[[0,1]],"partial":False}})["1H"]["direction"],"BRAK PODSTAW")
