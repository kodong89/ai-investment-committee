"""하락장·조정장 단타 구간 찾기 + 국면별 전환 전략 검증 (10년, 일봉)

1) 시장 국면 (종목이 속한 시장 지수 기준: 미국 QQQ, 한국 코스피)
   상승장: 지수 > 200일선
   조정장: 지수 < 200일선 이지만 200일선이 20일 전보다 높고 50일선 > 200일선
   하락장: 그 외 (200일선이 꺾였거나 50일선 < 200일선)
2) 진입 방법 9가지 × 청산 방법 4가지를 국면별로 집계
   과최적화 방지: 하락장 성과를 2022년(찾는 구간)과 그 외 하락장(검증 구간)으로 나눠 둘 다 플러스인지 확인
3) 국면별 전환 전략(상승장=추세 스윙, 조정장=RSI(2) 단타, 하락장=쉬기 또는 찾은 단타)을 계좌로 시뮬레이션
비용: 미국 왕복 0.1%, 한국 왕복 0.25% (거래세 포함)
결과: edge.json
"""
import sys, json, datetime as dt
sys.path.insert(0, "scripts")
import backtest as B

YRS = 10
COST = {"us": 0.001, "kr": 0.0025}
UNIV = {}
for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"]:
    UNIV.setdefault(t, (nm, m))


# ── 시장 국면·VIX ─────────────────────────────────────
def regime_map(t):
    bb = B.load(t, YRS)
    c = [x[4] for x in bb]; s50, s200 = B.sma(c, 50), B.sma(c, 200)
    out = {}
    for k, x in enumerate(bb):
        if s200[k] is None or k < 20 or s200[k - 20] is None:
            continue
        if c[k] > s200[k]:
            r = "bull"
        elif s200[k] > s200[k - 20] and s50[k] > s200[k]:
            r = "corr"
        else:
            r = "bear"
        out[x[0]] = r
    return out


def align(dates, mp):
    last, out = None, []
    for d in dates:
        last = mp.get(d, last); out.append(last)
    return out


# ── 진입 방법 (신호는 종가 기준, 다음 날 시가 진입) ────────────
def ibs(I, i):
    rg = I["h"][i] - I["l"][i]
    return (I["c"][i] - I["l"][i]) / rg if rg > 0 else 0.5


SETUPS = {
    "rsi2_trend": ("RSI(2) 10 미만 + 종목 200일선 위", lambda I, i: B.ok(I["rsi2"][i], I["s200"][i]) and I["rsi2"][i] < 10 and I["c"][i] > I["s200"][i]),
    "rsi2_deep": ("RSI(2) 5 미만 (추세 무관)", lambda I, i: B.ok(I["rsi2"][i]) and I["rsi2"][i] < 5),
    "capitulation": ("투매: 5일 −12% 이상 + 거래량 2배 + 아래꼬리(종가가 하루 범위 위쪽 절반)",
                     lambda I, i: i >= 5 and B.ok(I["v20"][i]) and I["c"][i] / I["c"][i - 5] - 1 <= -0.12 and I["v"][i] >= 2 * I["v20"][i] and ibs(I, i) >= 0.5),
    "stretch": ("과이격: 종가가 EMA20보다 2.5 ATR 이상 아래", lambda I, i: B.ok(I["e20"][i], I["atr"][i]) and I["c"][i] <= I["e20"][i] - 2.5 * I["atr"][i]),
    "key_reversal": ("갭하락 반전: 전일 저가 아래로 시작해 전일 종가 위로 마감",
                     lambda I, i: I["o"][i] < I["l"][i - 1] and I["c"][i] > I["c"][i - 1]),
    "vix_crush": ("공포 진정: 최근 3일 VIX 최고 28 이상에서 오늘 15% 이상 하락 + 종목 RSI(2) 50 미만",
                  lambda I, i: I["vixmax3"][i] is not None and I["vixmax3"][i] >= 28 and I["vix"][i] <= 0.85 * I["vixmax3"][i] and B.ok(I["rsi2"][i]) and I["rsi2"][i] < 50),
    "leader_dip": ("주도주 눌림: 지수는 200일선 아래인데 종목은 50일선 위 + RSI(2) 15 미만",
                   lambda I, i: I["reg"][i] in ("corr", "bear") and B.ok(I["s50"][i], I["rsi2"][i]) and I["c"][i] > I["s50"][i] and I["rsi2"][i] < 15),
    "three_down_bb": ("3일 연속 하락 + 볼린저 하단(2σ) 아래 마감",
                      lambda I, i: i >= 3 and all(I["c"][i - d] < I["c"][i - d - 1] for d in range(3)) and B.ok(I["bbl"][i]) and I["c"][i] < I["bbl"][i]),
    "ibs_low": ("IBS 0.1 미만 (거의 저가에 마감) + RSI(2) 20 미만", lambda I, i: ibs(I, i) < 0.1 and B.ok(I["rsi2"][i]) and I["rsi2"][i] < 20),
}

