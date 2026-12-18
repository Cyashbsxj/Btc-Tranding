"""Local paper-only scheduler. State is private to the 8766 dashboard."""
import json
import threading
import time
from pathlib import Path

import requests

BAR = 900000
DAY = 86400000
STATE = Path(__file__).with_name("paper_8766.json")


def now():
    return int(time.time()*1000)


def review(trade):
    net = trade["pnl"]
    cost = trade["fees"]+trade["funding"]
    gross = net+cost
    reason = trade["reason"]
    if net < 0 and gross >= 0:
        reason += " · 扣除手续费及资金费后转亏"
    elif net < 0:
        reason += " · 价差损失（含滑点）"
    return {"time":trade["exitTime"],"side":trade["side"],"reason":reason,
            "gross":gross,"cost":cost,"net":net}


def compare(history, funding, replay, current, risk, state):
    period = state.get("period",BAR)
    per_day=DAY//period
    bars = history(60+201/per_day+1,state.get("bar","15m"))[-(60*per_day+201):]
    rates = funding(60)
    if len(bars)<60*per_day+200 or not rates or bars[-1]["ts"] < now()//period*period-2*period:
        raise ValueError("历史行情或资金费不足，保留原参数")
    split = len(bars)-20*per_day

    def score(data, floor):
        result = replay(data, rates, risk_fraction=risk, strategy_mode="reclaim",
                        period=period, priority=state.get("priority","stop"), maximum=state.get("maximum",0),
                        versions=[{"from":0, "floor":floor}])
        return {"floor":floor, "net":round(result["netPnl"],2),
                "drawdown":round(abs(result["maxDrawdownPct"]),3),
                "count":result["trades"]}

    train = [score(bars[:split], x) for x in (1.1,1.2,1.3,1.4)]
    baseline = next(x for x in train if x["floor"]==current)
    best = max([baseline]+[x for x in train if x["count"]>=15 and x["net"]>0
                           and x["drawdown"]<=baseline["drawdown"]], key=lambda x:x["net"])
    # The previous 201 bars warm up indicators only. Pick a candidate before validation.
    test = bars[split-201:]
    old, candidate = score(test,current), score(test,best["floor"])
    passed = (candidate["count"]>=8 and old["count"]>=8
              and candidate["net"]>max(0,old["net"])
              and candidate["drawdown"]<=old["drawdown"])
    return {"train":train, "old":old, "candidate":candidate, "passed":passed,
            "until":bars[-1]["ts"]+period,"time":now()}


