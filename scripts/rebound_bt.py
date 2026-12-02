"""급반등 주도주 신호 10년 점검: 다음 날 바로 사기(추격) vs 5일 안에 10일선까지 눌릴 때 사기
신호: 3일 +5%(한국 +6%) 이상 또는 하루 +3.5%, 3일 거래량 1.2배, 6개월 플러스 또는 200일선 위, 최근 10일 저점이 60일 고점 대비 -8% 이하
청산: 손절(최근 10일 저점 - 0.2ATR, 12% 넘게 멀면 패스) 장중 이탈 또는 EMA20 종가 이탈, 최대 60일
"""
import sys, json
sys.path.insert(0, "scripts")
import backtest as B, edge_search as E
from st_validate import NEW
COST = {"us": 0.001, "kr": 0.0025}

def sig(I, n, mkt):
    c, h, l, v, v20, e20, s200 = I["c"], I["h"], I["l"], I["v"], I["v20"], I["e20"], I["s200"]
    if n < 260 or not B.ok(v20[n], s200[n], I["atr"][n]): return False
    r1, r3 = c[n] / c[n - 1] - 1, c[n] / c[n - 3] - 1
    vr3 = sum(v[n - 2:n + 1]) / 3 / v20[n] if v20[n] else 0
    th = 0.05 if mkt == "us" else 0.06
    if not ((r3 >= th or r1 >= 0.035) and vr3 >= 1.2): return False
    if not (c[n] / c[n - 126] - 1 > 0 or c[n] > s200[n]): return False
    return min(l[n - 10:n + 1]) / max(h[n - 60:n + 1]) - 1 <= -0.08

def trade(I, n, mkt, mode):
    o, h, l, c, e10, e20, atr = I["o"], I["h"], I["l"], I["c"], I["e10"], I["e20"], I["atr"]
    N = len(c); stop = min(l[n - 10:n + 1]) - 0.2 * atr[n]
    if mode == "chase":
        j = n + 1; entry = o[j] if j < N else None
    else:
        j, entry = None, None
        for k in range(n + 1, min(n + 6, N)):
            if B.ok(e10[k - 1]) and l[k] <= e10[k - 1]:
                j, entry = k, min(o[k], e10[k - 1]); break
    if entry is None or entry <= stop or (entry - stop) / entry > 0.12: return None
    risk = entry - stop
    for k in range(j, min(j + 60, N)):
        if l[k] <= stop: px = min(o[k], stop) if k > j else stop; break
        if B.ok(e20[k]) and c[k] < e20[k] and k > j: px = c[k]; break
    else:
        px = c[min(j + 59, N - 1)]
    return {"r": round((px - entry) / risk - COST[mkt] * entry / risk, 3), "end": k, "days": k - j + 1, "ret": round((px / entry - 1) * 100, 2)}

regs = {"us": E.regime_map("QQQ"), "kr": E.regime_map("^KS11")}
groups = {"기존 종목": [(t, m) for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"]], "처음 보는 미국 30종목": [(t, "us") for t in NEW]}
out = {}
for gname, L in groups.items():
    seen, res = set(), {"chase": [], "dip": []}
    for t, m in L:
        if t in seen: continue
        seen.add(t); b = B.load(t, E.YRS)
        if not b or len(b) < 400: continue
        I = B.indicators(b); reg = E.align([x[0] for x in b], regs[m]); nxt = 0
        for n in range(260, len(b) - 2):
            if n < nxt or not sig(I, n, m): continue
            for mode in ("chase", "dip"):
                tr = trade(I, n, m, mode)
                if tr: res[mode].append({"r": tr["r"], "days": tr["days"], "ret": tr["ret"], "reg": reg[n], "in": b[n][0]})
            nxt = n + 10
    out[gname] = {mode: {"all": E.summ(T), **{rg: E.summ([x for x in T if x["reg"] == rg]) for rg in ("bull", "corr", "bear")}} for mode, T in res.items()}
    for mode in ("chase", "dip"):
        o_ = out[gname][mode]; print(gname, mode, "all", {k: o_["all"].get(k) for k in ("n", "win", "exp")}, "| bull", {k: o_["bull"].get(k) for k in ("n", "win", "exp")}, "| corr", {k: o_["corr"].get(k) for k in ("n", "win", "exp")}, "| bear", {k: o_["bear"].get(k) for k in ("n", "win", "exp")})
json.dump(out, open("rebound_bt.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
