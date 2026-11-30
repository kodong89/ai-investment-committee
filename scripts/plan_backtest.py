"""스윙 찾기(진입 계획 고정) 백테스트 — 10년 일봉, 실제 운영과 같은 swingplan.py 사용
- 종목당 계획은 하나, 끝난 뒤 5거래일은 새 계획 금지(놓친 직후 바로 새 계획 만들지 않기)
- 진입은 신호 다음 날 시가(최대 허용가 이내만), 손절 장중 이탈 / EMA20 종가 이탈 청산
- 시장 국면: 해당 시장 지수가 200일선 위일 때만 진입 (조건은 계획 때 고정)
- 비교: 기존 방식(200일선 위 + 돌파 + 추세 끝까지), 지수 보유. 기존 종목 + 처음 보는 미국 30종목
결과: plan_backtest.json
"""
import sys, json, datetime as dt
sys.path.insert(0, "scripts")
import backtest as B
import edge_search as E
import swingplan as SP
from st_validate import NEW

COST = {"us": 0.001, "kr": 0.0025}


def run_symbol(sym, mkt, b, I, reg):
    out, plan, cool, n0 = {"plans": [], "trades": []}, None, 0, 260
    for n in range(n0, len(b)):
        if plan:
            ev = SP.step(plan, I, n, regime_ok=reg[n] == "bull", cost=COST[mkt])
            if ev == "enter":
                plan["in"] = b[n][0]
            if plan["status"] in ("MISSED", "CANCELLED", "CLOSED"):
                plan.setdefault("in", b[n][0]); plan["end"] = b[n][0]
                out["plans"].append(plan)
                if plan["status"] == "CLOSED":
                    out["trades"].append({"sym": sym, "mkt": mkt, "in": plan["in"], "out": b[n][0], "r": plan["r"], "ret": plan["ret"],
                                          "stop_pct": round((plan["entry"] - plan["stop"]) / plan["entry"] * 100, 2), "pattern": plan["pattern"],
                                          "days": plan.get("held", 0) + 1})
                plan, cool = None, n + 5
        if plan is None and n >= cool and n < len(b) - 1:
            d = SP.detect(I, n)
            if d:
                plan = {**d, "status": "WAIT", "age": 0, "sym": sym, "created": b[n][0]}
    return out


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "variant":  # 사전에 정한 비교: 돌파 최대 허용가 0.5 ATR(+4%) vs 1 ATR(+6%)
        regs = {"us": E.regime_map("QQQ"), "kr": E.regime_map("^KS11")}
        for atrk, pct in ((0.5, 1.04), (1.0, 1.06)):
            SP.BRK_MAX_ATR, SP.BRK_MAX_PCT = atrk, pct
            for gname, L in (("기존", [(t, m) for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"]]), ("새 30", [(t, "us") for t in NEW])):
                plans, trades, seen = [], [], set()
                for t, m in L:
                    if t in seen: continue
                    seen.add(t); b = B.load(t, E.YRS)
                    if not b or len(b) < 400: continue
                    I = B.indicators(b); reg = E.align([x[0] for x in b], regs[m]); r = run_symbol(t, m, b, I, reg)
                    plans += [p for p in r["plans"] if p["pattern"] == "돌파"]; trades += [dict(x, risk=0.015) for x in r["trades"] if x["pattern"] == "돌파"]
                st = {s: sum(1 for p in plans if p["status"] == s) for s in ("CLOSED", "MISSED", "CANCELLED")}
                print("VAR", atrk, gname, st, E.summ(trades), {k: (E.account(trades) or {}).get(k) for k in ("ret_pct", "cagr_pct", "mdd_pct")})
        return
    regs = {"us": E.regime_map("QQQ"), "kr": E.regime_map("^KS11")}
    groups = {"기존 종목": [(t, m) for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"]],
              "처음 보는 미국 30종목": [(t, "us") for t in NEW]}
    res = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "groups": {}}
    for gname, L in groups.items():
        seen, plans, trades, base = set(), [], [], []
        for t, m in L:
            if t in seen:
                continue
            seen.add(t)
            b = B.load(t, E.YRS)
            if not b or len(b) < 400:
                continue
            I = B.indicators(b); ds = [x[0] for x in b]; reg = E.align(ds, regs[m])
            r = run_symbol(t, m, b, I, reg); plans += r["plans"]; trades += r["trades"]
            I["reg"] = reg  # 기존 방식 비교: 상승장 + 200일선 위 + 돌파 확인 + 추세 끝까지
            for x in B.simulate(t, b, I, lambda I, i: I["reg"][i] == "bull" and B.sig_mine_combo(I, i), "dr_nohalf", 260):
                x.update({"risk": 0.015, "mkt": m}); base.append(x)
        for x in trades:
            x["risk"] = 0.015
        by = {}
        for pat in ("돌파", "눌림", "상승초기"):
            P = [p for p in plans if p["pattern"] == pat]; T = [x for x in trades if x["pattern"] == pat]
            st = {s: sum(1 for p in P if p["status"] == s) for s in ("CLOSED", "MISSED", "CANCELLED")}
            by[pat] = {"plans": len(P), **st, "entry_rate": round(st["CLOSED"] / len(P) * 100, 1) if P else None,
                       "trades": E.summ(T), "account": E.account([dict(x) for x in T])}
        yrs = sorted({x["in"][:4] for x in trades})
        res["groups"][gname] = {"symbols": len(seen), "by_pattern": by, "all_trades": E.summ(trades),
                                "account_all": E.account([dict(x) for x in trades]), "account_base": E.account(base), "base_trades": E.summ(base),
                                "by_year": {y: E.summ([x for x in trades if x["in"][:4] == y]) for y in yrs},
                                "missed_why": {k: sum(1 for p in plans if p["status"] == "MISSED" and k in p.get("why", "")) for k in ("갭 상승", "종가")},
                                "cancel_why": {k: sum(1 for p in plans if p["status"] == "CANCELLED" and k in p.get("why", "")) for k in ("손절가", "EMA50", "거래일")}}
        g = res["groups"][gname]
        print("==", gname, g["symbols"], "plans", len(plans), "trades", g["all_trades"])
        for pat, v in by.items():
            print("  ", pat, {k: v[k] for k in ("plans", "CLOSED", "MISSED", "CANCELLED", "entry_rate")}, v["trades"], v["account"] and {k: v["account"][k] for k in ("ret_pct", "cagr_pct", "mdd_pct")})
        print("  전체 계좌", g["account_all"]); print("  기존 방식", g["account_base"])
    qqq = B.load("QQQ", E.YRS); res["qqq_ret"] = round((qqq[-1][4] / qqq[260][4] - 1) * 100, 1); res["qqq_from"] = qqq[260][0]
    print("QQQ", res["qqq_ret"], res["qqq_from"])
    with open("plan_backtest.json", "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
