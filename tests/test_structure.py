import unittest
from indicators import aggregate,technical
class StructureTests(unittest.TestCase):
    def test_partial_bucket_excluded(self):
        rows=[[i*60000,10,12,9,11,1] for i in range(7)]
        out=aggregate(rows,60000,300000)
        self.assertEqual(len(out),1)
        self.assertEqual(out[0],[0,10,12,9,11,5])
    def test_flat(self):
        rows=[[i,10,10,10,10,1] for i in range(50)]
        v=technical(rows,[[i,10] for i in range(50)])
        self.assertEqual(v["rsi14"],50)
        self.assertEqual(v["adx14"],0)
