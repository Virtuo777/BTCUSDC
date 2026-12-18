import unittest
from comparison import compare,source_check
from indicators import ema
class ComparisonTests(unittest.TestCase):
    def test_change(self):
        old={"forecasts":{"1H":{"direction":"SPADEK"}}}
        new={"forecasts":{"1H":{"direction":"WZROST"}}}
        self.assertTrue(compare(new,old)["forecasts"]["1H"]["changed"])
    def test_no_source(self):
        self.assertEqual(source_check({})["status"],"Brak niezależnego porównania")
    def test_ema(self):
        self.assertEqual(ema([10]*20,20),10)
        self.assertIsNone(ema([10],20))
