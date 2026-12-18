"""Small localhost-only HTTP service for the hand-built BTC dashboard."""
import hashlib, json, re
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import time
import math
import threading, webbrowser, sys
from concurrent.futures import ThreadPoolExecutor
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from urllib.parse import quote
import requests

HOST, PORT = "127.0.0.1", 8766
BASE = "https://www.okx.com"
LIVE_PAPER = {"active":False,"started":None,"startTs":None}
LIVE_HTML = r'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BTC 实时行情</title><style>
*{box-sizing:border-box}body{margin:0;background:#0b0b0c;color:#f4f4f5;font:14px/1.5 'Segoe UI','Microsoft YaHei',sans-serif;padding:24px}.wrap{max-width:1000px;margin:auto}.top{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #333;padding-bottom:14px}.muted{color:#929299}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.card{background:#171719;border:1px solid #333;border-radius:6px;padding:16px}.label{color:#929299;font-size:12px}.value{font-size:24px;font-weight:700;margin-top:8px;font-variant-numeric:tabular-nums}.green{color:#00f5a0}.red{color:#ff315f}canvas{width:100%;height:340px;background:#101012;border:1px solid #303034;border-radius:5px}.foot{font-size:12px;color:#929299;margin-top:12px}@media(max-width:650px){body{padding:12px}.grid{grid-template-columns:repeat(2,1fr)}.value{font-size:19px}}
</style><div class="wrap"><div class="top"><div><b>BTC-PERP · 实时行情</b><div class="muted">OKX BTC-USDT-SWAP 公共数据 · 只读</div></div><div id="state" class="muted">连接中…</div></div><div class="grid"><div class="card"><div class="label">最新成交价</div><div id="price" class="value">—</div></div><div class="card"><div class="label">24小时涨跌</div><div id="change" class="value">—</div></div><div class="card"><div class="label">资金费率</div><div id="funding" class="value">—</div></div><div class="card"><div class="label">未平仓量</div><div id="oi" class="value">—</div></div></div><canvas id="chart" width="1000" height="340"></canvas><div class="foot">行情约每5秒刷新；K线约每15秒刷新。若更新时间停止变化，请确认本地服务窗口仍在运行。</div></div><script>
const $=id=>document.getElementById(id),fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:2});async function market(){try{let r=await fetch('/api/market',{cache:'no-store'});if(!r.ok)throw Error(r.status);let j=await r.json(),t=j.ticker||{},f=j.funding||{},o=j.oi||{},change=t.last&&t.open24h?(+t.last/+t.open24h-1)*100:0;$('price').textContent=t.last?fmt(t.last):'—';$('change').textContent=(change>=0?'+':'')+change.toFixed(2)+'%';$('change').className='value '+(change>=0?'green':'red');$('funding').textContent=f.fundingRate?(+f.fundingRate*100).toFixed(4)+'%':'—';$('oi').textContent=o.oi?fmt(o.oi)+' 张':'—';$('state').textContent='已更新 '+new Date(j.updated).toLocaleTimeString();$('state').className='green'}catch(e){$('state').textContent='行情连接失败：'+e.message;$('state').className='red'}}async function candles(){try{let r=await fetch('/api/candles?bar=15m',{cache:'no-store'});if(!r.ok)throw Error(r.status);let j=await r.json(),a=j.candles||[],c=$('chart'),g=c.getContext('2d'),w=c.width,h=c.height;g.clearRect(0,0,w,h);if(!a.length)return;let lo=Math.min(...a.map(x=>x.l)),hi=Math.max(...a.map(x=>x.h)),pad=(hi-lo)*.06||1;lo-=pad;hi+=pad;let y=p=>20+(hi-p)/(hi-lo)*(h-45),step=(w-70)/a.length;g.strokeStyle='#242428';for(let k=0;k<5;k++){let yy=15+k*(h-40)/4;g.beginPath();g.moveTo(50,yy);g.lineTo(w-8,yy);g.stroke()}a.forEach((b,i)=>{let x=50+i*step+step/2,col=b.c>=b.o?'#00f5a0':'#ff315f';g.strokeStyle=col;g.fillStyle=col;g.beginPath();g.moveTo(x,y(b.h));g.lineTo(x,y(b.l));g.stroke();g.fillRect(x-Math.max(1,step*.28),Math.min(y(b.o),y(b.c)),Math.max(1,step*.56),Math.max(1,Math.abs(y(b.o)-y(b.c))))});g.fillStyle='#aaa';g.font='12px Segoe UI';g.fillText('15分钟K线 · 含当前未收盘K线',12,18)}catch(e){$('state').textContent='K线连接失败：'+e.message;$('state').className='red'}}market();candles();setInterval(market,5000);setInterval(candles,15000);
</script></html>'''

PERIODS = {"5m":300000,"15m":900000,"30m":1800000,"1H":3600000,"2H":7200000,"4H":14400000}

def settings(bar, priority, maximum=0, goal=0):
    if bar not in PERIODS or priority not in ("stop","target","nearest"):
        raise ValueError("周期或同根处理方式无效")
    if not 0<=maximum<=288 or not 0<=goal<=288 or (maximum and goal>maximum):
        raise ValueError("每日笔数应为 0–288，目标不能高于上限")
    return PERIODS[bar]

def history_page(session, endpoint, params, label, page, attempts=4, timeout=(6,15)):
    for attempt in range(attempts):
        try:
            response=session.get(BASE+"/api/v5/"+endpoint,params=params,timeout=timeout)
            if response.status_code not in (408,429,500,502,503,504):
                response.raise_for_status()
                result=response.json()
                if result.get("code")=="0":
                    return result["data"]
                if result.get("code") not in ("50011","50040","50013"):
                    raise RuntimeError(f"{label}第{page}页 · OKX {result.get('code')} {result.get('msg')}")
                reason="OKX 暂时限流或繁忙"
            else:
                reason=f"HTTP {response.status_code}"
        except requests.exceptions.SSLError as exc:
            if "CERTIFICATE_VERIFY_FAILED" in str(exc):
                raise RuntimeError(f"{label}第{page}页 · HTTPS 证书校验失败，请检查系统时间和网络证书") from exc
            reason="HTTPS 连接被中断"
        except (requests.Timeout,requests.ConnectionError,requests.exceptions.ChunkedEncodingError,ValueError) as exc:
            reason="行情连接中断或返回不完整（"+type(exc).__name__+"）"
        if attempt+1<attempts:
            time.sleep(0.6*2**attempt)
    raise RuntimeError(f"{label}第{page}页 · {reason}，重试 {attempts-1} 次仍失败，请检查网络后重新运行")


def history_pages(days,bar=None):
    cursor=int(time.time()*1000)
    cutoff=cursor-int(days*86400000)
    endpoint="market/history-candles" if bar else "public/funding-rate-history"
    params={"instId":"BTC-USDT-SWAP","limit":"300" if bar else "400"}
    if bar:
        params["bar"]=bar
    label=f"{bar} K线" if bar else "资金费"
    page=0
    with requests.Session() as session:
        while cursor>cutoff:
            page+=1
            params["after"]=str(cursor)
            batch=history_page(session,endpoint,params,label,page)
            if not batch:
                break
            oldest=cursor
            for item in batch:
                ts=int(item[0] if bar else item["fundingTime"])
                oldest=min(oldest,ts)
                if ts>=cutoff and (not bar or item[8]=="1"):
                    yield ts,item
            if oldest>=cursor:
                raise RuntimeError(f"{label}第{page}页时间未推进，已停止下载")
            cursor=oldest
            if cursor>cutoff:
                time.sleep(.15)


def get_history(days=30,bar="15m"):
    unique=dict(history_pages(days,bar))
    return [{"ts":ts,"o":float(a[1]),"h":float(a[2]),"l":float(a[3]),"c":float(a[4]),"v":float(a[5])} for ts,a in sorted(unique.items())]


def get_funding(days=30):
    records=dict(history_pages(days))
    return [{"ts":ts,"rate":float(x.get("realizedRate") or x["fundingRate"])} for ts,x in sorted(records.items())]

LONG_BACKTEST_YEARS = {365: 1, 1095: 3, 2190: 6, 3650: 10}
DAY_MS = 86400000
FUND_MAX_GAP = 8 * 3600000
_LONG_BACKTEST_SLOT = threading.BoundedSemaphore(1)


def long_backtest_window(years, period, now_ms):
    from calendar import monthrange
    end = now_ms // period * period
    stamp = datetime.fromtimestamp(end / 1000, timezone.utc)
    year = stamp.year - years
    start = stamp.replace(year=year, day=min(stamp.day, monthrange(year, stamp.month)[1]))
    return int(start.timestamp() * 1000), end


def archive_funding_links(begin, end):
    if begin > end:
        return []
    exchange_tz = timezone(timedelta(hours=8))
    month = datetime.fromtimestamp(begin/1000, exchange_tz).replace(day=1,hour=0,minute=0,second=0,microsecond=0)
    begin = int(month.timestamp()*1000)
    params = {"module":"3", "instType":"SWAP", "instFamilyList":"BTC-USDT",
              "dateAggrType":"monthly", "begin":str(begin), "end":str(end)}
    with requests.Session() as session:
        entries = history_page(session, "public/market-data-history", params, "月度资金费存档", 1)
    links = []
    for part in entries:
        for group in part.get("details", []):
            for item in group.get("groupDetails", []):
                name = item.get("filename","")
                if name.startswith("BTC-USDT-SWAP-fundingrates-") and name.endswith(".zip"):
                    links.append((name, item["url"]))
    return links


from functools import lru_cache

@lru_cache(maxsize=64)
def read_monthly_funding(name, url):
    import csv, io, math, zipfile
    target = urlparse(url)
    if (target.scheme, target.netloc) != ("https", "static.okx.com") or target.path.rsplit("/",1)[-1] != name:
        raise ValueError("资金费存档链接与 OKX 文件名不符")
    with requests.get(url, timeout=(6,20), stream=True, allow_redirects=False) as response:
        if response.status_code != 200:
            raise RuntimeError(f"资金费存档下载失败：{name}（HTTP {response.status_code}）")
        data = response.raw.read(1048577, decode_content=True)
    if len(data)>1048576:
        raise RuntimeError("资金费存档超出预期大小")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        member = z.getinfo(name[:-4]+".csv")
        if member.file_size>1048576: raise RuntimeError("资金费存档解压大小超限")
        with z.open(member) as f:
            rows = tuple((int(row["funding_time"]),float(row["funding_rate"]))
                         for row in csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
                         if row.get("instrument_name")=="BTC-USDT-SWAP")
    if not rows or any(ts<=0 or not math.isfinite(rate) for ts,rate in rows):
        raise RuntimeError(f"资金费存档字段缺失或异常：{name}")
    return rows


def verify_funding_interval(rows, start, end):
    ordered = sorted({r["ts"]:r["rate"] for r in rows if start<=r["ts"]<=end}.items())
    points = [start, *(ts for ts,_ in ordered), end]
    for first,second in zip(points,points[1:]):
        if second-first>FUND_MAX_GAP:
            gap = datetime.fromtimestamp(first/1000, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
            raise RuntimeError(f"资金费记录在 {gap} 附近不连续，未运行回测（不会把缺失资金费当作 0）")
    if not ordered: raise RuntimeError("所选区间无资金费数据，未运行回测")
    return [{"ts":ts,"rate":rate} for ts,rate in ordered]


def long_backtest_funding(start,end):
    start_label=datetime.fromtimestamp(start/1000,timezone.utc).date().isoformat()
    # Fail fast for requested ranges before the archive begins, before downloading years of candles.
    first = archive_funding_links(start,min(end,start+27*DAY_MS))
    if not first:
        raise RuntimeError(f"OKX 没有提供覆盖回测起点 {start_label} 的 BTC 永续资金费存档，无法运行完整回测")
    recent = get_funding(90)
    first_recent = min((r["ts"] for r in recent),default=end)
    links=dict(first)
    cursor=start
    stop=min(end,first_recent)
    while cursor<stop:
        boundary=min(cursor+240*DAY_MS,stop)
        links.update(archive_funding_links(cursor,boundary))
        cursor=boundary+1
    stored = [{"ts":ts,"rate":rate} for name,url in links.items() for ts,rate in read_monthly_funding(name,url)]
    # Prefer the live public funding API where it overlaps the archived files.
    return verify_funding_interval(stored+recent,start,end)


def long_backtest_inputs(years,bar,period):
    now=int(time.time()*1000)
    start,end=long_backtest_window(years,period,now)
    funding=long_backtest_funding(start,end)
    warmup=start-201*period
    needed=(end-warmup)//period
    history=get_history((now-warmup)/DAY_MS+1,bar)
    candles=[b for b in history if warmup<=b["ts"]<end]
    if (len(candles)!=needed or candles[0]["ts"]!=warmup or candles[-1]["ts"]!=end-period
        or any(b["ts"]-a["ts"]!=period for a,b in zip(candles,candles[1:]))):
        raise RuntimeError(f"{bar} K线未覆盖完整区间（需 {needed} 根含预热，实际 {len(candles)} 根），未运行回测")
    return candles,funding


STRATEGIES={"reclaim":"顺势假突破收回","adaptive":"自适应双状态","dual_state":"双状态策略","trend_pullback":"趋势回踩","mean_reversion":"区间均值回归","donchian_breakout":"唐奇安突破","ema_cross":"EMA交叉动量"}

RESEARCH_STRATEGIES = {
    "vol_squeeze":"波动压缩突破",
    "dual_horizon":"双窗口趋势突破",
    "vwap_reclaim":"量加权均价回踩",
    "funding_crowd":"资金费拥挤反转",
}
RESEARCH_EXIT = {"vol_squeeze":(1.6,3.0,24), "dual_horizon":(2.0,4.0,48),
                 "vwap_reclaim":(1.35,2.4,24), "funding_crowd":(1.5,2.6,20)}


def research_signal(mode,j,candles,close,high,low,vol,e20,e50,e200,adx,atr,rsi,mid,sd,fund_times,fund_rates):
    """Read only signal candle j and earlier market data; returns -1, 0 or 1."""
    if j<201 or close[j]<=0:
        return 0
    rel_atr=atr[j]/close[j]
    if not .001<=rel_atr<=.03:
        return 0
    base_vol=sum(vol[j-20:j])/20
    ratio=vol[j]/base_vol if base_vol>0 else 0
    c=close[j]
    if mode=="vol_squeeze":
        prev_width=4*sd[j-1]/mid[j-1] if mid[j-1]>0 else 0
        prior_widths=[4*sd[k]/mid[k] for k in range(j-60,j-1) if mid[k]>0]
        if not prior_widths or not 0<prev_width<=.72*(sum(prior_widths)/len(prior_widths)) or ratio<1.25:
            return 0
        if c>max(high[j-20:j]) and e50[j]>e200[j]: return 1
        if c<min(low[j-20:j]) and e50[j]<e200[j]: return -1
    elif mode=="dual_horizon":
        if adx[j]<24 or ratio<1.10: return 0
        upper=max(high[j-40:j]);lower=min(low[j-40:j])
        if c>upper and c>close[j-24]>close[j-96] and e50[j]>e200[j]: return 1
        if c<lower and c<close[j-24]<close[j-96] and e50[j]<e200[j]: return -1
    elif mode=="vwap_reclaim":
        indices=range(j-47,j+1)
        amount=sum(vol[k] for k in indices)
        if amount<=0 or adx[j]<20 or ratio<.9: return 0
        vwap=sum((high[k]+low[k]+close[k])/3*vol[k] for k in indices)/amount
        if c>vwap and low[j]<=vwap and e20[j]>e50[j]>e200[j] and e50[j]>e50[j-8] and 48<=rsi[j]<=68: return 1
        if c<vwap and high[j]>=vwap and e20[j]<e50[j]<e200[j] and e50[j]<e50[j-8] and 32<=rsi[j]<=52: return -1
    elif mode=="funding_crowd":
        from bisect import bisect_right
        ts=candles[j]["ts"]
        at=bisect_right(fund_times,ts)
        if at<3 or ts-fund_times[at-1]>8*3600000 or ts-fund_times[at-3]>32*3600000 or adx[j]>30:
            return 0
        crowd=sum(fund_rates[at-3:at])/3
        if crowd>=.00015 and close[j-1]>mid[j-1]+1.25*sd[j-1] and c<mid[j]+1.25*sd[j] and c<close[j-1]: return -1
        if crowd<=-.00015 and close[j-1]<mid[j-1]-1.25*sd[j-1] and c>mid[j]-1.25*sd[j] and c>close[j-1]: return 1
    return 0


def run_paper(candles, funding=None, starting_cash=10000., risk_fraction=.0035, fee_rate=.0005, slippage=.0002, strategy_mode="adaptive", live=False, versions=(), comparison_start=None, period=900000, priority="stop", maximum=0, include_daily_equity=False, margin=0., leverage=1.5, minimum_margin=0., allocation=100, validation_trace=None, validation_start=None, entry_gate_versions=(), gate_candles=None):
    """Causal paper replay; adaptive mode only changes thresholds from already closed trades."""
    if strategy_mode not in STRATEGIES and strategy_mode not in RESEARCH_STRATEGIES: raise ValueError("未知策略模式")
    if allocation not in (25,50,75,100) or not 0<=minimum_margin<=100000000:
        raise ValueError("仓位档位或最低开仓保证金无效")
    if len(candles)<202: raise ValueError("至少需要 202 根已收盘 K 线（含指标预热）")
    close=[b["c"] for b in candles]; high=[b["h"] for b in candles]; low=[b["l"] for b in candles]; vol=[b["v"] for b in candles]
    def ema(vals,n):
        out=[]; k=2/(n+1)
        for i,v in enumerate(vals): out.append(v if i==0 else k*v+(1-k)*out[-1])
        return out
    e20,e50,e200=ema(close,20),ema(close,50),ema(close,200)
    tr=[]; plus=[]; minus=[]
    for i in range(len(close)):
        tr.append(max(high[i]-low[i],abs(high[i]-(close[i-1] if i else high[i])),abs(low[i]-(close[i-1] if i else low[i]))))
        up=high[i]-(high[i-1] if i else high[i]); down=(low[i-1] if i else low[i])-low[i]
        plus.append(up if up>down and up>0 else 0.); minus.append(down if down>up and down>0 else 0.)
    atr=[]; psm=[]; msm=[]
    for i in range(len(close)):
        atr.append(tr[i] if i==0 else (atr[-1]*13+tr[i])/14)
        psm.append(plus[i] if i==0 else (psm[-1]*13+plus[i])/14); msm.append(minus[i] if i==0 else (msm[-1]*13+minus[i])/14)
    dx=[100*abs((100*psm[i]/atr[i] if atr[i] else 0)-(100*msm[i]/atr[i] if atr[i] else 0))/max(1e-9,(100*psm[i]/atr[i] if atr[i] else 0)+(100*msm[i]/atr[i] if atr[i] else 0)) for i in range(len(close))]
    adx=[]
    for i,v in enumerate(dx): adx.append(v if i==0 else (adx[-1]*13+v)/14)
    gains=[]; losses=[]
    for i in range(len(close)):
        d=close[i]-(close[i-1] if i else close[i]); gains.append(max(d,0)); losses.append(max(-d,0))
    ag=[]; al=[]
    for i in range(len(close)):
        ag.append(gains[i] if i==0 else (ag[-1]*13+gains[i])/14); al.append(losses[i] if i==0 else (al[-1]*13+losses[i])/14)
    rsi=[(100 if al[i]==0 else 100-100/(1+ag[i]/al[i])) for i in range(len(close))]
    mid=[]; sd=[]
    for i in range(len(close)):
        w=close[max(0,i-19):i+1]; m=sum(w)/len(w); mid.append(m); sd.append((sum((x-m)**2 for x in w)/len(w))**.5)
    z=[(close[i]-mid[i])/sd[i] if sd[i] else 0 for i in range(len(close))]
    funding=sorted(funding or [],key=lambda x:x["ts"]); fund_i=0
    research=RESEARCH_EXIT.get(strategy_mode)
    fund_times=[r["ts"] for r in funding] if research else []
    fund_rates=[r["rate"] for r in funding] if research else []
    equity=starting_cash; peak=equity; max_dd=0.; position=None; trades=[]; curve=[]
    day_bars=86400000//period
    if validation_trace is not None:
        if live or type(validation_start) is not int or not 201 <= validation_start < len(candles):
            raise ValueError("Invalid frozen validation start")
        validation_trace["marked"]=[starting_cash]
        validation_trace["trades"]=trades
    daily_equity=[starting_cash] if not live or include_daily_equity else []
    custom = strategy_mode == "reclaim"
    if custom and any(b["ts"]-a["ts"] != period for a,b in zip(candles,candles[1:])):
        raise ValueError("行情缺失，停止推演，请重新同步")
    samples = {"多": [], "空": []}
    changes = []

    def profile(direction, j=-1):
        recent = samples[direction][-8:]
        net = sum(recent)
        strict = len(recent)==8 and net<0
        close_ts = candles[j]["ts"]+period
        floor = next((v["floor"] for v in reversed(versions) if v["from"]<=close_ts),1.1)
        return strict, (1.5 if strict else floor), (0.5 if strict else 1)

    def reclaim(j):
        side = 1 if e50[j]>e200[j] else -1
        direction = "多" if side==1 else "空"
        strict, floor, size = profile(direction,j)
        level = min(low[j-12:j]) if side==1 else max(high[j-12:j])
        tip = low[j] if side==1 else high[j]
        mean = sum(vol[j-20:j])/20
        ratio = vol[j]/mean if mean else 0
        conditions = [
            (side*(e50[j]-e50[j-4])>0 and e50[j]!=e200[j], "EMA50 斜率未确认"),
            (.001<=atr[j]/close[j]<=.03, "波动率超出范围"),
            (side*(level-tip)>0 and side*(close[j]-level)>0, "未刺穿并收回前12根极值"),
            (side*(close[j]-mid_price(j))>0, "未收在有利半区"),
            (ratio>=floor, "成交量不足")]
        missing = [why for ok,why in conditions if not ok]
        label = "防守" if strict else "基准"
        note = "、".join(missing) or "条件满足，下一根开盘模拟入场"
        return (0 if missing else side), size, f"{direction}向{label} · 关键价 {level:.2f} · 量比 {ratio:.2f} / {floor} · {note}"

    def mid_price(j):
        return (high[j]+low[j])/2

    def finish(i,px,reason):
        nonlocal equity,position,peak,max_dd,risk_streak
        p=position; side=p["side"]; exit_px=px*(1-side*slippage); gross=side*p["qty"]*(exit_px-p["entry"])
        fees=fee_rate*(p["qty"]*p["entry"]+p["qty"]*exit_px); pnl=gross-fees-p["funding"]
        equity+=pnl; peak=max(peak,equity); max_dd=min(max_dd,equity/peak-1 if peak else 0)
        trades.append({"entryTime":p["entryTime"],"exitTime":candles[i]["ts"],"side":"多" if side==1 else "空","style":p["style"],"qtyBTC":p["qty"],"entry":p["entry"],"entryMargin":p["entryMargin"],**p["entryRulesUsed"],"stop":p["stop"],"target":p["target"],"exit":exit_px,"turnover":p["qty"]*(p["entry"]+exit_px),"fees":fees,"funding":p["funding"],"pnl":pnl,"reason":reason,"equity":equity})
        if entry_gates is not None and reason!="回测结束平仓":
            risk_streak=risk_streak+1 if pnl<0 else 0
        if custom and reason!="回测结束平仓":
            direction = trades[-1]["side"]
            before = profile(direction)[0]
            samples[direction].append(pnl)
            after = profile(direction)[0]
            if before != after:
                changes.append({"ts":candles[i]["ts"], "side":direction, "mode":"防守" if after else "基准", "net":sum(samples[direction][-8:])})
        position=None
    counts = {}; margin_skipped=0
    entry_gates = None
    if entry_gate_versions:
        from legacy_paper_gate import Gates
        entry_gates=Gates(entry_gate_versions,gate_candles if gate_candles is not None else candles,period)
    risk_day=None; risk_day_start=starting_cash; risk_peak=starting_cash; risk_streak=0
    def target_first(b,p):
        return priority=="target" or (priority=="nearest" and
            abs(b["o"]-p["target"])<abs(b["o"]-p["stop"]))

    def check_levels(i):
        b = candles[i]
        p = position
        hit_stop = b["l"]<=p["stop"] if p["side"]==1 else b["h"]>=p["stop"]
        hit_target = b["h"]>=p["target"] if p["side"]==1 else b["l"]<=p["target"]
        if hit_stop and not (hit_target and target_first(b,p)):
            finish(i, min(b["o"],p["stop"]) if p["side"]==1 else max(b["o"],p["stop"]), "止损")
        elif (b["h"]>=p["target"] if p["side"]==1 else b["l"]<=p["target"]):
            finish(i,p["target"],"止盈")
    for i in range(validation_start if validation_trace is not None else 202 if live else 201,len(candles)):
        b=candles[i]; closed=False
        if entry_gates is not None:
            observed_equity=equity
            if position:
                p=position; mark=candles[i-1]["c"]*(1-p["side"]*slippage)
                observed_equity+=p["side"]*p["qty"]*(mark-p["entry"])-fee_rate*p["qty"]*(p["entry"]+mark)-p["funding"]
            d=(b["ts"]+28800000)//86400000
            if risk_day!=d:
                risk_day=d; risk_day_start=observed_equity; risk_streak=0
            risk_peak=max(risk_peak,observed_equity)
        if position:
            p=position
            while fund_i<len(funding) and funding[fund_i]["ts"]<=p["entryTime"]: fund_i+=1
            while fund_i<len(funding) and p["entryTime"]<funding[fund_i]["ts"]<=b["ts"]:
                p["funding"]+=p["side"]*p["qty"]*p["entry"]*funding[fund_i]["rate"]; fund_i+=1
            stop_hit=(b["l"]<=p["stop"] if p["side"]==1 else b["h"]>=p["stop"]); target_hit=(b["h"]>=p["target"] if p["side"]==1 else b["l"]<=p["target"])
            if research:
                check_levels(i)
                if position and i-p["entryIndex"]+1>=research[2]: finish(i,b["c"],"研究策略持仓到期")
                closed = position is None
            elif custom:
                check_levels(i)
                if position and i-p["entryIndex"]>=15:
                    finish(i,b["c"],"持仓满16根")
                closed = position is None
            elif stop_hit and not (target_hit and target_first(b,p)): finish(i,p["stop"],"止损"); closed=True
            elif target_hit: finish(i,p["target"],"止盈/均值回归"); closed=True
            elif i-p["entryIndex"]>= (32 if p["style"]=="趋势动量" else 16): finish(i,b["c"],"持仓超时"); closed=True
            elif p["style"] in ("趋势动量","EMA交叉") and ((p["side"]==1 and e50[i-1]<e200[i-1]) or (p["side"]==-1 and e50[i-1]>e200[i-1])): finish(i,b["c"],"趋势过滤失效"); closed=True
        day=(b["ts"]+28800000)//86400000
        if not position and not closed and equity>0 and (not maximum or counts.get(day,0)<maximum):
            j=i-1; prev=candles[j]; atr_pct=atr[j]/close[j]; avg_v=sum(vol[max(0,j-20):j])/max(1,min(20,j)); recent=trades[-5:]
            recent_pnl=sum(t["pnl"] for t in recent); tuned=strategy_mode=="adaptive" and len(recent)>=5; tightened=tuned and recent_pnl<0; relaxed=tuned and recent_pnl>0
            adx_floor=26 if tightened else 20 if relaxed else 22; volume_floor=1.25 if tightened else .9 if relaxed else 1.0
            vol_ok=prev["v"]>=avg_v*volume_floor
            trend_long=adx[j]>=adx_floor and close[j]>e200[j] and e50[j]>e200[j] and low[j]<=e20[j] and close[j]>e20[j] and 50<=rsi[j]<=68 and vol_ok
            trend_short=adx[j]>=adx_floor and close[j]<e200[j] and e50[j]<e200[j] and high[j]>=e20[j] and close[j]<e20[j] and 32<=rsi[j]<=50 and vol_ok
            rev_rsi_low=25 if tightened else 32 if relaxed else 30; rev_rsi_high=75 if tightened else 68 if relaxed else 70; rev_z=2.3 if tightened else 1.8 if relaxed else 2.0
            revert_long=adx[j]<=18 and z[j]<=-rev_z and rsi[j]<=rev_rsi_low
            revert_short=adx[j]<=18 and z[j]>=rev_z and rsi[j]>=rev_rsi_high
            prior_high=max(high[max(0,j-20):j]); prior_low=min(low[max(0,j-20):j])
            break_long=close[j]>prior_high and adx[j]>=20 and vol_ok
            break_short=close[j]<prior_low and adx[j]>=20 and vol_ok
            cross_long=e20[j]>e50[j] and e20[j-1]<=e50[j-1] and adx[j]>=18 and vol_ok
            cross_short=e20[j]<e50[j] and e20[j-1]>=e50[j-1] and adx[j]>=18 and vol_ok
            if research:
                choice=research_signal(strategy_mode,j,candles,close,high,low,vol,e20,e50,e200,adx,atr,rsi,mid,sd,fund_times,fund_rates)
                signal=bool(choice)
            elif custom:
                choice, size, detail = reclaim(j)
                signal = bool(choice)
            elif strategy_mode in ("adaptive","dual_state"): signal=(trend_long or trend_short or revert_long or revert_short)
            elif strategy_mode=="trend_pullback": signal=trend_long or trend_short
            elif strategy_mode=="mean_reversion": signal=revert_long or revert_short
            elif strategy_mode=="donchian_breakout": signal=break_long or break_short
            else: signal=cross_long or cross_short
            if .001<=atr_pct<=.03 and signal:
                if research:
                    side,style=choice,RESEARCH_STRATEGIES[strategy_mode]
                elif custom:
                    side, style = choice, "假突破收回 · "+detail.split(" · 关键价")[0]
                elif strategy_mode=="donchian_breakout": side=1 if break_long else -1; style="唐奇安突破"
                elif strategy_mode=="ema_cross": side=1 if cross_long else -1; style="EMA交叉"
                elif strategy_mode=="mean_reversion": side=1 if revert_long else -1; style="区间反转"
                elif strategy_mode=="trend_pullback": side=1 if trend_long else -1; style="趋势动量"
                else: side=1 if trend_long or revert_long else -1; style="趋势动量" if trend_long or trend_short else "区间反转"
                entry=b["o"]*(1+side*slippage); stop_mult=1.5 if style=="趋势动量" else 1.2 if style=="区间反转" else 1.7 if style=="唐奇安突破" else 1.5
                target_mult=2.4 if style=="趋势动量" else 2.8 if style=="唐奇安突破" else 2.0
                stop_dist=stop_mult*atr[j]
                target_atr=target_mult if style in ("趋势动量","唐奇安突破","EMA交叉") else None
                target=entry+side*target_atr*atr[j] if target_atr is not None else mid[j]
                if research:
                    stop_mult,target_atr=research[:2]
                    stop_dist=stop_mult*atr[j]
                    target=entry+side*target_atr*atr[j]
                elif custom:
                    stop_mult,target_atr=1.4,2.5
                    stop_dist=stop_mult*atr[j]
                    target=entry+side*target_atr*atr[j]
                if side*(target-entry)>0:
                    max_entry_margin=min(equity*(allocation/100),margin or equity)
                    if minimum_margin>max_entry_margin+1e-8:
                        margin_skipped+=1
                    else:
                        risk_qty=min(equity*risk_fraction*(size if custom else 1)/stop_dist,max_entry_margin*leverage/entry)
                        risk_margin=risk_qty*entry/leverage
                        raised=risk_margin<minimum_margin
                        qty=minimum_margin*leverage/entry if raised else risk_qty
                        entry_margin=minimum_margin if raised else risk_margin
                        gate=None
                        if entry_gates is not None:
                            context={"equity":equity,"available":equity,"margin":entry_margin,
                                     "notional":entry*qty,"existing":0,"leverage":leverage,
                                     "stopCost":qty*(stop_dist+fee_rate*(2*entry+stop_dist)+slippage*(entry+stop_dist)),
                                     "fee":fee_rate,"slip":slippage,"atr":100*atr_pct,
                                     "relVol":prev["v"]/avg_v if avg_v>0 else None,
                                     "dayLoss":max(0,100*(1-equity/risk_day_start)) if risk_day_start>0 else 100,
                                     "dd":max(0,100*(1-equity/risk_peak)) if risk_peak>0 else 100,"streak":risk_streak}
                            gate=entry_gates.proof(b["ts"],side,prev["ts"]+period,context)
                        if not gate or gate["decision"]["ok"]:
                            counts[day]=counts.get(day,0)+1
                            position={"side":side,"style":style,"qty":qty,"entry":entry,"entryMargin":entry_margin,"entryRulesUsed":{"entryLeverage":leverage,**({"plannedStopLoss":qty*stop_dist} if include_daily_equity else {}),"stopAtrMult":stop_mult,"targetAtrMult":target_atr,"targetBasis":"mid" if target_atr is None else "atr",**({"gateRevision":gate["revision"]} if gate else {})},"entryTime":b["ts"],"entryIndex":i,"stop":entry-side*stop_dist,"target":target,"funding":0.}
                            check_levels(i)
        curve.append(equity)
        if validation_trace is not None:
            mark=equity
            if position:
                p=position
                px=b["c"]*(1-p["side"]*slippage)
                mark+=p["side"]*p["qty"]*(px-p["entry"])-fee_rate*p["qty"]*(p["entry"]+px)-p["funding"]
            validation_trace["marked"].append(mark)
        if daily_equity and len(curve)%day_bars==0:
            mark=equity
            if position:
                p=position
                exit_mark=b["c"]*(1-p["side"]*slippage)
                gross=p["side"]*p["qty"]*(exit_mark-p["entry"])
                fees=fee_rate*p["qty"]*(p["entry"]+exit_mark)
                mark+=gross-fees-p["funding"]
            daily_equity.append(mark)
    open_position=None
    if position:
        open_position={"side":"多" if position["side"]==1 else "空","style":position["style"],"qtyBTC":position["qty"],"entry":position["entry"],"entryMargin":position["entryMargin"],**position["entryRulesUsed"],"stop":position["stop"],"target":position["target"],"entryTime":position["entryTime"],"mark":candles[-1]["c"],"funding":position["funding"]}
        if not live:
            finish(len(candles)-1,candles[-1]["c"],"回测结束平仓")
            curve[-1]=equity
            if len(curve)%day_bars==0: daily_equity[-1]=equity
    wins=sum(t["pnl"]>0 for t in trades); total=sum(t["pnl"] for t in trades); gross_profit=sum(t["pnl"] for t in trades if t["pnl"]>0); gross_loss=-sum(t["pnl"] for t in trades if t["pnl"]<0)
    last_window=trades[-5:]; last_window_pnl=sum(t["pnl"] for t in last_window)
    adaptation={"enabled":strategy_mode=="adaptive","observedTrades":len(trades),"windowTrades":len(last_window),"windowPnl":last_window_pnl,"tightened":strategy_mode=="adaptive" and len(last_window)>=5 and last_window_pnl<0,"relaxed":strategy_mode=="adaptive" and len(last_window)>=5 and last_window_pnl>0,"message":"最近5笔模拟净亏损：后续信号收紧至 ADX≥26、成交量≥1.25倍均量、RSI更严格" if strategy_mode=="adaptive" and len(last_window)>=5 and last_window_pnl<0 else "最近5笔模拟净盈利：后续信号小幅放宽至 ADX≥20、成交量≥0.9倍均量" if strategy_mode=="adaptive" and len(last_window)>=5 and last_window_pnl>0 else "自适应规则：累计5笔平仓前保持基准参数；中性结果使用基准参数" if strategy_mode=="adaptive" else "固定参数模式：不会自动调整"}
    if custom:
        summary = []
        for direction, values in samples.items():
            strict, floor, size = profile(direction)
            summary.append(f"{direction}向 · 近{min(8,len(values))}/8笔 {sum(values[-8:]):+.2f} USDT · 量比≥{floor} · 风险 {risk_fraction*size*100:.3f}%")
        decision = "持"+open_position["side"]+"，等待止盈、止损或到期" if open_position else reclaim(len(candles)-1)[2] if equity>0 else "权益不足，停止模拟"
        adaptation = {"enabled":True,"observedTrades":sum(map(len,samples.values())),
                      "message":" ｜ ".join(summary),"decision":decision,"changes":changes[-20:],
                      "tightened":any(profile(d)[0] for d in samples)}
    research_signal_out = None
    if research:
        side=0 if open_position or equity<=0 else research_signal(
            strategy_mode,len(candles)-1,candles,close,high,low,vol,e20,e50,e200,adx,atr,rsi,mid,sd,fund_times,fund_rates)
        if side: research_signal_out={"ts":candles[-1]["ts"],"side":"多" if side>0 else "空"}
        direction="多" if side>0 else "空"
        message=f"固定规则 · {RESEARCH_STRATEGIES[strategy_mode]} · 止损 {research[0]} ATR／止盈 {research[1]} ATR／最多 {research[2]} 根"
        decision=(f"持{open_position['side']}仓，等待止盈、止损或到期" if open_position
                  else f"{direction}向信号成立，等待下一根 K 线开盘模拟入场" if side
                  else "权益不足，停止模拟" if equity<=0 else "观望：进阶策略的入场条件未同时满足")
        adaptation={"enabled":False,"observedTrades":len(trades),"message":message,"decision":decision,
                    "changes":[],"tightened":False}
    comparison = None
    if live and comparison_start:
        from paper_comparison import compare_fills
        fills = trades + ([open_position] if open_position else [])
        comparison = compare_fills(candles, fills, comparison_start, starting_cash,
                                   risk_fraction, fee_rate, slippage, funding)
    return {**({"entryGateEvidence":entry_gates.results} if entry_gates is not None else {}),"sharpe":annualized_daily_sharpe(daily_equity),"sharpeDays":max(0,len(daily_equity)-1),**({"dailyEquity":daily_equity} if include_daily_equity else {}),"dailyCounts":counts,**({"marginSkipped":margin_skipped,"positionSizingVersion":3} if include_daily_equity else {}),"comparison":comparison,"bars":len(candles),"start":starting_cash,"end":equity,"netPnl":total,"returnPct":(equity/starting_cash-1)*100,"trades":len(trades),"wins":wins,"winRate":(wins/len(trades)*100 if trades else 0),"turnover":sum(t["turnover"] for t in trades),"fees":sum(t["fees"] for t in trades),"funding":sum(t["funding"] for t in trades),"profitFactor":gross_profit/gross_loss if gross_loss else 0,"maxDrawdownPct":max_dd*100,"tradesLog":trades[-200:],"equityCurve":([starting_cash]+[curve[round(i*(len(curve)-1)/998)] for i in range(999)] if include_daily_equity and len(curve)>1000 else curve[-1000:]),"openPosition":open_position,"strategyMode":strategy_mode,"adaptation":adaptation,**({"signal":research_signal_out} if research else {})}

def historical_costs(query, risk):
    cash=float(query.get("cash",["10000"])[0])
    fee=float(query.get("fee",["0.05"])[0])/100
    slip=float(query.get("slippage",["0.02"])[0])/100
    margin=float(query.get("margin",["0"])[0])
    leverage=float(query.get("leverage",["1.5"])[0])
    minimum_margin=float(query.get("minimumMargin",["0"])[0])
    allocation=int(query.get("allocation",["100"])[0])
    if allocation not in (25,50,75,100) or not 0<=minimum_margin<=100000000:
        raise ValueError("仓位档位或最低开仓保证金无效")
    if not (100<=cash<=100000000 and .0001<=risk<=.02 and 0<=fee<=.005 and
            0<=slip<=.005 and 0<=margin<=100000000 and .1<=leverage<=125):
        raise ValueError("参数超出允许范围")
    return cash,fee,slip,margin,leverage,minimum_margin,allocation


def annualized_daily_sharpe(equities):
    """24-hour excess returns, zero risk-free rate and 365 days/year."""
    from math import isfinite, sqrt
    from statistics import fmean, stdev
    if len(equities)<3 or any(not isfinite(v) or v<=0 for v in equities):
        return None
    returns=[b/a-1 for a,b in zip(equities,equities[1:])]
    sd=stdev(returns)
    return fmean(returns)/sd*sqrt(365) if sd>1e-12 else None


def get_news():
    feeds=[("CoinDesk","https://www.coindesk.com/arc/outboundfeeds/rss/?outputType=xml"),("Cointelegraph","https://cointelegraph.com/rss"),("Decrypt","https://decrypt.co/feed")]
    out=[]; errors=[]
    for source,url in feeds:
        try:
            r=requests.get(url,headers={"User-Agent":"BTCQuantDesk/1.0 RSS reader"},timeout=12); r.raise_for_status()
            root=ET.fromstring(r.content)
            for item in root.findall(".//item")[:25]:
                title=(item.findtext("title") or "").strip(); link=(item.findtext("link") or "").strip(); pub=(item.findtext("pubDate") or "").strip()
                desc=item.findtext("description") or ""
                if title and link: out.append({"title":title,"url":link,"source":source,"published":pub,"summary":ET.fromstring("<r>"+desc+"</r>").itertext().__next__() if False else ""})
        except Exception as e: errors.append(source+": "+str(e))
    seen=set(); unique=[]
    for x in out:
        if x["url"] not in seen: seen.add(x["url"]); unique.append(x)
    def published_ts(item):
        try: return parsedate_to_datetime(item["published"]).timestamp()
        except Exception: return 0
    unique.sort(key=published_ts,reverse=True)
    return {"items":unique[:50],"updated":int(time.time()*1000),"sources":len(feeds)-len(errors),"errors":errors}

worker = None

def evaluate_paper(state,versions=(),entry_gate_versions=()):
    if not state.get("started"): return ({"active":False,"trades":[],"pnl":0,"equity":10000,"position":None,"strategyMode":state.get("strategyMode","adaptive"),"adaptation":{"enabled":True,"observedTrades":0,"windowTrades":0,"message":"纸面模拟启动后，按最近5笔已平仓模拟交易调整信号门槛"},"updated":int(time.time()*1000)})
    end = state.get("pausedAt") or int(time.time()*1000)
    bar=state.get("bar","15m")
    period=PERIODS[bar]
    days=int((time.time()*1000-state["started"]+203*period)/86400000)+2
    candles=[b for b in get_history(days,bar) if b["ts"]+period<=end]; start_i=next((i for i,b in enumerate(candles) if b["ts"]>=state["startTs"]),len(candles)); window=candles[max(0,start_i-200):]
    if start_i<200 or not candles or candles[start_i]["ts"]!=state["startTs"]:
        raise ValueError("模拟起点行情缺失，请重新同步")
    if len(window)<202: return ({"active":state["active"],"started":state["started"],"strategyMode":state["strategyMode"],"initial":state.get("initial",10000),"equity":state.get("initial",10000),"pnl":0,"trades":[],"position":None,"updated":int(time.time()*1000),"message":"等待出现新的已收盘 K线"})
    funding=get_funding(days)
    if state.get("strategyMode") in RESEARCH_STRATEGIES:
        lo=window[201]["ts"]; hi=window[-1]["ts"]+period
        if days>89: funding=long_backtest_funding(lo-2*DAY_MS,hi)
        else: verify_funding_interval(funding,lo,hi)
    gate_tape=candles
    hcut=min((r["hmm"]["model"]["cut"] for r in entry_gate_versions if r.get("hmm")),default=None)
    if hcut is not None and candles[0]["ts"]+25*period>hcut:
        extra=math.ceil(max(0,end-hcut+29*period)/86400000)+2
        try:
            history=get_history(max(days,extra),bar)
            prefix=[b for b in history if b["ts"]<candles[0]["ts"]]
            gate_tape=prefix+candles
        except Exception:
            # Historical model evidence can fail closed without preventing any legacy exit.
            gate_tape=candles
    if entry_gate_versions: gate_tape=[{**x,'closed':True} for x in gate_tape]
    sim=run_paper(window,funding,entry_gate_versions=entry_gate_versions,gate_candles=gate_tape,risk_fraction=state.get("riskFraction",.0035),strategy_mode=state.get("strategyMode","adaptive"),live=True,versions=versions,comparison_start=state.get("comparisonStart"),period=period,priority=state.get("priority","stop"),maximum=state.get("maximum",0))
    trades=[t for t in sim["tradesLog"] if t["entryTime"]>=state["startTs"]]
    pos=sim.get("openPosition")
    if pos and pos["entryTime"]<state["startTs"]: pos=None
    if pos:
        side=1 if pos["side"]=="多" else -1; mark=pos["mark"]*(1-side*.0002); gross=(mark-pos["entry"])*side*pos["qtyBTC"]; fees=.0005*(pos["entry"]*pos["qtyBTC"]+mark*pos["qtyBTC"]); pos["unrealized"]=gross-fees-pos.get("funding",0)
        trades=[t for t in trades if not (t["entryTime"]==pos["entryTime"] and t["reason"]=="回测结束平仓")]
    pnl=sim["netPnl"]+(pos["unrealized"] if pos else 0)
    turnover=sim["turnover"]+(pos["qtyBTC"]*pos["entry"] if pos else 0)
    return ({**({"entryGateEvidence":sim.get("entryGateEvidence",[])} if entry_gate_versions else {}),"dailyCounts":sim["dailyCounts"],"comparison":sim["comparison"],"active":state["active"],"started":state["started"],"startTs":state["startTs"],"initial":state.get("initial",10000),"equity":state.get("initial",10000)+pnl,"pnl":pnl,"turnover":turnover,"trades":trades[-100:],"position":pos,"strategyMode":state.get("strategyMode","adaptive"),"riskFraction":state.get("riskFraction",.0035),"adaptation":sim["adaptation"],"updated":int(time.time()*1000),"barTs":candles[-1]["ts"],"source":f"OKX已收盘{bar} K线；按策略规则回放，未发送订单"})

class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload, content_type="application/json; charset=utf-8"):
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        self.send_response(code); self.send_header("Content-Type", content_type)
        self.send_header("X-Quant-Cache", getattr(self, "_quant_cache_status", "BYPASS"))
        self.send_header("Cache-Control", "no-store"); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/live":
            self._send(200, LIVE_HTML.encode(), "text/html; charset=utf-8")
        elif u.path == "/":
            try:
                with open("btc_quant_layout_preview.html", "rb") as f: self._send(200, f.read(), "text/html; charset=utf-8")
            except OSError: self._send(500, {"error":"Missing workbench HTML"})
        elif u.path == "/preview":
            try:
                with open("btc_quant_layout_preview.html", "rb") as f: self._send(200, f.read(), "text/html; charset=utf-8")
            except OSError: self._send(500, {"error":"Missing layout preview"})
        elif u.path == "/api/position-sizing":
            self._send(200,{"positionSizingVersion":3})
        elif u.path == "/api/replay-candles":
            q=parse_qs(u.query); bar=q.get("bar",["15m"])[0]; cursor=q.get("after",[None])[0]
            if bar not in {*PERIODS,"6Hutc","12Hutc","1Dutc"} or (cursor is not None and not re.fullmatch(r"[0-9]{13}",cursor)):
                return self._send(400,{"error":"回放周期或分页时间无效"})
            params={"instId":"BTC-USDT-SWAP","bar":bar,"limit":"300"}
            endpoint="market/candles"
            if cursor is not None:
                endpoint="market/history-candles"; params["after"]=cursor
            try:
                with requests.Session() as session:
                    data=history_page(session,endpoint,params,f"{bar} 回放行情",1,attempts=2,timeout=(4,6))
                candles=[{"ts":int(a[0]),"o":float(a[1]),"h":float(a[2]),"l":float(a[3]),"c":float(a[4]),"v":float(a[5]),"closed":True}
                         for a in data if str(a[8])=="1" and (cursor is None or int(a[0])<int(cursor))]
                self._send(200,{"candles":sorted(candles,key=lambda a:a["ts"])})
            except Exception as exc: self._send(502,{"error":str(exc)})
        elif u.path == "/api/candles":
            q = parse_qs(u.query); bar = q.get("bar", ["15m"])[0]
            if bar not in {"5m","15m","30m","1H","4H"}: return self._send(400,{"error":"Invalid interval"})
            try:
                r=requests.get(BASE+"/api/v5/market/candles",params={"instId":"BTC-USDT-SWAP","bar":bar,"limit":"300"},timeout=20)
                r.raise_for_status(); j=r.json()
                if j.get("code")!="0": return self._send(502,{"error":j.get("msg","OKX error")})
                # Include OKX's in-progress candle (confirm=0) so the chart follows live price.
                rows=[{"ts":int(a[0]),"o":float(a[1]),"h":float(a[2]),"l":float(a[3]),"c":float(a[4]),"v":float(a[5]),"closed":a[8]=="1"} for a in j["data"]]
                self._send(200,{"candles":list(reversed(rows))})
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/market":
            try:
                with ThreadPoolExecutor(max_workers=3) as pool:
                    ticker_f=pool.submit(requests.get,BASE+"/api/v5/market/ticker",params={"instId":"BTC-USDT-SWAP"},timeout=7)
                    funding_f=pool.submit(requests.get,BASE+"/api/v5/public/funding-rate",params={"instId":"BTC-USDT-SWAP"},timeout=7)
                    oi_f=pool.submit(requests.get,BASE+"/api/v5/public/open-interest",params={"instType":"SWAP","instId":"BTC-USDT-SWAP"},timeout=7)
                    ticker=ticker_f.result().json(); funding=funding_f.result().json(); oi=oi_f.result().json()
                self._send(200,{"ticker":(ticker.get("data") or [{}])[0],"funding":(funding.get("data") or [{}])[0],"oi":(oi.get("data") or [{}])[0],"updated":int(time.time()*1000)})
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/concepts":
            try:
                r=requests.get(BASE+"/api/v5/market/tickers",params={"instType":"SWAP"},timeout=15); r.raise_for_status(); j=r.json()
                if j.get("code")!="0": raise RuntimeError(j.get("msg","OKX error"))
                wanted={"BTC":"Layer 1","ETH":"Layer 1","SOL":"Layer 1","ADA":"Layer 1","AVAX":"Layer 1","DOT":"Layer 1","LINK":"DeFi / Oracle","UNI":"DeFi / Oracle","AAVE":"DeFi / Oracle","LDO":"DeFi / Oracle","OP":"Layer 2","ARB":"Layer 2","STRK":"Layer 2","DOGE":"Meme","SHIB":"Meme","PEPE":"Meme","WIF":"Meme","TAO":"AI / DePIN","RENDER":"AI / DePIN","FIL":"AI / DePIN","NEAR":"AI / DePIN"}
                rows=[]
                for x in j.get("data",[]):
                    inst=x.get("instId",""); base=inst.split("-")[0]
                    if base in wanted and inst.endswith("-USDT-SWAP"):
                        op=float(x.get("open24h") or 0); last=float(x.get("last") or 0)
                        rows.append({"symbol":base,"group":wanted[base],"price":last,"change24h":(last/op-1)*100 if op else 0,"vol24h":float(x.get("volCcy24h") or 0),"funding":None})
                groups={}
                for x in rows: groups.setdefault(x["group"],[]).append(x)
                cards=[{"name":k,"change24h":sum(a["change24h"] for a in v)/len(v),"members":len(v),"assets":sorted(v,key=lambda a:a["change24h"],reverse=True)} for k,v in groups.items()]
                self._send(200,{"groups":sorted(cards,key=lambda x:x["change24h"],reverse=True),"assets":rows,"updated":int(time.time()*1000)})
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/news":
            self._send(200,get_news())
        elif u.path == "/api/live-paper/entry-gates":
            if not worker: return self._send(503,{"error":"纸面后端尚未启动"})
            return self._send(200,worker.entry_gates())
        elif u.path == "/api/live-paper":
            try:
                result = worker.output() if worker else evaluate_paper(dict(LIVE_PAPER))
                self._send(200,result)
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/research-replay":
            try:
                q=parse_qs(u.query)
                mode=q.get("strategy",[""])[0]; bar=q.get("bar",["15m"])[0]
                risk=float(q.get("risk",["0.35"])[0])/100
                cash,fee,slip,margin,leverage,minimum_margin,allocation=historical_costs(q,risk)
                priority=q.get("priority",["stop"])[0]
                if mode not in RESEARCH_STRATEGIES:
                    raise ValueError("未知进阶策略")
                period=settings(bar,priority)
                size=min(900,60*DAY_MS//period)
                now=int(time.time()*1000)
                history=get_history(size*period/DAY_MS+1,bar)
                candles=[b for b in history if b["ts"]+period<=now][-size:]
                if len(candles)<203 or any(b["ts"]-a["ts"]!=period for a,b in zip(candles,candles[1:])):
                    raise RuntimeError("历史回放 K 线不足或有缺口")
                funding=get_funding(max(3,int((now-candles[0]["ts"])/DAY_MS)+2))
                verify_funding_interval(funding,candles[201]["ts"],candles[-1]["ts"]+period)
                result=run_paper(candles,funding,cash,risk,fee,slip,mode,live=True,period=period,
                                 priority=priority,include_daily_equity=True,margin=margin,leverage=leverage,minimum_margin=minimum_margin,allocation=allocation)
                result.update({"bars":len(candles)-201,"firstTs":candles[201]["ts"],"lastTs":candles[-1]["ts"]+period,
                               "feeRate":fee,"slippage":slip,"fundingRecords":len(funding),"bar":bar,"priority":priority,
                               "source":"OKX history-candles / funding-rate-history"})
                self._send(200,{"bars":candles,"trades":result["tradesLog"],"position":result["openPosition"],
                                "signal":result["signal"],"net":result["netPnl"],"note":result["adaptation"]["decision"],"summary":result})
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/backtest":
            try:
                q=parse_qs(u.query); days=int(q.get("days",["30"])[0]); risk=float(q.get("risk",["0.35"])[0])/100; mode=q.get("strategy",["adaptive"])[0]
                if days not in {30,60,90,*LONG_BACKTEST_YEARS}: raise ValueError("请选择 30／60／90 天或 1／3／6／10 年")
                if mode not in STRATEGIES and mode not in RESEARCH_STRATEGIES: raise ValueError("未知策略模式")
                cash,fee,slip,margin,leverage,minimum_margin,allocation=historical_costs(q,risk)
                bar=q.get("bar",["15m"])[0]
                priority=q.get("priority",["stop"])[0]
                period=settings(bar,priority)
                years=LONG_BACKTEST_YEARS.get(days)
                source="OKX history-candles / funding-rate-history"
                if years:
                    if not _LONG_BACKTEST_SLOT.acquire(blocking=False):
                        raise RuntimeError("已有长区间回测在运行，请稍后再试")
                    try:
                        candles,funding=long_backtest_inputs(years,bar,period)
                        result=run_paper(candles,funding,cash,risk,fee,slip,mode,period=period,priority=priority,include_daily_equity=True,margin=margin,leverage=leverage,minimum_margin=minimum_margin,allocation=allocation)
                        source+=" / monthly funding archive"
                    finally:
                        _LONG_BACKTEST_SLOT.release()
                else:
                    history=get_history(days+201*period/DAY_MS+1,bar)
                    required=days*DAY_MS//period+201
                    candles=history[-required:]
                    if len(candles)<required or any(b["ts"]-a["ts"]!=period for a,b in zip(candles,candles[1:])):
                        raise RuntimeError(f"{bar} K线不足或缺失，需要 {required} 根，取得 {len(candles)} 根，未计算收益")
                    funding=get_funding(days)
                    if not funding:
                        raise RuntimeError("资金费历史为空，未计算收益")
                    result=run_paper(candles,funding,cash,risk,fee,slip,mode,period=period,priority=priority,include_daily_equity=True,margin=margin,leverage=leverage,minimum_margin=minimum_margin,allocation=allocation)
                result.update({"bars":len(candles)-201,"firstTs":candles[201]["ts"],"lastTs":candles[-1]["ts"],"feeRate":fee,"slippage":slip,"fundingRecords":len(funding),"source":source,"bar":bar,"priority":priority,"historyYears":years})
                self._send(200,result)
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/strategy-lab":
            try:
                days=int(parse_qs(u.query).get("days",["30"])[0])
                if days not in {30,60,90}: raise ValueError("策略评估支持 30、60 或 90 天")
                period=PERIODS["15m"]; required=days*DAY_MS//period+201
                candles=get_history(days+201*period/DAY_MS+1)[-required:]; funding=get_funding(days); rows=[]
                if len(candles)!=required or not funding or any(b["ts"]-a["ts"]!=period for a,b in zip(candles,candles[1:])):
                    raise RuntimeError("策略对比所需的历史 K 线或资金费不完整")
                for mode,name in {**STRATEGIES,**RESEARCH_STRATEGIES}.items():
                    result=run_paper(candles,funding,strategy_mode=mode)
                    rows.append({"mode":mode,"name":name,"trades":result["trades"],"netPnl":result["netPnl"],"returnPct":result["returnPct"],"winRate":result["winRate"],"profitFactor":result["profitFactor"],"maxDrawdownPct":result["maxDrawdownPct"],"fees":result["fees"]})
                self._send(200,{"days":days,"bars":len(candles)-201,"updated":int(time.time()*1000),"source":"OKX已收盘15m历史K线；含手续费、滑点和资金费","strategies":rows})
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/paper":
            try:
                days=int(parse_qs(u.query).get("days",["30"])[0])
                if days not in {30,60,90}: return self._send(400,{"error":"days must be 30, 60, or 90"})
                candles=get_history(days); funding=get_funding(days); result=run_paper(candles,funding)
                result["firstTs"]=candles[0]["ts"]; result["lastTs"]=candles[-1]["ts"]
                self._send(200,result)
            except Exception as e: self._send(502,{"error":str(e)})
        elif u.path == "/api/micro":
            try:
                ticker=requests.get(BASE+"/api/v5/market/ticker",params={"instId":"BTC-USDT-SWAP"},timeout=10).json()
                book=requests.get(BASE+"/api/v5/market/books",params={"instId":"BTC-USDT-SWAP","sz":"10"},timeout=10).json()
                tape=requests.get(BASE+"/api/v5/market/trades",params={"instId":"BTC-USDT-SWAP","limit":"15"},timeout=10).json()
                self._send(200,{"ticker":ticker.get("data",[]),"book":book.get("data",[]),"trades":tape.get("data",[])})
            except Exception as e: self._send(502,{"error":str(e)})
        else: self._send(404,{"error":"Not found"})

    def do_POST(self):
        path=urlparse(self.path).path
        if path=="/api/live-paper/entry-gates":
            if not worker: return self._send(503,{"error":"纸面后端尚未启动"})
            host=self.headers.get("Host","")
            if host not in ("127.0.0.1:8766","localhost:8766") or self.headers.get("Origin")!="http://"+host:
                return self._send(403,{"error":"仅接受同源本机工作台修改纸面配置"})
            try:
                if self.headers.get("Content-Type","").split(";")[0].strip()!="application/json":
                    return self._send(415,{"error":"只允许 JSON"})
                size=int(self.headers.get("Content-Length",0))
                if not 1<=size<=16000: return self._send(413,{"error":"配置大小无效"})
                return self._send(200,worker.update_entry_gates(json.loads(self.rfile.read(size))))
            except (ValueError, TypeError, OverflowError) as exc:
                return self._send(400,{"error":str(exc)})
            except RuntimeError as exc:
                return self._send(409,{"error":str(exc)})
            except OSError:
                return self._send(503,{"error":"保存失败；当前生效版本未改变"})
        if path=="/api/live-paper/goal" and worker:
            try:
                goal=int(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["goal"])
                settings("15m","stop",LIVE_PAPER.get("maximum",0),goal)
                LIVE_PAPER["goal"]=goal
                worker.save()
                return self._send(200,{"ok":True})
            except Exception as exc:
                return self._send(400,{"error":str(exc)})
        if path in ("/api/live-paper/start","/api/live-paper/stop","/api/live-paper/reset"):
            try:
                if path.endswith("/start"):
                    n=int(self.headers.get("Content-Length","0")); body=json.loads(self.rfile.read(n)) if n else {}; mode=body.get("strategyMode","adaptive"); risk_fraction=float(body.get("riskFraction",.0035))
                    if mode not in STRATEGIES and mode not in RESEARCH_STRATEGIES: return self._send(400,{"error":"Invalid strategy mode"})
                    if not .0005<=risk_fraction<=.01: return self._send(400,{"error":"Risk per trade must be between 0.05% and 1.00%"})
                    if LIVE_PAPER["active"]: return self._send(409,{"error":"模拟正在运行，请先暂停"})
                    bar=body.get("bar","15m")
                    priority=body.get("priority","stop")
                    goal=int(body.get("goal",0))
                    maximum=int(body.get("maximum",0))
                    period=settings(bar,priority,maximum,goal)
                    candles=get_history(2+int(245*period/86400000),bar)
                    if len(candles)<240: raise ValueError("历史K线不足，暂不能启动")
                    if int(time.time()*1000)-candles[-1]["ts"]>=2*period: raise ValueError("OKX 收盘行情滞后，请稍后启动")
                    LIVE_PAPER.update({"bar":bar,"period":period,"priority":priority,"maximum":maximum,"goal":goal,"pausedAt":None,"active":True,"started":int(time.time()*1000),"startTs":candles[-1]["ts"],"initial":10000.,"strategyMode":mode,"riskFraction":risk_fraction})
                elif path.endswith("/stop"):
                    if LIVE_PAPER["active"]: LIVE_PAPER.update(active=False,pausedAt=int(time.time()*1000))
                else: LIVE_PAPER.update({"active":False,"started":None,"startTs":None,"strategyMode":"adaptive"})
                if worker: worker.changed()
                return self._send(200,{"ok":True,"active":LIVE_PAPER["active"],"started":LIVE_PAPER.get("started"),"strategyMode":LIVE_PAPER.get("strategyMode","adaptive")})
            except Exception as e: return self._send(502,{"error":str(e)})
        return self._send(404,{"error":"Not found"})

    def log_message(self, fmt, *args): pass


# Collapse identical refreshes from multiple dashboard tabs into one upstream
# request. The cache lives only in this local server process.
_RESPONSE_CACHE = {}
_RESPONSE_LOCK = threading.Lock()
_PATH_LOCKS = {}
_CACHE_REFRESHING = set()
_CACHE_TTLS = {
    "/api/candles": 5,
    "/api/replay-candles": 8,
    "/api/market": 2,
    "/api/concepts": 30,
    "/api/news": 180,

    "/api/backtest": 300,
    "/api/strategy-lab": 300,
    "/api/research-replay": 20,
    "/api/paper": 300,
    "/api/micro": 5,
}
_ORIGINAL_GET = Handler.do_GET
_ORIGINAL_POST = Handler.do_POST


def _refresh_response_cache(key):
    class Capture:
        path = key
        payload = None
        def _send(self, code, payload, content_type="application/json; charset=utf-8"):
            if code == 200 and isinstance(payload, (dict, list)):
                self.payload = payload
    capture = Capture()
    try:
        _ORIGINAL_GET(capture)
        if capture.payload is not None:
            with _RESPONSE_LOCK:
                _RESPONSE_CACHE[key] = (time.monotonic(), capture.payload)
    finally:
        with _RESPONSE_LOCK:
            _CACHE_REFRESHING.discard(key)


def _cached_get(self):
    parsed = urlparse(self.path)
    ttl = _CACHE_TTLS.get(parsed.path)
    if ttl is None:
        return _ORIGINAL_GET(self)
    key = self.path
    with _RESPONSE_LOCK:
        path_lock = _PATH_LOCKS.setdefault(key, threading.Lock())
    with path_lock:
        now = time.monotonic()
        with _RESPONSE_LOCK:
            item = _RESPONSE_CACHE.get(key)
            if item and now - item[0] < ttl:
                self._quant_cache_status = "HIT"
                return self._send(200, item[1])
            if item:
                if key not in _CACHE_REFRESHING:
                    _CACHE_REFRESHING.add(key)
                    threading.Thread(target=_refresh_response_cache,args=(key,),daemon=True).start()
                self._quant_cache_status = "STALE"
                return self._send(200, item[1])
        self._quant_cache_status = "MISS"
        original_send = self._send
        captured = {}

        def capture_send(code, payload, content_type="application/json; charset=utf-8"):
            if code == 200 and isinstance(payload, (dict, list)):
                captured["payload"] = payload
            return original_send(code, payload, content_type)

        self._send = capture_send
        try:
            result = _ORIGINAL_GET(self)
        finally:
            self._send = original_send
            if "payload" in captured:
                with _RESPONSE_LOCK:
                    _RESPONSE_CACHE[key] = (time.monotonic(), captured["payload"])
                    while len(_RESPONSE_CACHE) > 48:
                        oldest = min(_RESPONSE_CACHE, key=lambda k: _RESPONSE_CACHE[k][0])
                        _RESPONSE_CACHE.pop(oldest, None)
        return result


def _invalidate_paper_cache(self):
    if urlparse(self.path).path in {
        "/api/live-paper/start", "/api/live-paper/stop", "/api/live-paper/reset"
    }:
        with _RESPONSE_LOCK:
            _RESPONSE_CACHE.pop("/api/live-paper", None)
    if worker:
        with worker.lock:
            return _ORIGINAL_POST(self)
    return _ORIGINAL_POST(self)


Handler.do_GET = _cached_get
Handler.do_POST = _invalidate_paper_cache

if __name__ == "__main__":
    url=f"http://{HOST}:{PORT}/"
    print("Starting BTC Quant local data service...", flush=True)
    try:
        server=ThreadingHTTPServer((HOST,PORT),Handler)
    except OSError as exc:
        print(f"Could not bind local port {PORT}: {exc}", flush=True)
        print(f"If another dashboard is already running, open {url} in Chrome.", flush=True)
        try: webbrowser.open(url)
        except Exception: pass
        input("Press Enter to close this window...")
        raise SystemExit(1)
    print(f"Dashboard URL: {url}", flush=True)
    print("Keep this window open. Closing it stops the local service. Press Ctrl+C to stop.", flush=True)
    if "--open-browser" in sys.argv: threading.Timer(1.0,lambda:webbrowser.open(url)).start()
    from paper_worker import Paper
    worker = Paper(LIVE_PAPER,get_history,get_funding,run_paper,evaluate_paper,BASE)
    worker.start()
    server.serve_forever()