EXITS = {
    "sma5": "종가가 5일선 위로 올라오면 그날 종가 청산 · 손절 2 ATR · 최대 7일",
    "sig_high": "신호 봉 고가에 닿으면 익절 · 손절 2 ATR · 최대 7일",
    "atr1": "+1 ATR 익절 · 손절 1.5 ATR · 최대 5일",
    "high20": "직전 20일 고점 익절 · 손절 1.5 ATR · 최대 10일",
}


def run(sym, mkt, b, I, setup, exitk, start, gate=None):
    o, h, l, c, atr, s5 = I["o"], I["h"], I["l"], I["c"], I["atr"], I["s5"]
    sig = SETUPS[setup][1]; n = len(b); i = start; tr = []
    while i < n - 2:
        if not B.ok(atr[i]) or (gate and I["reg"][i] not in gate) or not sig(I, i):
            i += 1; continue
        j = i + 1; e = o[j]
        if exitk == "atr1":
            stop, tgt, mx = e - 1.5 * atr[i], e + atr[i], 5
        elif exitk == "high20":
            stop, tgt, mx = e - 1.5 * atr[i], max(h[i - 19:i + 1]), 10
        elif exitk == "sig_high":
            stop, tgt, mx = e - 2 * atr[i], h[i], 7
        else:
            stop, tgt, mx = e - 2 * atr[i], None, 7
        risk = e - stop
        if risk <= 0 or (tgt is not None and tgt <= e):
            i += 1; continue
        k, px, why = j, None, None
        while k < n and k - j < mx:
            if l[k] <= stop:
                px, why = (min(o[k], stop) if k > j else stop), "손절"; break
            if tgt is not None and h[k] >= tgt:
                px, why = (max(o[k], tgt) if k > j else tgt), "익절"; break
            if tgt is None and B.ok(s5[k]) and c[k] > s5[k]:
                px, why = c[k], "5일선 회복"; break
            k += 1
        if px is None:
            k = min(k, n - 1); px, why = c[k], "기간 만료"
        r = (px - e) / risk - COST[mkt] * e / risk
        tr.append({"sym": sym, "mkt": mkt, "in": b[j][0], "out": b[k][0], "r": round(r, 3), "ret": round(r * risk / e * 100, 2),
                   "stop_pct": round(risk / e * 100, 2), "reg": I["reg"][i], "days": k - j + 1})
        i = k + 1
    return tr


def summ(tr):
    if not tr:
        return {"n": 0}
    rs = [t["r"] for t in tr]; w = [x for x in rs if x > 0]; L = [x for x in rs if x <= 0]
    return {"n": len(rs), "win": round(len(w) / len(rs) * 100, 1), "avg_win": round(sum(w) / len(w), 2) if w else 0,
            "avg_loss": round(sum(L) / len(L), 2) if L else 0, "exp": round(sum(rs) / len(rs), 3),
            "pf": round(sum(w) / -sum(L), 2) if L and sum(L) < 0 else None, "days": round(sum(t["days"] for t in tr) / len(tr), 1),
            "ret_avg": round(sum(t["ret"] for t in tr) / len(tr), 2)}


