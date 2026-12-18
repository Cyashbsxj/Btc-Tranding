
import copy, http.client, json, threading, unittest, uuid
import btc_research_api as api


def report():
    return dict(bar="1H",rows=[dict(id="base",train_return=12.,validation_return=-2.5,drawdown=8.,closed_trades=10),
                              dict(id="trial1",train_return=11.,validation_return=-1.3,drawdown=6.,closed_trades=8)])


def ticket():
    return dict(intent="explain-once",requestId=str(uuid.uuid4()),report=report())


class FakeHTTP:
    def __init__(self):
        self.calls=[]
        self.next_error=None
    def request(self,method,url,**kwargs):
        self.calls.append((method,url,kwargs))
        status=self.next_error or 200
        self.next_error=None
        if url.endswith('/responses'):
            message=json.dumps(dict(summary="候选回撤较小",caution="候选仍亏损",follow_up="用独立留出验证"))
            d=dict(status="completed",output=[{"type":"message","content":[{"type":"output_text","text":message}]}],usage=dict(total_tokens=165))
        else:d=dict(object="model")
        return type("FakeResponse",(),{"status_code":status,"json":lambda _:d})()


class ResearchAPITest(unittest.TestCase):
    def setup_bridge(self):
        mock=FakeHTTP()
        return api.Bridge("sk-test-never-real",http=mock),mock

    def test_no_outbound_until_explicit_verify(self):
        s,h=self.setup_bridge()
        self.assertTrue(s.status()["configured"]);self.assertEqual(h.calls,[])
        with self.assertRaises(api.Problem):s.explain(ticket())
        self.assertEqual(h.calls,[])
        s.check();self.assertEqual(h.calls[0][0:2],("GET","https://api.openai.com/v1/models/gpt-6.1-terra"))

    def test_only_allowed_data_dispatched_with_bound(self):
        s,h=self.setup_bridge();s.check();result=s.explain(ticket())
        self.assertIn("summary",result["report"])
        method,url,opts=h.calls[1];x=opts["json"]
        self.assertEqual((method,url),("POST","https://api.openai.com/v1/responses"))
        self.assertFalse(opts["allow_redirects"]);self.assertFalse(x["store"]);self.assertEqual(x["max_output_tokens"],700)
        self.assertNotIn("tools",x);self.assertEqual(json.loads(x["input"][1]["content"]),report())

    def test_duplicate_request_not_billed_twice_and_changed_data_blocked(self):
        s,h=self.setup_bridge();s.check();w=ticket();a=s.explain(w)
        self.assertEqual(a,s.explain(w));self.assertEqual(len(h.calls),2)
        w["report"]["rows"][0]["train_return"]=123.0
        with self.assertRaises(api.Problem):s.explain(w)
        self.assertEqual(len(h.calls),2)

    def test_private_or_unknown_fields_rejected_before_dispatch(self):
        s,h=self.setup_bridge();s.check()
        for k in ["strategy","account","secret","holdout","ohlcv","key","prompt"]:
            w=ticket();w["report"]["rows"][0][k]="must not leave"
            with self.assertRaises(api.Problem):s.explain(w)
        self.assertEqual(len(h.calls),1)

    def test_rate_limited_and_failed_call_no_retry_on_same_id(self):
        s,h=self.setup_bridge();s.check();w=ticket();h.next_error=429
        for _ in range(2):
            with self.assertRaises(api.Problem) as e:s.explain(w)
            self.assertEqual(e.exception.status,429)
        self.assertEqual(len(h.calls),2)
        for _ in range(api.LIMIT-1):s.explain(ticket())
        with self.assertRaises(api.Problem):s.explain(ticket())
        self.assertEqual(len(h.calls),1+api.LIMIT)

    def test_spoofed_or_nonloopback_origin_denied(self):
        s,h=self.setup_bridge()
        t=api.ThreadingHTTPServer(("127.0.0.1",0),api.Handler);t.bridge=s
        p=threading.Thread(target=t.serve_forever,daemon=True);p.start()
        peer=http.client.HTTPConnection("127.0.0.1",t.server_port,timeout=3)
        try:
            for origin,host,path,expected in [
                ("https://outside.test","127.0.0.1:8768","/health",403),
                ("http://localhost:8766","outside.test:8768","/health",403),
                ("http://localhost:8766","127.0.0.1:8768","/health",200),
                ("http://localhost:8766","127.0.0.1:8768","/api/live-paper",404),
            ]:
                peer.request("GET",path,headers={"Host":host,"Origin":origin})
                res=peer.getresponse();body=res.read();self.assertEqual(res.status,expected)
                self.assertNotIn(b"sk-test",body)
            self.assertEqual(h.calls,[])
        finally:
            peer.close();t.shutdown();t.server_close();p.join()

if __name__=="__main__":unittest.main(verbosity=2)
