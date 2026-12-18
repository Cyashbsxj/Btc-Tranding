"""Independent isolated-margin ledgers driven by the original paper fills."""
from bisect import bisect_left

LEVELS = (20, 30, 50)
CAP = 100.
MAINTENANCE = .005  # Scenario assumption, not an exchange liquidation quote.


def compare_fills(candles, fills, start, cash, risk, fee, slip, funding):
    times = [b["ts"] for b in candles]
    accounts = [dict(leverage=n, equity=cash, realized=0., floating=0., fees=0.,
                     funding=0., trades=0, wins=0, liquidations=0, margin=0.,
                     notional=0., drawdown=0., peak=cash, position=None, log=[])
                for n in LEVELS]
    for fill in fills:
        if fill["entryTime"] < start:
            continue
        entry, stop = fill["entry"], fill["stop"]
        side = 1 if fill["side"] == "多" else -1
        # Keep the same collateral across all three accounts, including defensive sizing.
        stop_exit = stop*(1-side*slip)
        loss = (abs(entry-stop_exit)+fee*(entry+stop_exit))/entry
        smallest = min(a["equity"] for a in accounts)
        budget = smallest*risk*(.5 if "防守" in fill["style"] else 1.)
        margin = min(CAP, smallest/(1+max(LEVELS)*fee), budget/(max(LEVELS)*loss))
        if margin<=0:
            break
        first = bisect_left(times,fill["entryTime"])
        last = bisect_left(times,fill.get("exitTime",times[-1]))
        for a in accounts:
            n = a["leverage"]
            qty = margin*n/entry
            # Approximate isolated liquidation based on 15m traded extrema.
            threshold = entry*(1-side/n)/(1-side*(MAINTENANCE+fee))
            event = dict(entryTime=fill["entryTime"], side=fill["side"], entry=entry,
                         qty=qty, margin=margin, stop=stop, target=fill["target"],
                         liquidation=threshold)
            mark = fill.get("exit",fill.get("mark"))
            reason = fill.get("reason")
            end = times[last]
            cost = fill["funding"]*qty/fill["qtyBTC"]
            for i in range(first,last+1):
                bar = candles[i]
                adverse = bar["l"] if side>0 else bar["h"]
                if side*(adverse-threshold)>0:
                    continue
                # A nearer protective stop executes first unless the bar gaps through both.
                if (i==last and reason=="止损" and side*(stop-threshold)>0
                        and side*(bar["o"]-threshold)>0):
                    break
                end = bar["ts"]
                cost = sum(side*margin*n*f["rate"] for f in funding
                           if fill["entryTime"]<f["ts"]<=end)
                mark = threshold*(1-side*slip)
                reason = "估算强平"
                a["liquidations"] += 1
                break
            fees = fee*qty*(entry+(mark if reason else 0))
            net = side*qty*(mark-entry)-fees-cost
            a["fees"] += fees
            a["funding"] += cost
            a["equity"] += net
            a["peak"] = max(a["peak"],a["equity"])
            a["drawdown"] = max(a["drawdown"],100*(1-a["equity"]/a["peak"]))
            if reason:
                a["realized"] += net
                a["trades"] += 1
                a["wins"] += int(net>0)
                event.update(exitTime=end, exit=mark, reason=reason, fees=fees, pnl=net)
                a["log"] = (a["log"]+[event])[-20:]
            else:
                a.update(position=event, margin=margin, notional=qty*mark, floating=net)
    return dict(start=start, initial=cash, cap=CAP, maintenance=MAINTENANCE, accounts=accounts)