# ── 계좌 시뮬레이션 (최대 4종목, 거래마다 위험%, 같은 종목 중복 금지) ──
def account(tr, slots=4, cap=0.30):
    if not tr:
        return None
    eq, peak, mdd, opn, yearly, taken, skip = 1.0, 1.0, 0.0, [], {}, 0, 0
    def close_until(d):
        nonlocal eq, peak, mdd, opn
        for x in sorted([x for x in opn if x["out"] < d], key=lambda x: x["out"]):
            eq += x["amt"] * x["ret"] / 100; peak = max(peak, eq); mdd = min(mdd, eq / peak - 1)
            yearly[x["out"][:4]] = eq
        opn = [x for x in opn if x["out"] >= d]
    for t in sorted(tr, key=lambda x: (x["in"], -x.get("prio", 0))):
        close_until(t["in"])
        if len(opn) >= slots or any(x["sym"] == t["sym"] for x in opn):
            skip += 1; continue
        w = min(t["risk"] / max(t["stop_pct"] / 100, 1e-4), cap)
        opn.append({**t, "amt": eq * w}); taken += 1
    close_until("9999")
    ys = sorted(yearly); per, prev = {}, 1.0
    for y in ys:
        per[y] = round((yearly[y] / prev - 1) * 100, 1); prev = yearly[y]
    d0, d1 = min(t["in"] for t in tr), max(t["out"] for t in tr)
    yrs = max((dt.date.fromisoformat(d1) - dt.date.fromisoformat(d0)).days / 365.25, 0.1)
    return {"ret_pct": round((eq - 1) * 100, 1), "cagr_pct": round((eq ** (1 / yrs) - 1) * 100, 1), "mdd_pct": round(mdd * 100, 1),
            "taken": taken, "skipped": skip, "yearly": per}


