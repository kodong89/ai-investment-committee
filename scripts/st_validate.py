"""미국 단타 모드 검증 (조정장·하락장에서만, 10년)
- 단타 3종: 과이격 반등 / 주도주 눌림 / 깊은 과매도, 청산은 종가 5일선 회복(손절 2 ATR, 최대 7일)
- 검증 1: 찾을 때 쓴 종목(기존) vs 처음 보는 미국 종목 30개(새 종목)
- 검증 2: 기준 숫자를 조금씩 바꿔도 유지되는지
- 검증 3: 비용 2배(왕복 0.2%)
- 검증 4: 연도별
- 검증 5: 계좌 — 상승장 추세 스윙만 vs + 미국 단타(위험 0.75%)
결과: st_validate.json
"""
import sys, json, datetime as dt
sys.path.insert(0, "scripts")
import backtest as B
import edge_search as E

OLD = sorted({t for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"] if m == "us"})
NEW = ["JPM", "XOM", "UNH", "COST", "LLY", "CAT", "GE", "HD", "V", "MA", "WMT", "ORCL", "CRM", "ADBE", "INTC",
       "QCOM", "TXN", "AMAT", "LRCX", "KLAC", "BA", "DIS", "NKE", "SBUX", "PYPL", "PEP", "KO", "MRK", "ABBV", "GS"]


def prep(t, regs, vix):
    b = B.load(t, E.YRS)
    if not b or len(b) < 400:
        return None
    I = B.indicators(b); c = I["c"]; ds = [x[0] for x in b]
    I["reg"] = E.align(ds, regs); I["s5"] = B.sma(c, 5)
    vv = E.align(ds, vix); I["vix"] = vv
    I["vixmax3"] = [max(x for x in vv[k - 2:k + 1] if x is not None) if k >= 2 and any(x is not None for x in vv[k - 2:k + 1]) else None for k in range(len(c))]
    I["bbl"] = [None] * len(c)
    return b, I


def stretch(k):
    return lambda I, i: B.ok(I["e20"][i], I["atr"][i]) and I["c"][i] <= I["e20"][i] - k * I["atr"][i]


def leader(r):
    return lambda I, i: I["reg"][i] in ("corr", "bear") and B.ok(I["s50"][i], I["rsi2"][i]) and I["c"][i] > I["s50"][i] and I["rsi2"][i] < r


def deep(r):
    return lambda I, i: B.ok(I["rsi2"][i]) and I["rsi2"][i] < r


VARIANTS = {
    "stretch": ("과이격 반등 (EMA20 − 2.5 ATR)", {"2.0": stretch(2.0), "2.5": stretch(2.5), "3.0": stretch(3.0)}, "2.5"),
    "leader": ("주도주 눌림 (RSI2 < 15)", {"10": leader(10), "15": leader(15), "20": leader(20)}, "15"),
    "deep": ("깊은 과매도 (RSI2 < 5)", {"3": deep(3), "5": deep(5), "8": deep(8)}, "5"),
}
GATE = ("corr", "bear")


def trades_for(data, fn, cost=0.001):
    E.COST["us"] = cost
    E.SETUPS["_tmp"] = ("tmp", fn)
    tr = []
    for t, (b, I) in data.items():
        tr += E.run(t, "us", b, I, "_tmp", "sma5", 260, GATE)
    E.COST["us"] = 0.001
    return tr


def main():
    regs = E.regime_map("QQQ")
    vb = B.load("^VIX", E.YRS); vix = {x[0]: x[4] for x in vb}
    data = {"old": {}, "new": {}}
    for grp, L in (("old", OLD), ("new", NEW)):
        for t in L:
            p = prep(t, regs, vix)
            if p:
                data[grp][t] = p
            else:
                print("skip", t)
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "old_n": len(data["old"]), "new_n": len(data["new"]),
           "regime_days_us": {r: sum(1 for v in regs.values() if v == r) for r in ("bull", "corr", "bear")}, "setups": {}}
    for key, (name, vs, base) in VARIANTS.items():
        R = {"name": name, "params": {}, "cost2x": {}, "by_year": {}, "by_regime": {}}
        for pk, fn in vs.items():
            R["params"][pk] = {g: E.summ(trades_for(data[g], fn)) for g in ("old", "new")}
        for g in ("old", "new"):
            tr = trades_for(data[g], vs[base])
            R["cost2x"][g] = E.summ(trades_for(data[g], vs[base], 0.002))
            R["by_year"][g] = {y: E.summ([x for x in tr if x["in"][:4] == y]) for y in sorted({x["in"][:4] for x in tr})}
            R["by_regime"][g] = {r: E.summ([x for x in tr if x["reg"] == r]) for r in GATE}
        out["setups"][key] = R
        print(name, json.dumps(R["params"], ensure_ascii=False)[:400])

    # 계좌: 상승장 추세 스윙(위험 1.5%) vs + 미국 단타 3종(조정장·하락장, 위험 0.75%) — 기존+새 종목 모두 미국
    alld = {**data["old"], **data["new"]}
    def trend():
        tr = []
        for t, (b, I) in alld.items():
            sig = (lambda I, i: I["reg"][i] == "bull" and B.sig_mine_combo(I, i))
            for x in B.simulate(t, b, I, sig, "dr_nohalf", 260):
                x.update({"risk": 0.015, "prio": 2}); tr.append(x)
        return tr
    def short(cost=0.001):
        tr = []
        for key, (name, vs, base) in VARIANTS.items():
            for x in trades_for(alld, vs[base], cost):
                x.update({"risk": 0.0075, "prio": 1}); tr.append(x)
        return tr
    T = trend()
    out["account"] = {"상승장 추세 스윙만 (나머지 쉬기)": E.account(T),
                      "+ 미국 단타 모드 (조정장·하락장, 위험 0.75%)": E.account(T + short()),
                      "+ 미국 단타 모드 · 비용 2배": E.account(T + short(0.002)),
                      "단타 모드만 (조정장·하락장에서만 매매)": E.account([dict(x, risk=0.015) for x in short()])}
    for k, v in out["account"].items():
        print(k, v)
    with open("st_validate.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
