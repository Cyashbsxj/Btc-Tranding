
"""Loopback OpenAI adapter for anonymous research summaries; never touches the paper account."""
import collections
import getpass
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import re
import sys
import threading
import time

import requests

SERVICE="btc-research-ai/1"
BASE="https://api.openai.com/v1"
ORIGINS=frozenset(("http://127.0.0.1:8766","http://localhost:8766"))
HOSTS=frozenset(("127.0.0.1:8768","localhost:8768"))
MODEL_ID=re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.:-]{1,70}")
REQUEST_ID=re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")
BAR=("15m","30m","1H","2H","4H","1Dutc")
LIMIT=6
METRICS=("train_return","validation_return","drawdown","closed_trades")
SCHEMA={"type":"object","additionalProperties":False,"required":["summary","caution","follow_up"],
        "properties":{k:{"type":"string"} for k in ("summary","caution","follow_up")}}
INSTRUCTIONS=("用简体中文解释匿名量化研究汇总。第一条是基准，其后为候选。只讨论这些本地开发数据；"
              "对比收益、回撤和交易数，少量交易只表示证据不足。指出过拟合或样本不足，建议用未参与调参的样本复核。"
              "不要建议下单、不要报目标收益、不要编造不存在的数据。每个字段不超过180个中文字符。")


class Problem(Exception):
    def __init__(self,status,reason):
        self.status,self.reason=status,reason
        super().__init__(reason)


def clean_summary(data):
    if not isinstance(data,dict) or set(data)!={"bar","rows"} or data["bar"] not in BAR:
        raise Problem(400,"只允许周期及匿名指标汇总。")
    if not isinstance(data["rows"],list) or not 2<=len(data["rows"])<=8:
        raise Problem(400,"需要 1 个基准和 1–7 个已完成候选。")
    rows=[]
    for i,row in enumerate(data["rows"]):
        expected="base" if i==0 else "trial"+str(i)
        if not isinstance(row,dict) or set(row)!={"id",*METRICS} or row["id"]!=expected:
            raise Problem(400,"发送字段不在白名单内。")
        for k in METRICS:
            v=row[k]
            if type(v) not in (int,float) or not -1000000<=v<=1000000 or not math.isfinite(v):
                raise Problem(400,"研究汇总含无效指标。")
        if row["drawdown"]<0 or type(row["closed_trades"]) is not int or row["closed_trades"]<0:
            raise Problem(400,"回撤或交易数无效。")
        rows.append({"id":expected, **{k:round(row[k],4) for k in METRICS}})
    return {"bar":data["bar"],"rows":rows}


