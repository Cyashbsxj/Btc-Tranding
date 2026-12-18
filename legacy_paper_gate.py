
"""Local paper-only entry gates. No network I/O and no broker interfaces."""
import hashlib
import json
import math
from bisect import bisect_right

SCHEMA = "btc-risk/1"
LIMITS = {"maxLeverage": (1,125), "maxMargin": (1,100), "maxStopLoss": (.01,100),
          "maxExposure": (1,12500), "maxATR": (.01,100), "minRelVol": (0,100),
          "maxSlip": (0,20), "maxFee": (0,20), "dayLoss": (.01,100),
          "drawdown": (.01,100), "streak": (1,100)}
K, D = 4, 3


def finite(x):
    return type(x) in (int,float) and abs(x) < 1e100 and math.isfinite(x)


def valid_policy(p):
    return isinstance(p,dict) and p.get("schema")==SCHEMA and all(
        finite(p.get(k)) and a<=p[k]<=z for k,(a,z) in LIMITS.items()
    ) and type(p["streak"]) is int


def decide(p,x):
    def no(code, name):
        return {"ok":False,"code":code,"reason":name,"policy":p.get("schema") if p else "必要保证金/1"}
    if not all(finite(x.get(k)) for k in ("equity","available","margin","notional","leverage","stopCost","fee","slip")) or any(
        x[k]<=0 for k in ("equity","available","margin","notional")
    ) or x["leverage"]<1 or min(x["stopCost"],x["fee"],x["slip"])<0:
        return no("invalid","权益、仓位或成本数据不完整")
    if x["margin"]>x["available"]+1e-8:
        return no("margin","可用保证金不足")
    ok={"ok":True,"code":"ok","reason":"通过","policy":p.get("schema") if p else "必要保证金/1"}
    if p is None:
        return ok
    if not valid_policy(p):
        return no("invalid-policy","冻结风控版本无效")
    if not all(finite(x.get(k)) for k in ("atr","relVol","dayLoss","dd","streak","existing")) or x["atr"]<=0 or min(x["relVol"],x["existing"])<0:
        return no("missing-market","市场数据或账户风险状态不足")
    for bad,code,label in (
        (x["leverage"]>p["maxLeverage"],"leverage","超过杠杆上限"),
        (100*x["margin"]/x["available"]>p["maxMargin"],"budget","超过可用保证金预算"),
        (100*(x["notional"]+x["existing"])/x["equity"]>p["maxExposure"],"exposure","总名义敞口超限"),
        (100*x["stopCost"]/x["equity"]>p["maxStopLoss"],"stop-risk","计划止损含费用风险超限"),
        (x["atr"]>p["maxATR"],"volatility","波动率超限"),
        (x["relVol"]<p["minRelVol"],"liquidity","量比不足；不视为真实盘口深度"),
        (x["fee"]*100>p["maxFee"] or x["slip"]*100>p["maxSlip"],"cost","手续费或滑点假设超限"),
        (x["dayLoss"]>=p["dayLoss"],"dayLoss","当日亏损超限"),
        (x["dd"]>=p["drawdown"],"drawdown","总回撤超限"),
        (x["streak"]>=p["streak"],"streak","当日连续亏损超限"),
    ):
        if bad:
            return no(code,label)
    return ok


def vector(x,n):
    return isinstance(x,list) and len(x)==n and all(finite(v) for v in x)


def weighted(x):
    return vector(x,K) and all(0<=v<=1 for v in x) and abs(sum(x)-1)<1e-6


def matrix(x,n,fn):
    return isinstance(x,list) and len(x)==n and all(fn(a) for a in x)


def model_ok(m):
    return (isinstance(m,dict) and type(m.get("cut")) is int and m["cut"]>0 and
        vector(m.get("mean"),D) and vector(m.get("scale"),D) and min(m["scale"])>1e-10 and
        weighted(m.get("anchor")) and matrix(m.get("a"),K,weighted) and
        isinstance(m.get("mapping"),list) and all(type(x) is int for x in m["mapping"]) and sorted(m["mapping"])==list(range(K)) and
        matrix(m.get("mu"),K,lambda x:vector(x,D) and max(map(abs,x))<=10) and
        matrix(m.get("v"),K,lambda x:vector(x,D) and min(x)>=.05 and max(x)<=110) and m.get("ambiguous") is False)


