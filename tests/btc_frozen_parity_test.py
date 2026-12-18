
import copy, dataclasses, hashlib, http.client, json, math, threading, time, unittest
import btc_frozen_parity as p
from btc_quant_server import run_paper

def request():
    step=p.TIMES["4H"]; start=1700000000000
    rows=[]
    for i in range(840):
        c=60000+1400*math.sin(i/13)+280*math.sin(i/4)
        rows.append([start+i*step,c+4,c+80,c-80,c,80+(i%23)**2,True])
    cfg=dict(initial=10000,fee=.0005,slippage=.0002,margin=1000,minimumMargin=50,allocation=50,riskFraction=.0035,leverage=1.5,maximum=0,priority="stop")
    tape=json.dumps(rows,separators=(",",":"))
    return dict(contract=p.CONTRACT,bar="4H",mode="ema_cross",barsJson=tape,dataHash=hashlib.sha256(tape.encode()).hexdigest(),startIndex=202,cost=cfg,funding="excluded"), rows
def feed(req,rows):
    req["barsJson"]=json.dumps(rows,separators=(",",":"))
    req["dataHash"]=hashlib.sha256(req["barsJson"].encode()).hexdigest()
    return req

class FrozenParity(unittest.TestCase):
    def test_exact_legacy_reuse_and_marked_trajectory(self):
        req,rows=request()
        r=p.compute(req)
        bars=[dict(zip(("ts","o","h","l","c","v","closed"),x)) for x in rows]
        q=req["cost"];step=p.TIMES["4H"]
        old=run_paper(bars,[],q["initial"],q["riskFraction"],q["fee"],q["slippage"],req["mode"],period=step,
                      priority=q["priority"],margin=q["margin"],leverage=q["leverage"],minimum_margin=q["minimumMargin"],allocation=q["allocation"],include_daily_equity=True)
        req["startIndex"]=201
        aligned=p.compute(req)
        self.assertEqual(aligned["python"]["original"]["net"],old["netPnl"])
        self.assertEqual(aligned["python"]["trades"][-200:],old["tradesLog"])
        self.assertEqual(len(r["python"]["marked"]),len(rows)-req["startIndex"])
        self.assertEqual(r["python"]["marked"][0],10000)
        self.assertGreater(len(aligned["python"]["trades"]),0)

    def test_future_perturbation_does_not_change_past_trades(self):
        r0,rows=request();before=p.compute(r0)
        cut=650;time_cut=rows[cut][0]
        for x in rows[cut:]:
            for j in (1,2,3,4):x[j]*=1.25
        after=p.compute(feed(r0,rows))
        prefix=lambda r:[x for x in r["python"]["trades"] if x["exitTime"]<time_cut]
        self.assertTrue(prefix(before))
        self.assertEqual(prefix(before),prefix(after))
        self.assertEqual(before["python"]["marked"][:cut-r0["startIndex"]+1],after["python"]["marked"][:cut-r0["startIndex"]+1])

    def test_invalid_tape(self):
        for kind in ("hash","gap","not_closed","future","price","warmup","optimistic","unknown"):
            req,rows=request()
            if kind=="hash":req["dataHash"]="incorrect";rows=None
            elif kind=="gap": rows.pop(400)
            elif kind=="not_closed":rows[20][-1]=False
            elif kind=="future":
                step=p.TIMES["4H"]; right=int(time.time()*1000)
                for i,row in enumerate(rows):row[0]=right+(i-len(rows)+1)*step
            elif kind=="price":rows[40][2]=1
            elif kind=="warmup":req["startIndex"]=4
            elif kind=="optimistic":req["cost"]["priority"]="target"
            elif kind=="unknown":req["mode"]="something"
            with self.subTest(kind=kind), self.assertRaises(ValueError):p.compute(feed(req,rows) if rows is not None else req)

    def test_costs_and_margin_are_effective(self):
        req,_=request();orig=p.compute(req)
        charged=orig["python"]["trades"]
        self.assertTrue(all(t["fees"]>0 and t["entryMargin"]>=50 for t in charged))
        req["cost"]["fee"]=req["cost"]["slippage"]=0
        free=p.compute(req)
        self.assertTrue(all(t["fees"]==0 for t in free["python"]["trades"]))
        self.assertNotEqual(free["python"]["original"]["net"],orig["python"]["original"]["net"])
        req["cost"]["minimumMargin"]=1100
        blocked=p.compute(req)
        self.assertEqual(blocked["python"]["trades"],[])
        self.assertGreater(blocked["python"]["marginSkipped"],0)

    def test_same_bar_dual_touch_uses_stop(self):
        req,rows=request();baseline=p.compute(req)
        t=baseline["python"]["trades"][0]
        i=next(i for i,x in enumerate(rows) if x[0]==t["entryTime"])
        self.assertGreater(i,req["startIndex"])
        rows[i][2]=max(rows[i][2],t["stop"]+50,t["target"]+50)
        rows[i][3]=min(rows[i][3],t["stop"]-50,t["target"]-50)
        conflict=p.compute(feed(req,rows))
        same=next(x for x in conflict["python"]["trades"] if x["entryTime"]==t["entryTime"])
        self.assertEqual(same["reason"],"止损")
        self.assertEqual(same["exitTime"],t["entryTime"])
        self.assertAlmostEqual(same["exit"],same["stop"]*(1-(1 if same["side"]=="多" else -1)*req["cost"]["slippage"]))

    def test_funding_never_treats_missing_as_zero(self):
        req,rows=request();req["funding"]="okx"
        with self.assertRaises(RuntimeError):p.compute(req,rate_loader=lambda a,b:[])
        r=p.compute(req,rate_loader=lambda a,b:[{"ts":ts,"rate":.0004} for ts in range(a,b+1,8*3600000)])
        self.assertTrue(r["fundingRows"])
        self.assertTrue(any(t["funding"]!=0 for t in r["python"]["trades"]))

    def test_http_accepts_only_frozen_input_from_workbench(self):
        server=p.ThreadingHTTPServer(("127.0.0.1",0),p.Handler)
        t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        try:
            endpoint=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=4)
            headers={"Content-Type":"application/json","Origin":"http://127.0.0.1:8766"}
            for path,origin,code in (("/compare","https://other.example",403),("/api/order","http://127.0.0.1:8766",404),("/compare","http://127.0.0.1:8766",200)):
                endpoint.request("POST",path,body=json.dumps(request()[0]),headers={**headers,"Origin":origin})
                r=endpoint.getresponse();body=json.loads(r.read())
                self.assertEqual(r.status,code)
                if code==200:self.assertEqual(body["contract"],p.CONTRACT)
            endpoint.close()
        finally:
            server.shutdown();server.server_close();t.join()
if __name__=="__main__": unittest.main(verbosity=2)