class Bridge:
    def __init__(self,key=None,model="gpt-6.1-terra",http=None,clock=time.monotonic):
        self.key=key or ""
        self.model=model
        self.http=http or requests.Session()
        if http is None:self.http.trust_env=False
        self.clock=clock
        self.lock=threading.Lock()
        self.call_lock=threading.Lock()
        self.last_check=-1e12
        self.attempts=collections.deque()
        self.receipts={}
        self.verified=False

    def status(self):
        return dict(service=SERVICE,configured=bool(self.key),model=self.model,verified=self.verified,maxCallsPerHour=LIMIT)

    def upstream(self,method,path,body=None):
        if not self.key:raise Problem(503,"尚未设置 API Key。用 start-research-api.cmd 启动。")
        try:
            r=self.http.request(method,BASE+path,headers={"Authorization":"Bearer "+self.key,"Content-Type":"application/json"},
                                json=body,timeout=(5,25),allow_redirects=False)
        except requests.RequestException:
            raise Problem(502,"无法连接 OpenAI；没有自动重试，请稍后检查网络。") from None
        if r.status_code in (401,403):
            self.verified=False;raise Problem(409,"OpenAI 未接受密钥或项目权限不足。")
        if r.status_code==404:
            self.verified=False;raise Problem(409,"项目无法访问所选模型，或模型名称无效。")
        if r.status_code==429:raise Problem(429,"OpenAI 额度不足或请求受限；请检查 API 账单与用量。")
        if not 200<=r.status_code<300:raise Problem(502,"OpenAI 没有完成本次请求（HTTP "+str(r.status_code)+"）。")
        try:return r.json()
        except ValueError:raise Problem(502,"OpenAI 返回的内容无法读取。") from None

    def check(self):
        if not self.key:raise Problem(503,"尚未设置 API Key。用 start-research-api.cmd 启动。")
        with self.lock:
            now=self.clock()
            if now-self.last_check<3:raise Problem(429,"连接检查太频繁；请稍等几秒。")
            self.last_check=now
        data=self.upstream("GET","/models/"+self.model)
        if not isinstance(data,dict) or data.get("object")!="model":
            raise Problem(502,"模型接口返回不完整。")
        self.verified=True
        return self.status()

    def explain(self,payload):
        if not isinstance(payload,dict) or set(payload)!={"intent","requestId","report"} or payload["intent"]!="explain-once":
            raise Problem(400,"请先确认本次外部发送。")
        rid=payload["requestId"]
        if not isinstance(rid,str) or not REQUEST_ID.fullmatch(rid):raise Problem(400,"本次请求标识无效。")
        report=clean_summary(payload["report"])
        digest=hashlib.sha256(json.dumps(report,sort_keys=True).encode()).hexdigest()
        with self.lock:
            now=self.clock()
            while self.attempts and now-self.attempts[0]>=3600:self.attempts.popleft()
            self.receipts={k:v for k,v in self.receipts.items() if now-v[0]<3600}
            prior=self.receipts.get(rid)
            if prior:
                _,old_digest,result=prior
                if digest!=old_digest:raise Problem(409,"同一确认不能用于不同数据。")
                if isinstance(result,Problem):raise result
                if result is None:raise Problem(409,"此请求正在运行，没有重复发起调用。")
                return result
            if not self.verified:raise Problem(409,"先点「检查连接」，验证密钥和模型权限。")
            if len(self.attempts)>=LIMIT:raise Problem(429,"已达到本机每小时 6 次调用上限。")
            if not self.call_lock.acquire(blocking=False):raise Problem(409,"另一个研究解读正在进行，请稍后。")
            self.attempts.append(now);self.receipts[rid]=(now,digest,None)
        result=Problem(502,"外部请求未能完成；为避免重复计费未自动重试。")
        try:
            body=dict(model=self.model,input=[{"role":"developer","content":INSTRUCTIONS},
                                             {"role":"user","content":json.dumps(report,ensure_ascii=False)}],
                      store=False,max_output_tokens=700,text={"format":{"type":"json_schema","name":"research_summary","schema":SCHEMA,"strict":True}})
            if self.model.startswith("gpt-6"):body["reasoning"]={"effort":"low"}
            received=self.upstream("POST","/responses",body)
            if not isinstance(received,dict) or received.get("status")!="completed":
                raise Problem(502,"模型没有完整产出解读；没有自动重发。")
            parts=[x for msg in received.get("output",[]) if isinstance(msg,dict) and msg.get("type")=="message"
                   for x in (msg.get("content") or []) if isinstance(x,dict)]
            if any(x.get("type")=="refusal" for x in parts):
                raise Problem(422,"模型没有提供解读。")
            try:data=json.loads("".join(x["text"] for x in parts if x.get("type")=="output_text"))
            except (ValueError,TypeError,KeyError):raise Problem(502,"解读不是预期的结构化数据，已丢弃。") from None
            if not isinstance(data,dict) or set(data)!=set(SCHEMA["required"]) or any(not isinstance(v,str) or not 1<=len(v)<=600 for v in data.values()):
                raise Problem(502,"解读结构校验未通过，已丢弃。")
            usage=received.get("usage") or {}
            tokens={k:usage[k] for k in ("input_tokens","output_tokens","total_tokens") if type(usage.get(k)) is int}
            result={"model":received.get("model",self.model),"report":data,"usage":tokens}
            return result
        except Problem as e:
            result=e
            raise
        finally:
            with self.lock:self.receipts[rid]=(now,digest,result)
            self.call_lock.release()


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*_):pass

    def _origin(self):
        if self.headers.get("Host") not in HOSTS or self.headers.get("Origin") not in ORIGINS:
            raise Problem(403,"只允许本机 BTC 工作台来源。")

    def _send(self,status,data=None):
        payload=b"" if data is None else json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        if self.headers.get("Origin") in ORIGINS:
            self.send_header("Access-Control-Allow-Origin",self.headers["Origin"])
            self.send_header("Vary","Origin")
            self.send_header("Access-Control-Allow-Methods","GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers","Content-Type")
        self.send_header("Cache-Control","no-store");self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(payload)));self.end_headers()
        if payload:self.wfile.write(payload)

    def do_OPTIONS(self):
        try:
            self._origin()
            if self.path not in ("/check","/explain"):raise Problem(404,"没有该接口。")
            self._send(204)
        except Problem as e:self._send(e.status,{"error":e.reason})

    def do_GET(self):
        try:
            self._origin()
            if self.path!="/health":raise Problem(404,"没有该接口。")
            self._send(200,self.server.bridge.status())
        except Problem as e:self._send(e.status,{"error":e.reason})

    def do_POST(self):
        try:
            self._origin()
            if self.path not in ("/check","/explain"):raise Problem(404,"没有该接口。")
            if self.headers.get("Content-Type","").split(";")[0].strip().lower()!="application/json":
                raise Problem(415,"只接受 JSON。")
            length=int(self.headers.get("Content-Length") or "0")
            if not 2<=length<=4096:raise Problem(413,"研究摘要超出本机发送上限。")
            self.connection.settimeout(8)
            data=json.loads(self.rfile.read(length))
            if self.path=="/check":
                if data!={"intent":"verify-model-access"}:raise Problem(400,"未知连接测试请求。")
                output=self.server.bridge.check()
            else:
                output=self.server.bridge.explain(data)
            self._send(200,output)
        except Problem as e:self._send(e.status,{"error":e.reason})
        except (ValueError,TypeError,OSError):self._send(400,{"error":"请求格式错误，未运行。"})


def main():
    model=os.environ.get("BTC_RESEARCH_OPENAI_MODEL","gpt-6.1-terra").strip()
    if not MODEL_ID.fullmatch(model):
        raise SystemExit("Invalid BTC_RESEARCH_OPENAI_MODEL.")
    key=os.environ.get("OPENAI_API_KEY","").strip()
    if not key:
        if not sys.stdin.isatty():raise SystemExit("Run start-research-api.cmd in a local terminal.")
        key=getpass.getpass("OpenAI API key (hidden, leave blank to cancel): ").strip()
    if not key:raise SystemExit("No key entered; API bridge not started.")
    if not re.fullmatch(r"sk-[A-Za-z0-9_-]{10,300}",key):
        raise SystemExit("Key format was not recognized; no request sent.")
    try:service=ThreadingHTTPServer(("127.0.0.1",8768),Handler)
    except OSError:raise SystemExit("8768 is already occupied. Stop the existing research API bridge first.")
    service.bridge=Bridge(key,model)
    print("Research API bridge listening on 127.0.0.1:8768. No external calls until you click in the dashboard. Ctrl+C stops only this bridge.",flush=True)
    try:service.serve_forever()
    except KeyboardInterrupt:pass
    finally:service.server_close()


if __name__=="__main__":main()
