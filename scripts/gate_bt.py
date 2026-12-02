"""매수 시점 규칙 비교 (10년, 같은 돌파 계획 엔진)
 A 상승장만: 지수 > 200일선
 B 회복 초기부터: A + (지수 < 200일선이지만 지수 > 50일선이고 50일선이 10일 전보다 높음)
 C 항상
+ 공포 매수(지수 자체): VIX 30 이상인 날 나스닥100을 사서 3·6개월 보유 / 코스피는 1년 고점 대비 -20% 이하인 날
"""
import sys, json
sys.path.insert(0, "scripts")
import backtest as B, edge_search as E
from st_validate import NEW
from plan_backtest import run_symbol

def flags(t):
    bb = B.load(t, E.YRS); c = [x[4] for x in bb]; s50, s200 = B.sma(c, 50), B.sma(c, 200)
    out = {}
    for k, x in enumerate(bb):
        if s200[k] is None or k < 10 or s50[k - 10] is None: continue
        bull = c[k] > s200[k]; rec = (not bull) and c[k] > s50[k] and s50[k] > s50[k - 10]
        out[x[0]] = "A" if bull else "B" if rec else "C"
    return out, bb

F = {"us": flags("QQQ"), "kr": flags("^KS11")}
groups = {"기존 종목": [(t, m) for t, nm, m, g in B.UNIVERSES["bigtech"]["list"] + B.UNIVERSES["vol"]["list"]], "처음 보는 미국 30종목": [(t, "us") for t in NEW]}
res = {}
for gname, L in groups.items():
    seen, by = set(), {"A 상승장만": [], "B 회복 초기부터": [], "C 항상": []}
    for t, m in L:
        if t in seen: continue
        seen.add(t); b = B.load(t, E.YRS)
        if not b or len(b) < 400: continue
        I = B.indicators(b); fl = E.align([x[0] for x in b], F[m][0])
        for name, ok in (("A 상승장만", ("A",)), ("B 회복 초기부터", ("A", "B")), ("C 항상", ("A", "B", "C"))):
            reg = ["bull" if f in ok else "no" for f in fl]
            by[name] += [dict(x, risk=0.015, phase=fl[[y[0] for y in b].index(x["in"])] if x["in"] in [y[0] for y in b] else None) for x in run_symbol(t, m, b, I, reg)["trades"]]
    res[gname] = {}
    for name, T in by.items():
        a = E.account([dict(x) for x in T]) or {}
        res[gname][name] = {"trades": E.summ(T), "acct": {k: a.get(k) for k in ("ret_pct", "cagr_pct", "mdd_pct")},
                            "in_recovery": E.summ([x for x in T if x.get("phase") == "B"]), "in_bear": E.summ([x for x in T if x.get("phase") == "C"])}
        print(gname, name, res[gname][name]["trades"].get("n"), res[gname][name]["trades"].get("exp"), res[gname][name]["acct"],
              "| 회복 초기 거래", {k: res[gname][name]["in_recovery"].get(k) for k in ("n", "win", "exp")}, "| 하락장 거래", {k: res[gname][name]["in_bear"].get(k) for k in ("n", "win", "exp")})
# 공포 매수: 지수 자체
q = B.load("QQQ", E.YRS); vix = {x[0]: x[4] for x in B.load("^VIX", E.YRS)}
def fwd(bb, idx, d): return (bb[min(idx + d, len(bb) - 1)][4] / bb[idx][4] - 1) * 100
qa = [k for k in range(len(q) - 130) if vix.get(q[k][0], 0) >= 30]
allq = list(range(200, len(q) - 130))
avg = lambda ks, d: round(sum(fwd(q, k, d) for k in ks) / len(ks), 1) if ks else None
res["fear_us"] = {"days": len(qa), "fwd63": avg(qa, 63), "fwd126": avg(qa, 126), "base63": avg(allq, 63), "base126": avg(allq, 126),
                  "pos126": round(sum(1 for k in qa if fwd(q, k, 126) > 0) / len(qa) * 100) if qa else None}
ks = B.load("^KS11", E.YRS); kc = [x[4] for x in ks]
ka = [k for k in range(252, len(ks) - 130) if kc[k] / max(kc[k - 252:k + 1]) - 1 <= -0.20]
alk = list(range(252, len(ks) - 130))
avk = lambda K, d: round(sum(fwd(ks, k, d) for k in K) / len(K), 1) if K else None
res["fear_kr"] = {"days": len(ka), "fwd63": avk(ka, 63), "fwd126": avk(ka, 126), "base63": avk(alk, 63), "base126": avk(alk, 126),
                  "pos126": round(sum(1 for k in ka if fwd(ks, k, 126) > 0) / len(ka) * 100) if ka else None}
print("공포 매수 미국", res["fear_us"]); print("공포 매수 한국", res["fear_kr"])
json.dump(res, open("gate_bt.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
