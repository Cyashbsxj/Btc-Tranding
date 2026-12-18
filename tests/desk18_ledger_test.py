import pathlib
import sys
import tempfile
import unittest
from decimal import Decimal
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from desk18_ledger import Ledger

H=3_600_000

def cfg(mode="net",recovery="auto",initial="10000",fee="0.001"):
    return {"mode":mode,"recovery":recovery,"initial":initial,"leverage":"1","fee":fee,"slippage":"0",
     "rules":{"A":{"period":H,"version":"v1a","weight":".5"},"B":{"period":H,"version":"v1b","weight":".5"}}}

def batch(a,b):
    return {"A":{"qty":a,"version":"v1a","reason":"fixed long model"},
            "B":{"qty":b,"version":"v1b","reason":"fixed short model"}}

class Portfolio(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path=pathlib.Path(self.temp.name)/"isolated.sqlite"
        self.db=Ledger(self.path)
    def add(self,key,c=None):
        self.db.create(key,c or cfg());self.db.action(key,"start")
    def test_t1_t4_modes_and_fees(self):
        self.add("net");self.add("split",cfg("hedged"))
        marks=[20000,21000,22000,23000]
        rows=[(10_000_000,-6_000_000),(10_000_000,-6_000_000),(10_000_000,0),(0,0)]
        net=[(4_000_000,0,1),(4_000_000,0,0),(10_000_000,0,1),(0,0,1)]
        split=[(10_000_000,6_000_000,2),(10_000_000,6_000_000,0),(10_000_000,0,1),(0,0,1)]
        for i,((a,b),px) in enumerate(zip(rows,marks),1):
            for key,expect in (("net",net),("split",split)):
                q=self.db.step(key,i*H,px,batch(a,b))
                self.assertEqual((q["long"],q["short"],len(q["fills"])),expect[i-1])
        self.assertEqual(self.db.log("net")[-1]["fees"],"4.420000")
        self.assertEqual(self.db.log("split")[-1]["fees"],"6.820000")
    def test_net_full_offset_order_invariance_and_duplicate(self):
        self.add("x");a=batch(5_000_000,-5_000_000)
        r=self.db.step("x",H,20000,a)
        self.assertFalse(r["fills"]);self.assertEqual(r["fees"],"0.000000")
        self.assertEqual(self.db.step("x",H,20000,dict(reversed(list(a.items())))),r)
        with self.assertRaisesRegex(ValueError,"different inputs"):
            self.db.step("x",H,20000,batch(5_000_001,-5_000_000))
        self.assertEqual(len(self.db.log("x")),1)
    def test_mixed_restart_interrupted_recovery_and_isolation(self):
        for key,recovery in (("expected","auto"),("auto","auto"),("manual","manual"),("paused","auto")):
            c=cfg(recovery=recovery)
            if key=="auto":
                c["mode"]="independent";c["rules"].pop("B");c["rules"]["A"]["weight"]="1"
            self.add(key,c)
            first=batch(8_000_000,0)
            if key=="auto":first.pop("B")
            self.db.step(key,H,20000,first)
        self.db.action("paused","pause")
        for i,px in [(2,21000),(3,22000)]:
            self.db.step("expected",i*H,px,batch(i*1_000_000,0))
        self.db.action("expected","pause")
        self.db=Ledger(self.path)
        st=self.db.prepare_restart(H+34)
        self.assertEqual((st["auto"],st["manual"],st["paused"]),("recovering","pending","paused"))
        with self.assertRaisesRegex(ValueError,"not executing"):
            self.db.step("manual",2*H,21000,batch(2_000_000,0))
        r=self.db.step("auto",2*H,21000,{"A":batch(2_000_000,0)["A"]})
        self.assertTrue(r["recovery"])
        self.db=Ledger(self.path);self.db.prepare_restart(2*H+7)
        self.assertEqual(self.db.step("auto",2*H,21000,{"A":batch(2_000_000,0)["A"]}),r)
        self.db.step("auto",3*H,22000,{"A":batch(3_000_000,0)["A"]})
        self.db.action("auto","verified",3*H)
        self.assertEqual(self.db.inspect("manual")[1]["last"],H)
        self.db.action("manual","catchup")
        for i,px in [(2,21000),(3,22000)]:
            self.db.step("manual",i*H,px,batch(i*1_000_000,0))
        states=[self.db.inspect(k)[1] for k in ("expected","auto","manual")]
        for field in ["fees","cash","last","long","short","pnl"]:
            self.assertEqual(states[0][field],states[1][field])
            self.assertEqual(states[0][field],states[2][field])
        self.assertEqual(len(self.db.log("manual")),3)
    def test_missing_history_and_skip(self):
        self.add("x",cfg(recovery="manual"));self.db.step("x",H,20000,batch(0,0));self.db.prepare_restart(H+2)
        self.db.action("x","catchup")
        with self.assertRaisesRegex(ValueError,"Missing prior"):
            self.db.step("x",3*H,20000,batch(0,0))
        self.assertEqual(len(self.db.log("x")),1)
        s=self.db.action("x","skip",3*H)
        self.assertEqual(s["skip"],[{"after":H,"through":3*H}])
        self.db.step("x",4*H,20000,batch(0,0))
    def test_shared_equity_and_distinct_cycles(self):
        small=cfg("hedged",initial="1000");small["rules"]["B"]["period"]=2*H
        self.add("small",small)
        f=self.db.step("small",H,20000,{"A":batch(400_000_000,0)["A"]})
        self.assertTrue(f["reductions"]);self.assertEqual(f["short"],0)
        with self.assertRaisesRegex(ValueError,"Incomplete"):
            self.db.step("small",2*H,20000,{"A":batch(400_000_000,0)["A"]})
        z=self.db.step("small",2*H,20000,batch(400_000_000,-400_000_000))
        self.assertGreater(z["short"],0)
        y=self.db.step("small",3*H,20000,{"A":batch(400_000_000,0)["A"]})
        self.assertEqual(y["targets"]["B"]["qty"],-400_000_000)
        self.assertGreater(y["short"],0)
        self.assertLessEqual((z["long"]+z["short"])*20000/100_000_000,1000)

if __name__=="__main__":unittest.main(verbosity=2)

