import unittest
from market import validate
from analysis import forecasts

class EngineTests(unittest.TestCase):
    def test_valid(self):
        rows=[[0,10,12,9,11,1,59999],[60000,11,13,10,12,1,119999]]
        s=validate(rows,2,60000,90000)
        self.assertEqual(s["points"],[[0,11],[60000,12]])
        self.assertEqual(s["low"],9)
        self.assertEqual(s["high"],13)
        self.assertTrue(s["partial"])
    def test_gap(self):
        with self.assertRaises(ValueError):
            validate([[0,10,12,9,11,1,59999],[120000,11,13,10,12,1,179999]],2,60000,130000)
    def test_missing(self):
        self.assertEqual(forecasts({})["30D"]["direction"],"BRAK PODSTAW")
