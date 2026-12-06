"""차트 패턴 돌파 백테스트: 컵 위드 핸들 · VCP · 평평한 바닥 · 하이 타이트 플래그 vs 그냥 20일 고점 돌파

대상: 지금 종목 찾기와 같은 종목(미국 S&P500+S&P400+나스닥100, 한국 코스피 200+코스닥 300), 최근 10년 일봉
공통 돌파 조건(신호일 종가): 피벗(패턴의 매수점) 위 마감, 피벗 +5% 이내, 거래량 50일 평균 1.4배 이상, 200일선 위, 거래대금 충분
진입: 다음 날 시가
청산 A (오닐): −7% 손절, +20% 익절, 최대 60거래일
청산 B (추세): −7% 손절, 이후 종가가 50일선 아래면 청산, 최대 250거래일
같은 종목·같은 패턴은 신호 뒤 20거래일 안에 다시 세지 않음
※ 지금 지수에 들어 있는 종목만 써서(상장폐지·탈락 종목 없음) 실제보다 좋게 나올 수 있음
결과: pattern_bt.json
"""
import sys, json, time, statistics as st, datetime as dt
import yfinance as yf
sys.path.insert(0, "scripts")
import screener as SC
import canslim as CS

YEARS = 10


def download(tickers):
    rows = {}
    for i in range(0, len(tickers), 100):
        chunk = tickers[i:i + 100]
        try:
            df = yf.download(chunk, period=f"{YEARS + 2}y", interval="1d", group_by="ticker", auto_adjust=True, progress=False, threads=True)
        except Exception as e:
            print("download 실패", e); continue
        for t in chunk:
            try:
                d = (df[t] if len(chunk) > 1 else df).dropna(subset=["Close"])
                if len(d) >= 400:
                    rows[t] = (d.index.strftime("%Y-%m-%d").tolist(), d["Open"].tolist(), d["High"].tolist(), d["Low"].tolist(), d["Close"].tolist(), [float(x or 0) for x in d["Volume"].tolist()])
            except Exception:
                pass
        time.sleep(1)
    return rows


