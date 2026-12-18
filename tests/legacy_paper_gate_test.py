
import copy
import http.client
import json
import math
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

import btc_quant_server as server
import paper_worker
from legacy_paper_gate import SCHEMA, Gates, anchored, append_version, decide, freeze

STEP=3600000
BASE=1800000000000//STEP*STEP
BAR="1H"
POLICY={"schema":SCHEMA,"maxLeverage":10,"maxMargin":50,"maxStopLoss":5,"maxExposure":200,
        "maxATR":5,"minRelVol":.3,"maxSlip":.15,"maxFee":.2,"dayLoss":5,"drawdown":20,"streak":4}


def candles(n=840):
    a=[]
    for i in range(n):
        c=60000+1400*math.sin(i/13)+280*math.sin(i/4)
        a.append(dict(ts=BASE+i*STEP,o=c+4,h=c+80,l=c-80,c=c,v=80+(i%23)**2,closed=True))
    return a


def hmm(i=380,state=0,minimum=60):
    model=dict(cut=BASE+(i+1)*STEP,mean=[0,-5.5,0.],scale=[.009,.8,.3],anchor=[.31,.29,.25,.15],
               a=[[.88 if j==k else .04 for j in range(4)] for k in range(4)],
               mapping=[0,1,2,3],mu=[[.3,-.25,.9],[-.3,-.25,-.9],[0,-.8,0],[0,1.15,0]],v=[[.9,1.1,1.2]]*4,ambiguous=False)
    return dict(bar=BAR,state=state,min=minimum,model=model)


def sample_context():
    return dict(equity=1000,available=1000,notional=1800,margin=150,existing=0,leverage=8,stopCost=20,
                fee=.0005,slip=.0002,atr=.8,relVol=.9,dayLoss=.5,dd=1.,streak=0)


def account():
    return dict(active=True,started=BASE+201*STEP,startTs=BASE+200*STEP,comparisonStart=BASE+201*STEP,period=STEP,bar=BAR,riskFraction=.0035,strategyMode="ema_cross")


def isolated_worker(root,a=None):
    a=a or account()
    w=paper_worker.Paper(a,None,None,None,None,None)
    w.data["snapshot"]={"position":{"entryTime":BASE+250*STEP,"side":"多","entry":61000.5},
                        "trades":[{"entryTime":BASE+220*STEP,"exitTime":BASE+221*STEP,"pnl":54.7}]}
    return w


