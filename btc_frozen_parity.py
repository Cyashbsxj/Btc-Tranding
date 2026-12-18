
"""Read-only frozen-tape comparison. Never imports or starts a paper worker."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from hashlib import sha256
import json, math, threading, time
from btc_quant_server import run_paper, get_funding, long_backtest_funding, verify_funding_interval
HOST, PORT = "127.0.0.1", 8767
ORIGINS = {"http://127.0.0.1:8766", "http://localhost:8766"}
CONTRACT = "btc-frozen-parity/1"
MAX_BODY = 5_000_000
TIMES = {"5m":300000, "15m":900000, "30m":1800000, "1H":3600000, "2H":7200000, "4H":14400000, "6Hutc":21600000, "12Hutc":43200000, "1Dutc":86400000}
MODES = {"adaptive","trend_pullback","mean_reversion","donchian_breakout","ema_cross","reclaim"}
KEYS = {"initial","fee","slippage","margin","leverage","minimumMargin","allocation","riskFraction","maximum","priority"}
CODE = {name:sha256(Path(__file__).with_name(name).read_bytes()).hexdigest() for name in ("btc_quant_server.py","btc_frozen_parity.py")}
LIMIT = threading.BoundedSemaphore(1)

def integer(x):
    return type(x) is int and 0 <= x <= 2**53-1

def number(x, lo, hi):
    return type(x) in (int, float) and lo <= x <= hi and math.isfinite(x)

def request_inputs(req, now):
    if type(req) is not dict or req.get("contract") != CONTRACT: raise ValueError("不支持的验证协议")
    bar, mode = req.get("bar"), req.get("mode")
    if bar not in TIMES or mode not in MODES: raise ValueError("该周期或规则没有共同口径；未改用其他规则")
    step = TIMES[bar]
    raw = req.get("barsJson")
    if not isinstance(raw,str) or len(raw) > MAX_BODY-8192: raise ValueError("冻结行情格式或大小无效")
    digest = sha256(raw.encode()).hexdigest()
    if digest != req.get("dataHash"): raise ValueError("冻结行情指纹不一致")
    rows = json.loads(raw)
    if type(rows) is not list or not 202 <= len(rows) <= 20000: raise ValueError("支持 202–20,000 根连续、已收盘 K 线（含预热）")
    candles=[]
    last=None
    for row in rows:
        if type(row) is not list or len(row)!=7: raise ValueError("K 线字段无效")
        ts,o,h,l,c,v,closed=row
        if not integer(ts) or closed is not True or ts+step>now or (last is not None and ts-last!=step):
            raise ValueError("出现未收盘、重复、缺口或时间乱序")
        if not all(number(x,1e-12,1e12) for x in (o,h,l,c)) or not h>=max(o,c)>=min(o,c)>=l or not number(v,0,1e20):
            raise ValueError("K 线价格或成交量无效")
        candles.append(dict(ts=ts,o=o,h=h,l=l,c=c,v=v));last=ts
    start=req.get("startIndex")
    if not integer(start) or not 201<=start<len(candles): raise ValueError("缺少预热或评估区间")
    cost=req.get("cost")
    if type(cost) is not dict or set(cost)!=KEYS: raise ValueError("成交配置字段无效")
    for key, lo, hi in [("initial",1,1e9),("fee",0,.01),("slippage",0,.01),("riskFraction",.00001,.2),("margin",0,1e9),("minimumMargin",0,1e8),("leverage",.1,125)]:
        if not number(cost[key],lo,hi): raise ValueError("配置超限："+key)
    if cost["priority"]!="stop": raise ValueError("统一比较只接受同根止损优先")
    if not integer(cost["maximum"]) or cost["maximum"]>1000 or type(cost["allocation"]) is not int or cost["allocation"] not in (25,50,75,100):
        raise ValueError("下单额度或次数配置无效")
    funding=req.get("funding")
    if funding not in ("excluded","okx"): raise ValueError("必须明确选择是否计入资金费")
    return bar,step,mode,candles,start,cost,digest,funding

def fetch_rates(start,end):
    recent=max(1,int((time.time()*1000-start)/86400000)+2)
    if recent>89:
        return long_backtest_funding(start,end)
    return verify_funding_interval(get_funding(recent),start,end)

def compute(req, now=None, rate_loader=fetch_rates):
    created=int(time.time()*1000) if now is None else now
    bar,step,mode,bars,start,cost,digest,funding=request_inputs(req,created)
    first=bars[start]["ts"]; last=bars[-1]["ts"]+step
    rates=verify_funding_interval(rate_loader(first,last),first,last) if funding=="okx" else []
    trace={}
    r=run_paper(bars,rates,starting_cash=cost["initial"],risk_fraction=cost["riskFraction"],
        fee_rate=cost["fee"],slippage=cost["slippage"],strategy_mode=mode,period=step,
        priority=cost["priority"],maximum=cost["maximum"],margin=cost["margin"],
        leverage=cost["leverage"],minimum_margin=cost["minimumMargin"],allocation=cost["allocation"],
        include_daily_equity=True,validation_trace=trace,validation_start=start)
    if len(trace["marked"])!=len(bars)-start+1: raise RuntimeError("Python 盯市序列边界错误")
    return {"contract":CONTRACT,"bar":bar,"mode":mode,"dataHash":digest,"from":first,"toExclusive":last,"sample":len(bars)-start,"cost":cost,
        "funding":funding,"fundingRows":rates,"fundingSource":"OKX 公共历史结算率" if funding=="okx" else "本轮显式排除",
        "executedAt":created,"code":CODE,"python":{"trades":trace["trades"],"open":r["openPosition"],"marked":trace["marked"],
        "marginSkipped":r["marginSkipped"],"original":{"trades":r["trades"],"net":r["netPnl"],"drawdown":r["maxDrawdownPct"],"return":r["returnPct"]}}}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def permitted(self):
        return self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"} and self.headers.get("Origin") in ORIGINS
    def send(self,code,value=None):
        raw=json.dumps(value,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode() if value is not None else b""
        self.send_response(code)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        self.send_header("Vary","Origin")
        self.send_header("Content-Length",str(len(raw)))
        if self.permitted():
            self.send_header("Access-Control-Allow-Origin",self.headers.get("Origin"))
            self.send_header("Access-Control-Allow-Methods","POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers","Content-Type")
            if self.headers.get("Access-Control-Request-Private-Network")=="true": self.send_header("Access-Control-Allow-Private-Network","true")
        self.end_headers()
        if raw:self.wfile.write(raw)
    def do_GET(self):
        if self.path=="/health" and self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}:
            return self.send(200,{"service":CONTRACT,"code":CODE})
        self.send(404,{"error":"Not found"})
    def do_OPTIONS(self):
        self.send(204 if self.path=="/compare" and self.permitted() else 403)
    def do_POST(self):
        if self.path!="/compare":return self.send(404,{"error":"Not found"})
        if not self.permitted():return self.send(403,{"error":"只接受本机工作台的验证请求"})
        if self.headers.get_content_type()!="application/json":return self.send(415,{"error":"只接受 JSON"})
        if not LIMIT.acquire(blocking=False):return self.send(429,{"error":"另有一轮验证在运行"})
        try:
            self.connection.settimeout(15)
            length=int(self.headers.get("Content-Length","0"))
            if not 0<length<=MAX_BODY:return self.send(413,{"error":"冻结数据量超限"})
            payload=self.rfile.read(length)
            if len(payload)!=length: raise ValueError("请求未读取完整")
            req=json.loads(payload,parse_constant=lambda _: None)
            response=compute(req)
        except (ValueError,TypeError,OverflowError,KeyError) as e:
            return self.send(400,{"error":str(e)})
        except (RuntimeError,OSError) as e:
            return self.send(422,{"error":str(e)})
        except Exception:
            return self.send(500,{"error":"验证引擎运行失败；原回测结果未改变"})
        finally:LIMIT.release()
        self.send(200,response)

if __name__=="__main__":
    with ThreadingHTTPServer((HOST,PORT),Handler) as http:
        http.serve_forever()