class Paper:
    def __init__(self, account, history, funding, replay, evaluate, base):
        self.lock = threading.RLock()
        self.history, self.funding, self.replay = history, funding, replay
        self.evaluate, self.base = evaluate, base
        self.account = account
        self.data = json.loads(STATE.read_text("utf8")) if STATE.exists() else {}
        account.update(self.data.get("account",{}))
        self.status = {"boot":now()}
        self.wake = threading.Event()
        if account.get("started") and "comparisonStart" not in account:
            account["comparisonStart"] = (now()//BAR+1)*BAR
            self.save()

    def save(self):
        self.data["account"] = self.account.copy()
        tmp = STATE.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data,ensure_ascii=False,allow_nan=False),"utf8")
        tmp.replace(STATE)

    def changed(self):
        if not self.account.get("started"):
            self.data = {}
        elif self.account["active"]:
            self.data = {"versions":[]}
            period=self.account.get("period",BAR)
            self.account["comparisonStart"] = (self.account["started"]//period+1)*period
        self.save()
        self.wake.set()

    def entry_gates(self):
        with self.lock:
            versions=list(self.data.get("entryGateVersions",[]))
            clock=now()
            active=next((r for r in reversed(versions) if r["effectiveAt"]<=clock),None)
            pending=next((r for r in reversed(versions) if r["effectiveAt"]>clock),None)
            rows=self.data.get("snapshot",{}).get("entryGateEvidence",[])
            # Expose compact version metadata rather than the full calibration array.
            def summary(row):
                if row is None: return None
                h=row["hmm"]
                return {k:row[k] for k in ("revision","effectiveAt","createdAt","bar","digest","policy")} | {
                    "hmm": {"state":h["state"],"min":h["min"],"cut":h["model"]["cut"]} if h else None}
            return {"supported":True,"running":bool(self.account.get("active")),"bar":self.account.get("bar"),
                    "session":self.account.get("started"),"revision":versions[-1]["revision"] if versions else 0,
                    "active":summary(active),"pending":summary(pending),"events":rows[-60:],"source":"模拟账户，不含真实订单"}

    def update_entry_gates(self,body):
        from legacy_paper_gate import append_version
        if not isinstance(body,dict) or set(body)!={"intent","session","revision","config"} or body["intent"]!="apply-next-closed-signal":
            raise ValueError("请在本机明确确认仅影响下一根及之后的新入场。")
        with self.lock:
            if not self.account.get("active") or not self.account.get("started") or body["session"]!=self.account["started"]:
                raise RuntimeError("没有相同的运行中模拟会话。刷新页面再操作；不会重启或重置。")
            old=self.data.get("entryGateVersions",[])
            current=old[-1]["revision"] if old else 0
            if type(body["revision"]) is not int or body["revision"]!=current:
                raise RuntimeError("配置已改变，请先刷新状态，避免覆盖别处的改动。")
            period=self.account.get("period",BAR)
            self.data["entryGateVersions"]=append_version(old,body["config"],self.account.get("bar","15m"),period,now())
            try:
                self.save()
            except OSError:
                self.data["entryGateVersions"]=old
                raise
            self.wake.set()
            return self.entry_gates()

    def output(self):
        with self.lock:
            snap = self.data.get("snapshot",{})
            state = self.account
            result = {"equity":state.get("initial",10000),"pnl":0,"position":None,
                      "trades":[],"message":"等待收盘数据同步",**snap,**state}
            result["worker"] = {**self.status,"next":self.data.get("next"),
                                "reviews":self.data.get("reviews",[])[-10:],
                                "report":self.data.get("report"),
                                "versions":self.data.get("versions",[])[-10:]}
            return result

    def quote(self):
        response = requests.get(self.base+"/api/v5/market/ticker",
                                params={"instId":"BTC-USDT-SWAP"},timeout=4)
        response.raise_for_status()
        tick = response.json()["data"][0]
        ts = int(tick["ts"])
        if abs(now()-ts)>30000:
            raise ValueError("行情时间异常")
        with self.lock:
            self.status.update(price=float(tick["last"]),quoteTs=ts)

    def decide(self):
        with self.lock:
            state = self.account.copy()
            versions = list(self.data.get("versions",[]))
            entry_gates = list(self.data.get('entryGateVersions',[]))
            latest = self.data.get("snapshot",{}).get("barTs",0)
            if "dailyCounts" not in self.data.get("snapshot",{}):
                latest = 0
        period=state.get('period',BAR)
        if max(latest,state['startTs'])+2*period>now():
            return
        if not self.status.get("quoteTs") and not self.status.get("quoteError"):
            return
        if now()-self.status.get("quoteTs",0)>30000:
            raise ValueError("等待实时行情恢复")
        snapshot = self.evaluate(state,versions,entry_gates) if entry_gates else self.evaluate(state,versions)
        if snapshot.get("barTs",state["startTs"])+2*period<=now():
            raise ValueError("等待最新已收盘K线")
        with self.lock:
            if state!=self.account or versions!=self.data.get("versions",[]) or entry_gates!=self.data.get("entryGateVersions",[]):
                return
            reviews = self.data.setdefault("reviews",[])
            for trade in snapshot["trades"]:
                if not reviews or trade["exitTime"]>reviews[-1]["time"]:
                    reviews.append(review(trade))
            self.data["snapshot"]=snapshot
            self.save()

    def optimize(self):
        with self.lock:
            state = self.account.copy()
            if state["strategyMode"]!="reclaim" or now()<self.data.get("next",0):
                return
            versions = self.data.get("versions",[])
            current = versions[-1]["floor"] if versions else 1.1
            self.status["running"]=True
        try:
            report = compare(self.history,self.funding,self.replay,current,state["riskFraction"],state)
            with self.lock:
                if state!=self.account:
                    return
                period=state.get("period",BAR)
                if report["passed"]:
                    self.data.setdefault("versions",[]).append({
                        "from":(now()//period+1)*period,"floor":report["candidate"]["floor"]})
                self.data.update(report=report,next=now()+DAY)
                self.save()
        finally:
            self.status["running"]=False

    def loop(self, task, interval):
        while True:
            start = time.monotonic()
            delay = interval
            if self.account.get("active"):
                try:
                    task()
                    self.status.pop(task.__name__+"Error",None)
                except Exception as exc:
                    self.status[task.__name__+"Error"]=str(exc)[:180]
                    if task==self.optimize:
                        delay=300
            wait=max(.2,delay-(time.monotonic()-start))
            if task==self.decide:
                self.wake.wait(wait)
                self.wake.clear()
            else:
                time.sleep(wait)

    def start(self):
        for task,interval in [(self.quote,5),(self.decide,10),(self.optimize,30)]:
            threading.Thread(target=self.loop,args=(task,interval),daemon=True).start()