class TestPaperGates(unittest.TestCase):
    def test_risk_unit_matrix(self):
        sample=sample_context()
        self.assertTrue(decide(POLICY,sample)["ok"])
        for changes,code in [
            (dict(margin=1600),"margin"),(dict(margin=510),"budget"),(dict(atr=None),"missing-market"),
            (dict(leverage=12),"leverage"),(dict(existing=400),"exposure"),(dict(stopCost=51),"stop-risk"),
            (dict(atr=5.01),"volatility"),(dict(relVol=.1),"liquidity"),(dict(fee=.005),"cost"),
            (dict(dayLoss=5),"dayLoss"),(dict(dd=20),"drawdown"),(dict(streak=4),"streak"),
        ]:
            self.assertEqual(decide(POLICY,{**sample,**changes})["code"],code)

    def test_hmm_forward_probability_and_future_mutation(self):
        a=candles()
        m=hmm()["model"];rows=anchored(a,STEP,m)
        self.assertNotIn(m["cut"],rows)
        self.assertAlmostEqual(sum(rows[m["cut"]+STEP]),1,places=12)
        before=copy.deepcopy(rows)
        a[750]["c"]*=4
        other=anchored(a,STEP,m)
        self.assertEqual(before[a[749]["ts"]+STEP],other[a[749]["ts"]+STEP])
        self.assertEqual(anchored(a[500:],STEP,m),{})
        del a[760]
        partial=anchored(a,STEP,m)
        self.assertIn(a[759]["ts"]+STEP,partial)
        self.assertNotIn(a[760]["ts"]+STEP,partial)

    def test_hmm_matches_browser_and_policy_reasons(self):
        fixture=candles(); m=hmm()["model"]
        cases=[sample_context(),{**sample_context(),"stopCost":51},{**sample_context(),"atr":None}]
        node=r"""const vm=require('node:vm'), fs=require('node:fs'), C=vm.createContext({});
        C.window=C;const source=fs.readFileSync('btc_quant_layout_preview.html','utf8');
        for(const id of ['desk-prism-policy','desk-prism-hmm-core']){const m=source.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));vm.runInContext(m[1],C);}
        const x=JSON.parse(fs.readFileSync(0,'utf8'));console.log(JSON.stringify({gate:x.cases.map(a=>C.deskPrismPolicy.decide(x.policy,a)),post:[...C.deskPrismHMM.anchored(x.tape,x.step,{model:x.m})]}));"""
        result=subprocess.run(["node","-e",node],input=json.dumps(dict(policy=POLICY,tape=fixture,m=m,step=STEP,cases=cases)).encode(),stdout=subprocess.PIPE,check=True)
        js=json.loads(result.stdout)
        self.assertEqual(js["gate"],[decide(POLICY,x) for x in cases])
        py=anchored(fixture,STEP,m)
        self.assertEqual(list(py),[k for k,_ in js["post"]])
        for k,v in js["post"]:
            for x,y in zip(py[k],v['prob']):self.assertAlmostEqual(x,y,places=11)

    def test_gate_missing_history_blocks_only_new_entry(self):
        gate=append_version([],dict(policy=None,hmm=hmm()),BAR,STEP,BASE+405*STEP)
        g=Gates(gate,candles()[430:],STEP)
        self.assertIsNone(g.proof(BASE+405*STEP,1,BASE+405*STEP,sample_context()))
        d=g.proof(BASE+460*STEP,1,BASE+460*STEP,sample_context())
        self.assertEqual(d["decision"]["code"],"hmm-data")

    def test_config_boundary_and_disable_are_append_only(self):
        now=BASE+600*STEP+45000
        one=append_version([],dict(policy=POLICY,hmm=hmm()),BAR,STEP,now)
        self.assertEqual(one[0]["effectiveAt"],BASE+601*STEP)
        two=append_version(one,dict(policy=None,hmm=None),BAR,STEP,now+STEP)
        self.assertEqual(one,two[:1])
        self.assertEqual(two[1]["revision"],2)
        gate=Gates(two,candles(),STEP)
        self.assertIsNone(gate.current(BASE+600*STEP))
        self.assertEqual(gate.current(BASE+601*STEP)["revision"],1)
        self.assertIsNone(gate.proof(BASE+602*STEP,1,BASE+602*STEP,sample_context()))

    def test_strict_time_and_schema_validation(self):
        now=BASE+700*STEP
        for cfg in [
            dict(policy={**POLICY,"maxMargin":float("nan")},hmm=None),
            dict(policy=None,hmm={**hmm(),"bar":"15m"}),
            dict(policy=None,hmm={**hmm(), "state":True}),
            dict(policy=None,hmm=hmm(900)),
            dict(policy=None,hmm={**hmm(),"model":{**hmm()["model"],"anchor":[0,0,0,0]}}),
            dict(policy={**POLICY,"streak":0},hmm=None),
        ]:
            with self.assertRaises(ValueError):freeze(cfg,BAR,STEP,now)

    def test_engine_preserves_first_existing_entry_exit_on_policy_change(self):
        tape=candles()
        def sim(vers=()):
            return server.run_paper(tape,[],strategy_mode="ema_cross",period=STEP,live=True,
                                    entry_gate_versions=vers,gate_candles=tape)
        old=sim()
        self.assertGreater(len(old["tradesLog"]),2)
        first=old["tradesLog"][0]
        self.assertLess(first["entryTime"],first["exitTime"])
        v=append_version([],dict(policy={**POLICY,"maxLeverage":1},hmm=None),BAR,STEP,first["entryTime"])
        current=sim(v)
        self.assertEqual(current["tradesLog"],[first])
        ev=current["entryGateEvidence"]
        self.assertTrue(ev)
        self.assertTrue(all(x["time"]>=v[0]["effectiveAt"] and x["decision"]["code"]=="leverage" for x in ev))

    def test_optional_disabled_policy_no_legacy_change(self):
        tape=candles()
        def sim(vers=()):
            return server.run_paper(tape,[],strategy_mode="ema_cross",live=True,period=STEP,entry_gate_versions=vers)
        a=sim();b=sim(append_version([],dict(policy=None,hmm=None),BAR,STEP,BASE+250*STEP))
        self.assertEqual(b.pop("entryGateEvidence"),[])
        self.assertEqual(a,b)

    def test_latest_worker_state_not_reset_and_persists_after_reload(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(paper_worker,"STATE",Path(tmp)/"fixture.json"),patch.object(paper_worker,"now",return_value=BASE+700*STEP):
            w=isolated_worker(tmp)
            old=copy.deepcopy(w.data["snapshot"]);ac=w.account.copy()
            req=dict(intent="apply-next-closed-signal",session=ac["started"],revision=0,config=dict(policy=POLICY,hmm=hmm()))
            x=w.update_entry_gates(req)
            self.assertIsNone(x["active"]);self.assertEqual(x["pending"]["revision"],1)
            self.assertEqual(w.data["snapshot"],old);self.assertEqual(w.account,ac)
            new=paper_worker.Paper({},None,None,None,None,None)
            self.assertEqual(new.data["snapshot"],old);self.assertEqual(new.entry_gates()["revision"],1)
            with self.assertRaises(RuntimeError):w.update_entry_gates(req)
            self.assertEqual(w.entry_gates()["revision"],1)

    def test_worker_save_failure_reverts_only_pending_change(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(paper_worker,"STATE",Path(tmp)/"fixture.json"),patch.object(paper_worker,"now",return_value=BASE+700*STEP):
            w=isolated_worker(tmp)
            body=dict(intent="apply-next-closed-signal",session=w.account["started"],revision=0,config=dict(policy=POLICY,hmm=None))
            with patch.object(w,"save",side_effect=OSError("fixture disk full")), self.assertRaises(OSError):w.update_entry_gates(body)
            self.assertEqual(w.entry_gates()["revision"],0)
            self.assertTrue(w.data["snapshot"]["position"])

    def test_worker_decide_passes_frozen_gate_versions(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(paper_worker,"STATE",Path(tmp)/"fixture.json"),patch.object(paper_worker,"now",return_value=BASE+700*STEP):
            w=isolated_worker(tmp);sess=w.account["started"]
            w.update_entry_gates(dict(intent="apply-next-closed-signal",session=sess,revision=0,config=dict(policy=POLICY,hmm=None)))
            w.status["quoteTs"]=BASE+700*STEP
            records=[]
            def eval_for_worker(state,old_versions,gates):
                records.extend(gates)
                return {"barTs":BASE+699*STEP,"position":copy.deepcopy(w.data["snapshot"]["position"]),"trades":[]}
            w.evaluate=eval_for_worker
            w.decide()
            self.assertEqual(records[0]["revision"],1)
            self.assertTrue(w.data["snapshot"]["position"])
            self.assertEqual(w.account["started"],sess)

    def test_browser_hmm_positive_and_negative_proofs_on_same_candle(self):
        t=candles();m=hmm()["model"];selected=BASE+520*STEP
        p=anchored(t,STEP,m)[selected]
        idx=p.index(max(p))
        rules=hmm(state=idx,minimum=25)
        v=append_version([],dict(policy=None,hmm=rules),BAR,STEP,BASE+500*STEP)
        got=Gates(v,t,STEP).proof(selected,1,selected,sample_context())
        self.assertTrue(got["decision"]["ok"]);self.assertAlmostEqual(got["hmm"]["probability"],p[idx]*100)
        rules=hmm(state=idx,minimum=100)
        v=append_version([],dict(policy=None,hmm=rules),BAR,STEP,BASE+500*STEP)
        self.assertEqual(Gates(v,t,STEP).proof(selected,1,selected,sample_context())["decision"]["code"],"hmm")

    def test_local_post_origin_and_no_account_reset(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(paper_worker,"STATE",Path(tmp)/"fixture.json"),patch.object(paper_worker,"now",return_value=BASE+700*STEP):
            w=isolated_worker(tmp);old=copy.deepcopy(w.data["snapshot"])
            with patch.object(server,"worker",w):
                service=server.ThreadingHTTPServer(("127.0.0.1",0), server.Handler)
                thread=threading.Thread(target=service.serve_forever,daemon=True);thread.start()
                peer=http.client.HTTPConnection("127.0.0.1",service.server_port,timeout=4)
                url="/api/live-paper/entry-gates"
                body=json.dumps(dict(intent="apply-next-closed-signal",session=w.account["started"],revision=0,config=dict(policy=POLICY,hmm=hmm())))
                try:
                    for origin,status in [("https://unrelated.test",403),("http://127.0.0.1:8766",200),("http://127.0.0.1:8766",409)]:
                        peer.request("POST",url,body=body,headers={"Host":"127.0.0.1:8766","Origin":origin,"Content-Type":"application/json"})
                        r=peer.getresponse();r.read();self.assertEqual(r.status,status)
                    peer.request("GET",url);r=peer.getresponse()
                    self.assertEqual(r.status,200);self.assertEqual(json.loads(r.read())["revision"],1)
                    self.assertEqual(w.data["snapshot"],old)
                finally:
                    peer.close();service.shutdown();service.server_close();thread.join()


if __name__=="__main__":
    unittest.main(verbosity=2)