def freeze(body,bar,period,now,tape_horizon=365):
    if not isinstance(body,dict) or set(body)!={"policy","hmm"}:
        raise ValueError("请分别提交风控和 HMM 设置。")
    p,h=body["policy"],body["hmm"]
    if p is not None and not valid_policy(p):
        raise ValueError("统一风控版本或阈值无效。")
    policy={k:p[k] for k in ("schema",*LIMITS)} if p is not None else None
    if h is None:
        return {"policy":policy,"hmm":None}
    if (not isinstance(h,dict) or h.get("bar")!=bar or type(h.get("state")) is not int or
        not 0<=h["state"]<K or not finite(h.get("min")) or not 25<=h["min"]<=100 or not model_ok(h.get("model"))):
        raise ValueError("HMM 必须为当前周期已训练、可区分状态的有效快照。")
    m=h["model"]
    if m["cut"]%period or m["cut"]>now or now-m["cut"]>tape_horizon*86400000 or (now-m["cut"])//period+30>22000:
        raise ValueError("HMM 截止时间不合法或过旧，请使用当前周期重新训练。")
    model={k:m[k] for k in ("cut","mean","scale","anchor","a","mapping","mu","v","ambiguous")}
    return {"policy":policy,"hmm":{"bar":bar,"state":h["state"],"min":h["min"],"model":model}}


def fingerprint(body):
    return hashlib.sha256(json.dumps(body,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()


def append_version(previous,body,bar,period,now):
    if len(previous)>=128:
        raise ValueError("本模拟会话已有 128 个版本；保留历史，不允许覆盖。")
    rule=freeze(body,bar,period,now)
    at=(now//period+1)*period
    seq=previous[-1]["revision"]+1 if previous else 1
    row={**rule,"revision":seq,"effectiveAt":at,"createdAt":now,"bar":bar,"digest":fingerprint(rule)}
    return previous+[row]


def anchored(tape,step,model):
    """Same prior/feature order/state mapping as the browser; no future observations."""
    if not model_ok(model):
        return {}
    cut=model["cut"]
    rows=[b for b in tape if b["ts"]+step>=cut-25*step]
    idx=next((i for i,b in enumerate(rows) if b["ts"]+step==cut),None)
    if idx is None or idx<24:
        return {}
    # Preserve prior available results if a future gap appears; block from the gap onward.
    r=[0.]
    upto=1
    if not finite(rows[0]["c"]) or rows[0]["c"]<=0:
        return {}
    for a,b in zip(rows,rows[1:]):
        if b.get("closed") is not True or b["ts"]!=a["ts"]+step or not finite(b["c"]) or b["c"]<=0:
            break
        r.append(math.log(b["c"]/a["c"]));upto+=1
    if upto<=idx or rows[0].get("closed") is not True:
        return {}
    a=model["a"]; previous=model["anchor"]; out={}
    for i in range(idx+1,upto):
        past=r[i-23:i+1]
        sig=math.sqrt(sum(x*x for x in past)/24)
        raw=(r[i],math.log(max(sig,1e-8)),sum(past)/24/(sig or 1))
        x=[max(-10,min(10,(v-model["mean"][k])/model["scale"][k])) for k,v in enumerate(raw)]
        log=[-.5*sum((x[d]-model["mu"][j][d])**2/model["v"][j][d]+math.log(2*math.pi*model["v"][j][d]) for d in range(D))
             for j in range(K)]
        offset=max(log)
        weights=[sum(previous[k]*a[k][j] for k in range(K))*math.exp(y-offset) for j,y in enumerate(log)]
        total=sum(weights)
        if not finite(total) or total<=1e-280:
            break
        previous=[v/total for v in weights]
        out[rows[i]["ts"]+step]=[previous[k] for k in model["mapping"]]
    return out


class Gates:
    def __init__(self,versions,tape,step):
        self.versions=tuple(versions)
        self.times=[r["effectiveAt"] for r in self.versions]
        if self.times!=sorted(self.times):
            raise ValueError("模拟风控版本顺序无效")
        self.tape=tape
        self.step=step
        self.models={}
        self.results=[]

    def current(self,at):
        pos=bisect_right(self.times,at)
        return self.versions[pos-1] if pos else None

    def proof(self, at, side, signal_close, context, actual_funding=None):
        row=self.current(at)
        if row is None or (row["policy"] is None and row["hmm"] is None):
            return None
        result=decide(row["policy"],context)
        h=row["hmm"]; gate=None
        if result["ok"] and h:
            model=h["model"]
            key=fingerprint(model)
            if key not in self.models:
                self.models[key]=anchored(self.tape,self.step,model)
            p=self.models[key].get(signal_close)
            prob=p[h["state"]]*100 if p else None
            h_ok=prob is not None and prob>=h["min"]
            gate={"state":h["state"],"min":h["min"],"probability":prob,"availableAt":signal_close,"trainCutoff":model["cut"]}
            if not h_ok:
                result={"ok":False,"policy":"HMM 因果过滤/1","code":"hmm" if p else "hmm-data",
                        "reason":"HMM 目标状态概率不足" if p else "缺少训练截止后的连续行情，禁止开仓"}
        record={"time":at,"signalAvailableAt":signal_close,"revision":row["revision"],"digest":row["digest"],
                "side":side,"decision":result,"hmm":gate,"risk":{k:v if finite(v) else None for k,v in context.items()},
                "fundingRate":actual_funding}
        self.results.append(record)
        if len(self.results)>128:
            del self.results[0]
        return record
