"""Snapshot of public OKX market data. No accounts, orders, keys, or private endpoints."""
import argparse
import concurrent.futures as futures
import json
import math
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import Request, build_opener, ProxyHandler

INSTRUMENT = 'BTC-USDT-SWAP'
FRAMES = {'5m': 300000, '15m': 900000, '30m': 1800000, '1H': 3600000, '2H': 7200000,
          '4H': 14400000, '6Hutc': 21600000, '12Hutc': 43200000, '1Dutc': 86400000}
ORIGIN = 'https://www.okx.com/api/v5/'
opener = build_opener(ProxyHandler({}))


def get(path, params=None, attempts=2):
    url = path if params is None else ORIGIN + path + '?' + urlencode(params)
    for i in range(attempts):
        try:
            req = Request(url, headers={'User-Agent': 'BTC-Quant-Desk-public-market/1', 'Accept': 'application/json'})
            with opener.open(req, timeout=10) as r:
                data = json.load(r)
            if params is None:
                return data
            if data.get('code') == '0' and isinstance(data.get('data'), list):
                return data['data']
            raise ValueError('OKX did not return public market data')
        except (ValueError, OSError):
            if i + 1 == attempts:
                raise
            time.sleep(1 + i)


def frame(bar, fixture):
    if fixture:
        data = get('http://127.0.0.1:8766/api/replay-candles?' + urlencode({'bar': bar}))
    else:
        raw = get('market/candles', {'instId': INSTRUMENT, 'bar': bar, 'limit': 300})
        data = {'candles': [dict(zip(('ts', 'o', 'h', 'l', 'c', 'v', 'closed'),
                                    [int(x[0]), *map(float, x[1:6]), str(x[8]) == '1'])) for x in raw]}
    step = FRAMES[bar]
    now = int(time.time() * 1000)
    rows = {x['ts']: {k: x[k] for k in ('ts', 'o', 'h', 'l', 'c', 'v', 'closed')}
            for x in data['candles'] if x.get('closed') is True and isinstance(x.get('ts'), int)
            and x['ts'] > 0 and x['ts'] % step == 0 and x['ts'] + step <= now + 30000
            and all(math.isfinite(x[k]) for k in ('o','h','l','c','v'))
            and 0 < x['l'] <= min(x['o'],x['c']) <= max(x['o'],x['c']) <= x['h'] and x['v'] >= 0}
    bars = [rows[k] for k in sorted(rows)][-300:]
    if len(bars) < 100 or now - bars[-1]['ts'] - step > 2 * step + 120000:
        raise ValueError('Not enough current closed bars')
    return bars


def quote(fixture):
    if fixture:
        raw = get('http://127.0.0.1:8766/api/market')
    else:
        raw = {}
        for k,p,q in (('ticker','market/ticker',{'instId':INSTRUMENT}),
                      ('funding','public/funding-rate',{'instId':INSTRUMENT}),
                      ('oi','public/open-interest',{'instId':INSTRUMENT,'instType':'SWAP'})):
            try:
                raw[k] = get(p,q)[0]
            except (ValueError,OSError,IndexError):
                if k=='ticker':
                    raise
    src = raw.get('ticker', {})
    if not float(src.get('last',0)) > 0:
        raise ValueError('No validated price')
    fields={'ticker':('last','open24h','askPx','bidPx','ts'), 'funding':('fundingRate','fundingTime'), 'oi':('oi','ts')}
    out={k:{f:str(raw.get(k,{}).get(f,'')) for f in keys} for k,keys in fields.items()}
    out['updated']=int(src.get('ts') or raw.get('updated') or time.time()*1000)
    if abs(int(time.time()*1000)-out['updated'])>300000:
        raise ValueError('Ticker snapshot is stale')
    return out


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--local-public-feed',action='store_true')
    args=parser.parse_args()
    old=json.loads(args.output.read_text(encoding='utf8')) if args.output.is_file() else {}
    if old.get('schema')!=1 or old.get('instId')!=INSTRUMENT:
        old={}
    out={'schema':1,'instId':INSTRUMENT,'generated':int(time.time()*1000),
         'frames':dict(old.get('frames',{})),'market':old.get('market')}
    success=0
    with futures.ThreadPoolExecutor(max_workers=5) as pool:
        jobs={pool.submit(frame,k,args.local_public_feed):k for k in FRAMES}
        jobs[pool.submit(quote,args.local_public_feed)]='quote'
        for job in futures.as_completed(jobs):
            k=jobs[job]
            try:
                value=job.result()
            except (ValueError,OSError,KeyError,TypeError,IndexError) as exc:
                print(f'{k}: previous snapshot retained ({type(exc).__name__})')
                continue
            if k=='quote':
                out['market']=value
            else:
                out['frames'][k]=value
            print(f'{k}: validated')
            success+=1
    if not success:
        raise SystemExit('No validated public data; existing snapshot unchanged')
    args.output.parent.mkdir(parents=True,exist_ok=True)
    tmp=args.output.with_suffix('.tmp')
    tmp.write_text(json.dumps(out,separators=(',',':'),allow_nan=False)+'\n',encoding='utf8')
    tmp.replace(args.output)


if __name__=='__main__':
    main()