def main():
    regs = {"us": regime_map("QQQ"), "kr": regime_map("^KS11")}
    vb = B.load("^VIX", YRS); vix = {x[0]: x[4] for x in vb}
    data = {}
    for t, (nm, m) in UNIV.items():
        b = B.load(t, YRS)
        if not b or len(b) < 400:
            print("skip", t); continue
        I = B.indicators(b); c = I["c"]; ds = [x[0] for x in b]
        I["reg"] = align(ds, regs[m]); I["s5"] = B.sma(c, 5)
        sd = [None] * len(c)
        for k in range(19, len(c)):
            w = c[k - 19:k + 1]; mu = sum(w) / 20; sd[k] = (sum((x - mu) ** 2 for x in w) / 20) ** 0.5
        s20 = B.sma(c, 20); I["bbl"] = [s20[k] - 2 * sd[k] if s20[k] is not None and sd[k] is not None else None for k in range(len(c))]
        vv = align(ds, vix); I["vix"] = vv
        I["vixmax3"] = [max(x for x in vv[k - 2:k + 1] if x is not None) if k >= 2 and any(x is not None for x in vv[k - 2:k + 1]) else None for k in range(len(c))]
        data[t] = (nm, m, b, I)
    start = 260
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "symbols": len(data),
           "period": f"{min(b[start][0] for _, _, b, _ in data.values())} ~ {max(b[-1][0] for _, _, b, _ in data.values())}",
           "regime_days": {m: {r: sum(1 for v in regs[m].values() if v == r) for r in ("bull", "corr", "bear")} for m in regs},
           "setups": {k: v[0] for k, v in SETUPS.items()}, "exits": EXITS, "grid": []}
    for sk in SETUPS:
        for ek in EXITS:
            tr = []
            for t, (nm, m, b, I) in data.items():
                tr += run(nm, m, b, I, sk, ek, start)
            bear = [x for x in tr if x["reg"] == "bear"]
            row = {"setup": sk, "exit": ek, "all": summ(tr),
                   "bull": summ([x for x in tr if x["reg"] == "bull"]), "corr": summ([x for x in tr if x["reg"] == "corr"]), "bear": summ(bear),
                   "bear_2022": summ([x for x in bear if x["in"][:4] == "2022"]), "bear_other": summ([x for x in bear if x["in"][:4] != "2022"]),
                   "bear_us": summ([x for x in bear if x["mkt"] == "us"]), "bear_kr": summ([x for x in bear if x["mkt"] == "kr"]),
                   "bear_by_year": {y: summ([x for x in bear if x["in"][:4] == y])["exp"] for y in sorted({x["in"][:4] for x in bear})}}
            out["grid"].append(row)
            print(sk, ek, "bear", row["bear"].get("n"), row["bear"].get("win"), row["bear"].get("exp"), "| 2022", row["bear_2022"].get("exp"), "other", row["bear_other"].get("exp"), "| corr", row["corr"].get("exp"))

    # 검증 통과: 하락장 2022·그 외 모두 기대값 > 0, 각 20회 이상
    passed = [r for r in out["grid"] if r["bear_2022"].get("n", 0) >= 20 and r["bear_other"].get("n", 0) >= 20
              and r["bear_2022"]["exp"] > 0 and r["bear_other"]["exp"] > 0]
    passed.sort(key=lambda r: min(r["bear_2022"]["exp"], r["bear_other"]["exp"]), reverse=True)
    out["passed"] = [(r["setup"], r["exit"]) for r in passed]
    best_bear = passed[0] if passed else None

    # ── 국면별 전환 전략 계좌 비교 ──
    def trend_trades(gate, risk):
        tr = []
        for t, (nm, m, b, I) in data.items():
            sig = (lambda I, i, g=gate: I["reg"][i] in g and B.sig_mine_combo(I, i))
            for x in B.simulate(nm, b, I, sig, "dr_nohalf", start):
                x.update({"risk": risk, "mkt": m, "prio": 2}); tr.append(x)
        return tr

    def short_trades(setup, exitk, gate, risk, prio=1):
        tr = []
        for t, (nm, m, b, I) in data.items():
            for x in run(nm, m, b, I, setup, exitk, start, gate):
                x.update({"risk": risk, "prio": prio}); tr.append(x)
        return tr

    R = 0.015
    combos = {
        "A 추세 스윙만 (지수 필터 없음)": trend_trades(("bull", "corr", "bear"), R),
        "B 상승장만 추세 스윙, 나머지 쉬기": trend_trades(("bull",), R),
        "C B + 조정장 RSI(2) 단타(위험 절반)": trend_trades(("bull",), R) + short_trades("rsi2_trend", "high20", ("corr",), R / 2),
    }
    if best_bear:
        combos["D C + 하락장 검증 통과 단타(위험 절반)"] = combos["C B + 조정장 RSI(2) 단타(위험 절반)"] + short_trades(best_bear["setup"], best_bear["exit"], ("bear",), R / 2)
        out["best_bear"] = {"setup": best_bear["setup"], "exit": best_bear["exit"]}
    qqq = B.load("QQQ", YRS); ks = B.load("^KS11", YRS)
    def bh_yearly(bb):
        ye = {}
        for x in bb:
            ye[x[0][:4]] = x[4]
        ys = sorted(ye); return {y: round((ye[y] / ye[ys[i - 1]] - 1) * 100, 1) for i, y in enumerate(ys) if i}
    out["bench_yearly"] = {"나스닥100(QQQ)": bh_yearly(qqq), "코스피": bh_yearly(ks)}
    out["combos"] = {k: account(v) for k, v in combos.items()}
    for k, v in out["combos"].items():
        print(k, v)
    with open("edge.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