def sma(x, n):
    out = [None] * len(x); s = 0.0
    for i, v in enumerate(x):
        s += v
        if i >= n:
            s -= x[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


# ── 패턴 감지: 모두 i일 종가 돌파를 확인, 피벗을 돌려줌 ──
def cup(h, l, c, v, i):
    seg = h[i - 40:i]; r = i - 40 + seg.index(max(seg))   # 손잡이 최고가 = 최근 40일 최고가
    if i - 1 - r < 5 or c[i] <= h[r]:
        return None
    p = CS._cup_at(h, l, c, r, i)
    if not p:
        return None
    hl = min(l[r + 1:i]); v50 = sum(v[i - 50:i]) / 50
    if not CS.handle_ok(p, h[r], hl, i - 1 - r, (sum(v[r + 1:i]) / (i - 1 - r)) / v50 if v50 else None):
        return None
    return h[r]


def flat(h, l, c, v, i):
    """5~13주 동안 고점 대비 15% 이내 횡보, 그 전 20% 이상 상승"""
    best = None; hi = max(h[i - 25:i]); lo = min(l[i - 25:i])
    for L in range(25, 66):
        if L > 25:
            hi = max(hi, h[i - L]); lo = min(lo, l[i - L])
        if 1 - lo / hi > 0.15:
            break
        best = (L, hi)
    if not best:
        return None
    L, hi = best; s = i - L
    if min(c[max(0, s - 130):s + 1]) > hi / 1.2 or c[i] <= hi:
        return None
    return hi


def swings(h, l, a, b, k=3):
    """a~b 구간 고점·저점(좌우 k봉) 교대 목록 [(종류, 인덱스, 가격)]"""
    out = []
    for j in range(a, b + 1):
        if j - k < 0 or j + k >= len(h):
            continue
        if h[j] == max(h[j - k:j + k + 1]):
            if out and out[-1][0] == "H":
                if h[j] > out[-1][2]:
                    out[-1] = ("H", j, h[j])
            else:
                out.append(("H", j, h[j]))
        elif l[j] == min(l[j - k:j + k + 1]):
            if out and out[-1][0] == "L":
                if l[j] < out[-1][2]:
                    out[-1] = ("L", j, l[j])
            else:
                out.append(("L", j, l[j]))
    return out


def vcp(h, l, c, v, i, v50):
    """기준 고점 뒤 조정 폭이 2~4번 점점 작아짐(첫 10~40%, 마지막 12% 이내), 마지막 10일 거래량 감소"""
    seg = h[i - 120:i - 15]; s = i - 120 + seg.index(max(seg))
    if max(h[s:i]) > h[s] * 1.02:
        return None
    sw = swings(h, l, s, i - 4)   # 좌우 3봉 확인이 i-1까지 끝나는 고점·저점만 (미래 봉 사용 금지)
    if not sw or sw[0][0] != "H":
        sw = [("H", s, h[s])] + [x for x in sw if x[1] > s]
    dep = []
    for a, b in zip(sw, sw[1:]):
        if a[0] == "H" and b[0] == "L":
            dep.append((1 - b[2] / a[2], a))
    if not (2 <= len(dep) <= 5):
        return None
    d = [x[0] for x in dep]
    if not (0.10 <= d[0] <= 0.40) or d[-1] > 0.12 or any(d[k + 1] > d[k] * 1.0 for k in range(len(d) - 1)):
        return None
    if (sum(v[i - 10:i]) / 10) > 0.85 * v50:
        return None
    piv = max(h[dep[-1][1][1]:i])
    if c[i] <= piv or piv < h[s] * 0.85:
        return None
    return piv


def htf(h, l, c, v, i):
    """깃대: 8주 안에 +90% 이상, 깃발: 2~5주 동안 25% 이내 조정"""
    for fl in range(10, 26):
        t = i - fl
        if h[t] != max(h[t - 3:i]):
            continue
        base = min(c[t - 40:t])
        if h[t] / base < 1.9:
            return None
        if 1 - min(l[t + 1:i]) / h[t] > 0.25:
            return None
        return h[t] if c[i] > h[t] else None
    return None


def brk20(h, l, c, v, i):
    hi = max(h[i - 20:i])
    return hi if c[i] > hi else None


def variant(fit, pre, right, strict):
    def fn(h, l, c, v, i):
        old = (CS.FIT_MAX, CS.PRE_MIN, CS.RIGHT_MAX, CS.HANDLE_STRICT)
        CS.FIT_MAX, CS.PRE_MIN, CS.RIGHT_MAX, CS.HANDLE_STRICT = fit, pre, right, strict
        try:
            return cup(h, l, c, v, i)
        finally:
            CS.FIT_MAX, CS.PRE_MIN, CS.RIGHT_MAX, CS.HANDLE_STRICT = old
    return fn


# 컵 위드 핸들 기준별 비교: 지금(엄격) / 모양 비교만 / 손잡이 규칙만 / 중간 / 예전(느슨)
PAT = {"컵 위드 핸들": cup, "컵: 모양 비교만": variant(0.13, 1.25, 9, False), "컵: 손잡이 규칙만": variant(9, 1.25, 9, True),
       "컵: 중간(모양 0.16·오른쪽 꺾임 40%)": variant(0.16, 1.25, 0.40, False), "컵: 예전(느슨)": variant(9, 1.25, 9, False),
       "그냥 20일 고점 돌파": brk20}


def trade(o, h, l, c, s50, e, mode):
    if e >= len(c):
        return None
    en = o[e]; stop = en * 0.93; tgt = en * 1.20; mx = 60 if mode == "A" else 250
    for k in range(e, min(len(c), e + mx)):
        if l[k] <= stop:
            return min(o[k], stop) / en - 1, k - e + 1
        if mode == "A" and h[k] >= tgt:
            return max(o[k], tgt) / en - 1, k - e + 1
        if mode == "B" and s50[k] and c[k] < s50[k]:
            return c[k] / en - 1, k - e + 1
    k = min(len(c), e + mx) - 1
    return c[k] / en - 1, k - e + 1


def regime_map(idx_t):
    d = yf.download(idx_t, period=f"{YEARS + 2}y", interval="1d", auto_adjust=True, progress=False)
    cl = d["Close"]; cl = cl.iloc[:, 0] if hasattr(cl, "columns") else cl
    ds, c = cl.index.strftime("%Y-%m-%d").tolist(), cl.tolist(); s200 = sma(c, 200)
    return {ds[k]: (s200[k] is not None and c[k] > s200[k]) for k in range(len(c))}


def run(mkt, uni, idx_t, min_val):
    data = download(list(uni)); bull = regime_map(idx_t)
    start = (dt.date.today() - dt.timedelta(days=365 * YEARS)).isoformat()
    T = {p: [] for p in PAT}
    for t, (ds, o, h, l, c, v) in data.items():
        s200, s50, v50 = sma(c, 200), sma(c, 50), sma(v, 50)
        last = {p: -99 for p in PAT}
        for i in range(260, len(c) - 1):
            if ds[i] < start or not s200[i] or c[i] <= s200[i] or not v50[i - 1] or v[i] < 1.4 * v50[i - 1]:
                continue
            if c[i] <= max(h[i - 5:i]) or c[i] < 0.75 * max(h[i - 252:i]):
                continue
            if sum(c[k] * v[k] for k in range(i - 20, i)) / 20 < min_val:
                continue
            for p, fn in PAT.items():
                if i - last[p] < 20:
                    continue
                try:
                    piv = fn(h, l, c, v, i, v50[i - 1]) if p == "VCP" else fn(h, l, c, v, i)
                except (ValueError, IndexError):
                    piv = None
                if not piv or c[i] > piv * 1.05:
                    continue
                last[p] = i
                a, b = trade(o, h, l, c, s50, i + 1, "A"), trade(o, h, l, c, s50, i + 1, "B")
                if a and b:
                    T[p].append({"t": t, "d": ds[i], "bull": bull.get(ds[i]), "a": a[0], "ad": a[1], "b": b[0], "bd": b[1]})
    def agg(L, k):
        if not L:
            return {"n": 0}
        r = [x[k] for x in L]; w = [x for x in r if x > 0]; ls = [x for x in r if x <= 0]
        return {"n": len(r), "win": round(len(w) / len(r) * 100, 1), "avg": round(st.mean(r) * 100, 2), "med": round(st.median(r) * 100, 2),
                "pf": round(sum(w) / -sum(ls), 2) if ls and sum(ls) else None, "hold": round(st.mean(x[k + "d"] for x in L), 1),
                "big": round(sum(1 for x in r if x >= 0.5) / len(r) * 100, 1)}
    out = {}
    for p, L in T.items():
        yrs = {}
        for x in L:
            yrs.setdefault(x["d"][:4], []).append(x["a"])
        out[p] = {"A": agg(L, "a"), "B": agg(L, "b"), "A_bull": agg([x for x in L if x["bull"]], "a"), "A_weak": agg([x for x in L if x["bull"] is False], "a"),
                  "B_bull": agg([x for x in L if x["bull"]], "b"), "B_weak": agg([x for x in L if x["bull"] is False], "b"),
                  "per_year": round(len(L) / YEARS, 1), "years": {y: {"n": len(r), "avg": round(st.mean(r) * 100, 1)} for y, r in sorted(yrs.items())},
                  "recent": [{k: (round(v * 100, 1) if k in ("a", "b") else v) for k, v in x.items()} for x in sorted(L, key=lambda x: x["d"])[-8:]]}
        print(mkt, p, out[p]["A"], out[p]["B"], "상승장A", out[p]["A_bull"], "약세A", out[p]["A_weak"])
    return {"stocks": len(data), "patterns": out}


def main():
    res = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "years": YEARS, "markets": {}}
    res["markets"]["us"] = run("us", SC.us_universe(), "^GSPC", 20e6)
    res["markets"]["kr"] = run("kr", SC.kr_universe(), "^KS11", 3e9)
    json.dump(res, open("pattern_bt.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
