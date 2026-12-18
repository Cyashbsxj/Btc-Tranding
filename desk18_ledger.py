"""Offline/test ledger foundation for BTC Quant Desk v1.1. No network or broker API."""
from contextlib import closing
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_EVEN
import hashlib
import json
import sqlite3

SAT = 100_000_000
MICRO = Decimal("0.000001")
ONE = Decimal(1)


def dec(value):
    if isinstance(value, bool):
        raise ValueError("Boolean is not an amount")
    v = Decimal(str(value))
    if not v.is_finite():
        raise ValueError("Non-finite amount")
    return v


def money(x):
    return format(dec(x).quantize(MICRO, rounding=ROUND_HALF_EVEN), "f")


def encode(val):
    return json.dumps(val, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def checksum(val):
    return hashlib.sha256(encode(val).encode("utf-8")).hexdigest()


def policy(config):
    c = json.loads(encode(config))
    if c.get("mode") not in ("net", "hedged", "independent"):
        raise ValueError("Unknown position model")
    if c.get("recovery") not in ("auto", "manual"):
        raise ValueError("Recovery preference required")
    c["initial"] = money(c["initial"])
    if not ONE <= dec(c["initial"]) <= Decimal("1000000000"):
        raise ValueError("Invalid initial simulated capital")
    for k, lo, hi in (("leverage", 1, 125), ("fee", 0, ".01"), ("slippage", 0, ".01")):
        v = dec(c[k])
        if not dec(lo) <= v <= dec(hi):
            raise ValueError("Invalid " + k)
        c[k] = str(v)
    rules = c["rules"]
    if not isinstance(rules, dict) or not 1 <= len(rules) <= 20 or (c["mode"] == "independent" and len(rules) != 1):
        raise ValueError("Account must have a valid number of frozen strategy versions")
    for key, row in rules.items():
        if not isinstance(key, str) or not key or not isinstance(row.get("version"), str) or not row["version"]:
            raise ValueError("Missing rule identity/version")
        if type(row.get("period")) is not int or row["period"] not in (300000,900000,1800000,3600000,7200000,14400000,86400000):
            raise ValueError("Unsupported signal period")
        if not Decimal(0) < dec(row.get("weight", 1)) <= ONE:
            raise ValueError("Invalid budget weight")
    if sum(dec(r.get("weight", 1)) for r in rules.values()) > ONE:
        raise ValueError("Shared equity allocation exceeds 100%")
    return c


class Ledger:
    """Transactions atomically commit fills, fees, targets and per-account cursor.

    Caller supplies independently verified closed-bar decision batches. This foundation is
    deliberately not attached to the legacy scheduler; it never treats a missing signal as flat.
    """
    def __init__(self, path):
        self.path = str(path)
        with closing(self.db()) as db:
            db.executescript("""
             PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, config TEXT NOT NULL, state TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS events(account TEXT REFERENCES accounts(id), ts INTEGER, digest TEXT NOT NULL,
                report TEXT NOT NULL, PRIMARY KEY(account,ts));
            """)

    def db(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.execute("PRAGMA foreign_keys=ON")
        return db

    @staticmethod
    def _get(db, key):
        row = db.execute("SELECT config,state FROM accounts WHERE id=?", (key,)).fetchone()
        if row is None:
            raise KeyError(key)
        return [json.loads(r) for r in row]

    @staticmethod
    def _store(db, key, state):
        db.execute("UPDATE accounts SET state=? WHERE id=?", (encode(state), key))

    def create(self, key, config):
        if not isinstance(key,str) or not 1<=len(key)<=100:
            raise ValueError("Invalid id")
        c = policy(config)
        st = {"status":"paused","cash":c["initial"],"pnl":money(0),"fees":money(0),"target":{},
              "long":{"qty":0,"basis":"0"},"short":{"qty":0,"basis":"0"},"last":None,
              "recover_from":None,"skip":[],"lastByRule":{}}
        with closing(self.db()) as db,db:
            db.execute("INSERT INTO accounts VALUES (?,?,?)",(key,encode(c),encode(st)))

    def inspect(self, key):
        with closing(self.db()) as db:return self._get(db,key)

    def log(self, key):
        with closing(self.db()) as db:
            self._get(db,key)
            return [json.loads(x[0]) for x in db.execute("SELECT report FROM events WHERE account=? ORDER BY ts",(key,))]

    def action(self, key, choice, cutoff=None):
        with closing(self.db()) as db,db:
            db.execute("BEGIN IMMEDIATE")
            c,s=self._get(db,key)
            if choice=="start" and not s["status"]=="paused":
                raise ValueError("Only paused accounts may start")
            if choice=="start":
                if s["recover_from"] is not None:
                    raise ValueError("Select a recovery action to continue this account")
                s["status"]="running"
            elif choice=="pause":
                s["status"]="paused"
            elif choice=="catchup":
                if s["status"] not in ("pending","paused","recovering") or s["recover_from"] is None:
                    raise ValueError("No interrupted run to recover")
                s["status"]="recovering"
            elif choice=="skip":
                if s["status"] not in ("pending","paused","recovering") or s["recover_from"] is None or type(cutoff) is not int or cutoff<s["recover_from"]:
                    raise ValueError("Skip requires an explicit cutoff within a recovery run")
                start=max(s["last"] or 0,s["recover_from"])
                if cutoff<start: raise ValueError("Cutoff predates the account cursor")
                s["skip"].append({"after":start,"through":cutoff})
                s["last"]=cutoff
                s["status"]="running";s["recover_from"]=None
            elif choice=="verified":
                if s["status"]!="recovering" or cutoff!=s["last"]:
                    raise ValueError("Recovery cannot continue without the verified cursor")
                s["status"]="running";s["recover_from"]=None
            else:raise ValueError("Unknown recovery action")
            self._store(db,key,s)
            return s

    def prepare_restart(self, interrupted_at):
        if type(interrupted_at) is not int or interrupted_at<0:raise ValueError("Invalid interruption time")
        with closing(self.db()) as db,db:
            db.execute("BEGIN IMMEDIATE")
            for key,raw,c in db.execute("SELECT id,state,config FROM accounts").fetchall():
                s,c=json.loads(raw),json.loads(c)
                if s["status"]=="running":
                    s["recover_from"]=s["last"] if s["last"] is not None else interrupted_at
                    s["status"]="recovering" if c["recovery"]=="auto" else "pending"
                    self._store(db,key,s)
            return {key:json.loads(raw)["status"] for key,raw in db.execute("SELECT id,state FROM accounts")}

    @staticmethod
    def _mark(s,px):
        return dec(s["cash"])+(px-dec(s["long"]["basis"]))*s["long"]["qty"]/SAT+(dec(s["short"]["basis"])-px)*s["short"]["qty"]/SAT

    def step(self, key, ts, mark, targets):
        if type(ts) is not int or ts<=0 or not Decimal(0)<dec(mark)<Decimal("100000000"):
            raise ValueError("Invalid time or price")
        if not isinstance(targets,dict) or not targets:
            raise ValueError("No complete strategy decisions")
        mark=dec(mark)
        payload={"ts":ts,"mark":format(mark.normalize(),"f"),"targets":targets}
        token=checksum(payload)
        with closing(self.db()) as db,db:
            db.execute("BEGIN IMMEDIATE")
            c,s=self._get(db,key)
            past=db.execute("SELECT digest,report FROM events WHERE account=? AND ts=?",(key,ts)).fetchone()
            if past:
                if past[0]!=token:raise ValueError("Same time received with different inputs")
                return json.loads(past[1])
            if s["status"] not in ("running","recovering"):raise ValueError("Account is not executing")
            if s["last"] is not None and ts<=s["last"]:raise ValueError("Out-of-order decision")
            due={k for k,r in c["rules"].items() if ts%r["period"]==0}
            if due!=set(targets):raise ValueError("Incomplete, early or unknown strategy decisions")
            floor=s["last"] if s["last"] is not None else s["recover_from"]
            if floor is not None and min((floor//r["period"]+1)*r["period"] for r in c["rules"].values())<ts:
                raise ValueError("Missing prior close; catch up before continuing")
            equity=self._mark(s,mark)
            cap=max(0,int(equity*dec(c["leverage"])*SAT/mark))
            for rid,x in targets.items():
                if not isinstance(x,dict) or x.get("version")!=c["rules"][rid]["version"] or type(x.get("qty")) is not int or abs(x["qty"])>10000*SAT:
                    raise ValueError("Invalid or changed strategy version/target")
                if not isinstance(x.get("reason"),str) or len(x["reason"])>400:
                    raise ValueError("A decision reason is required")
                s["target"][rid]=x;s["lastByRule"][rid]=ts
            adjusted={}
            for rid,x in sorted(s["target"].items()):
                limit=int(dec(c["rules"][rid].get("weight",1))*cap)
                adjusted[rid]=max(-limit,min(limit,x["qty"]))
            long=sum(max(0,x) for x in adjusted.values());short=sum(max(0,-x) for x in adjusted.values())
            if c["mode"]!="hedged":long,short=max(0,long-short),max(0,short-long)
            if long+short>cap:
                total=long+short;long,short=long*cap//total,short*cap//total
            new={"long":long,"short":short};fills=[]
            # Reductions free margin before additions. The max gross exposure uses shared equity.
            moves=sorted(new,key=lambda k:(new[k]-s[k]["qty"]>=0,k))
            for side in moves:
                cur=s[side];old=cur["qty"];wanted=new[side];delta=wanted-old
                if not delta:continue
                qty=abs(delta);buy=(side=="long")== (delta>0)
                fill=mark*(ONE+dec(c["slippage"])*(1 if buy else -1));notional=fill*qty/SAT
                fee=dec(money(notional*dec(c["fee"])))
                realized=Decimal(0)
                if delta>0:cur["basis"]=str((dec(cur["basis"])*old+fill*qty)/wanted)
                else:
                    realized=(fill-dec(cur["basis"]))*qty/SAT*(1 if side=="long" else -1)
                    if wanted==0:cur["basis"]="0"
                cur["qty"]=wanted;s["cash"]=money(dec(s["cash"])+realized-fee)
                s["pnl"]=money(dec(s["pnl"])+realized);s["fees"]=money(dec(s["fees"])+fee)
                fills.append({"side":side,"effect":"open" if delta>0 else "close","qty":qty,
                              "fill":money(fill),"fee":money(fee),"pnl":money(realized),"slippage_cost":money(abs(fill-mark)*qty/SAT)})
            s["last"]=ts
            note={"ts":ts,"mode":c["mode"],"mark":money(mark),"targets":s["target"],"adjusted":adjusted,
                  "reductions":{k:x["qty"]-adjusted[k] for k,x in s["target"].items() if x["qty"]!=adjusted[k]},
                  "fills":fills,"long":long,"short":short,"cash":s["cash"],"fees":s["fees"],"equity":money(self._mark(s,mark)),
                  "recovery":s["status"]=="recovering","funding":"not-modeled","liquidation":"not-modeled"}
            db.execute("INSERT INTO events VALUES (?,?,?,?)",(key,ts,token,encode(note)))
            self._store(db,key,s)
            return json.loads(encode(note))

