"""스윙 매매 기법 5종 백테스트 (빅테크 위주, 최근 3년 일봉)
- 모든 기법은 같은 조건: 신호 다음 날 시가 진입, 같은 손절(2 ATR, 최대 -8%), 같은 청산(2R 절반 익절 + EMA20 종가 이탈), 최대 60거래일
- 결과는 R 배수(손절폭 대비 손익)로 비교. 거래비용 왕복 0.1%.
- 실행: GitHub Actions (yfinance). 결과: backtest.json
"""
import json, math, sys, datetime as dt
import yfinance as yf

US = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "AMD", "NFLX", "PLTR"]
KR = [("005930.KS", "삼성전자"), ("000660.KS", "SK하이닉스"), ("035420.KS", "NAVER"), ("035720.KS", "카카오")]

# 변동성 큰 실적·모멘텀 종목 (hot) + 2023년 말 인기였다가 이후 부진한 종목 (faded, 사후 선택 착시 보정용)
UNIVERSES = {
    "bigtech": {"file": "backtest.json", "title": "빅테크",
                "list": [(t, t, "us", "") for t in US] + [(t, nm, "kr", "") for t, nm in KR]},
    "vol": {"file": "backtest_vol.json", "title": "고변동 모멘텀주",
            "list": [(t, t, "us", "hot") for t in ["TSLA", "NVDA", "AMD", "PLTR", "MU", "AVGO", "ANET", "CRWD", "NET", "SHOP", "APP", "AXON", "VST", "HOOD", "COIN", "UBER"]]
                    + [(t, t, "us", "faded") for t in ["SMCI", "ENPH", "CELH", "SNOW"]]
                    + [(t, nm, "kr", "hot") for t, nm in [("000660.KS", "SK하이닉스"), ("042700.KS", "한미반도체"), ("012450.KS", "한화에어로스페이스"),
                                                          ("267260.KS", "HD현대일렉트릭"), ("196170.KQ", "알테오젠"), ("003230.KS", "삼양식품")]]
                    + [(t, nm, "kr", "faded") for t, nm in [("247540.KQ", "에코프로비엠"), ("086520.KQ", "에코프로")]]},
}
YEARS = 3
COST = 0.001  # 왕복 수수료·슬리피지


# ── 데이터 ─────────────────────────────────────────────
_CACHE = {}


def load(t, years=None):
    key = (t, years)
    if key not in _CACHE:
        _CACHE[key] = _load(t, years)
    return _CACHE[key]


def _load(t, years=None):
    df = yf.download(t, period=f"{years or YEARS + 2}y", interval="1d", progress=False, auto_adjust=True)
    if df is None or df.empty:
        return None
    def col(c):
        s = df[c]
        return s.iloc[:, 0] if hasattr(s, "columns") else s
    o, h, l, c, v = (col(x) for x in ("Open", "High", "Low", "Close", "Volume"))
    rows = [(d.strftime("%Y-%m-%d"), float(o[d]), float(h[d]), float(l[d]), float(c[d]), float(v[d] or 0)) for d in c.dropna().index]
    return rows


# ── 지표 (트레이딩뷰 공식) ───────────────────────────────
def ema(x, n):
    out = [None] * len(x)
    if len(x) < n:
        return out
    e = sum(x[:n]) / n; out[n - 1] = e; a = 2 / (n + 1)
    for i in range(n, len(x)):
        e = a * x[i] + (1 - a) * e; out[i] = e
    return out


def sma(x, n):
    out = [None] * len(x); s = 0
    for i, v in enumerate(x):
        s += v
        if i >= n:
            s -= x[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def rma(x, n):
    out = [None] * len(x)
    vals = [v for v in x if v is not None]
    start = next((i for i, v in enumerate(x) if v is not None), None)
    if start is None or len(vals) < n:
        return out
    r = sum(x[start:start + n]) / n; out[start + n - 1] = r
    for i in range(start + n, len(x)):
        r = (r * (n - 1) + x[i]) / n; out[i] = r
    return out


def indicators(b):
    o = [x[1] for x in b]; h = [x[2] for x in b]; l = [x[3] for x in b]; c = [x[4] for x in b]; v = [x[5] for x in b]
    n = len(b)
    I = {"o": o, "h": h, "l": l, "c": c, "v": v,
         "e10": ema(c, 10), "e20": ema(c, 20), "e50": ema(c, 50), "e200": ema(c, 200),
         "s50": sma(c, 50), "s150": sma(c, 150), "s200": sma(c, 200), "v20": sma(v, 20), "v50": sma(v, 50)}
    tp = [(h[i] + l[i] + c[i]) / 3 for i in range(n)]
    cci = [None] * n
    for i in range(19, n):
        w = tp[i - 19:i + 1]; m = sum(w) / 20; d = sum(abs(x - m) for x in w) / 20
        cci[i] = (tp[i] - m) / (0.015 * d) if d else 0
    I["cci"] = cci
    g = [0] + [max(c[i] - c[i - 1], 0) for i in range(1, n)]; ls = [0] + [max(c[i - 1] - c[i], 0) for i in range(1, n)]
    ag, al = rma(g, 2), rma(ls, 2)
    I["rsi2"] = [None if ag[i] is None or al[i] is None else (100 if al[i] == 0 else 100 - 100 / (1 + ag[i] / al[i])) for i in range(n)]
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, n)]
    pdm = [0] + [(h[i] - h[i - 1]) if (h[i] - h[i - 1]) > (l[i - 1] - l[i]) and (h[i] - h[i - 1]) > 0 else 0 for i in range(1, n)]
    ndm = [0] + [(l[i - 1] - l[i]) if (l[i - 1] - l[i]) > (h[i] - h[i - 1]) and (l[i - 1] - l[i]) > 0 else 0 for i in range(1, n)]
    atr, sp, sn = rma(tr, 14), rma(pdm, 14), rma(ndm, 14)
    pdi = [100 * sp[i] / atr[i] if atr[i] else None for i in range(n)]
    mdi = [100 * sn[i] / atr[i] if atr[i] else None for i in range(n)]
    dx = [100 * abs(pdi[i] - mdi[i]) / (pdi[i] + mdi[i]) if pdi[i] is not None and (pdi[i] + mdi[i]) else None for i in range(n)]
    I.update({"atr": atr, "pdi": pdi, "mdi": mdi, "adx": rma(dx, 14)})
    return I


def ok(*xs):
    return all(x is not None for x in xs)


# ── 진입 신호 (i일 종가 기준, 다음 날 진입) ─────────────────
def sig_mine(I, i):
    """내 매매법: EMA 리본 게이트 + CCI 반등/돌파 + 거래량 1.2배"""
    c, e10, e20, e50, cci, v, v20 = I["c"], I["e10"], I["e20"], I["e50"], I["cci"], I["v"], I["v20"]
    if not ok(e10[i], e20[i], e50[i], cci[i], cci[i - 1], v20[i]):
        return False
    gate = c[i] > e20[i] > e50[i] and e10[i] > e20[i]
    trig = any(cci[i - 1] < lv <= cci[i] for lv in (-100, 0, 100))
    return gate and trig and v[i] >= 1.2 * v20[i]


def sig_minervini(I, i):
    """미너비니: 추세 템플릿 + 변동성 축소 후 20일 고점 돌파(거래량 1.4배)"""
    c, h, l, s50, s150, s200, v, v50 = I["c"], I["h"], I["l"], I["s50"], I["s150"], I["s200"], I["v"], I["v50"]
    if i < 260 or not ok(s50[i], s150[i], s200[i], s200[i - 21], v50[i]):
        return False
    hi52, lo52 = max(h[i - 251:i + 1]), min(l[i - 251:i + 1])
    tt = c[i] > s50[i] > s150[i] > s200[i] and s200[i] > s200[i - 21] and c[i] >= 1.3 * lo52 and c[i] >= 0.75 * hi52
    rng10 = (max(h[i - 10:i]) - min(l[i - 10:i])) / c[i - 1]
    brk = c[i] > max(h[i - 20:i])
    return tt and rng10 < 0.10 and brk and v[i] >= 1.4 * v50[i]


def sig_qulla(I, i):
    """쿨라매기: 3개월 +30% 주도주, 15일 박스(폭 15% 이내) 상단 돌파 + 거래량 1.5배"""
    c, h, l, e10, e20, v, v20 = I["c"], I["h"], I["l"], I["e10"], I["e20"], I["v"], I["v20"]
    if i < 80 or not ok(e10[i], e20[i], e20[i - 5], v20[i]):
        return False
    lead = c[i - 15] / c[i - 78] - 1 >= 0.30
    box = (max(h[i - 15:i]) - min(l[i - 15:i])) / c[i - 1] <= 0.15
    trend = c[i] > e10[i] > e20[i] and e20[i] > e20[i - 5]
    return lead and box and trend and c[i] > max(h[i - 15:i]) and v[i] >= 1.5 * v20[i]


def sig_raschke(I, i):
    """라쉬키 Holy Grail: ADX>30·+DI>-DI 강한 추세에서 20 EMA 터치 (다음 날 전일 고가 돌파 시 진입)"""
    adx, pdi, mdi, l, e20 = I["adx"], I["pdi"], I["mdi"], I["l"], I["e20"]
    if not ok(adx[i], pdi[i], mdi[i], e20[i]):
        return False
    return adx[i] > 30 and pdi[i] > mdi[i] and l[i] <= e20[i] * 1.005 and I["c"][i] > e20[i] * 0.98


def sig_oneil(I, i):
    """오닐(차트): 52주 고가 5% 이내, 6주 베이스(폭 20% 이내) 상단 돌파 + 거래량 1.4배"""
    c, h, l, v, v50, s50 = I["c"], I["h"], I["l"], I["v"], I["v50"], I["s50"]
    if i < 260 or not ok(v50[i], s50[i]):
        return False
    hi52 = max(h[i - 251:i])
    base_hi, base_lo = max(h[i - 30:i]), min(l[i - 30:i])
    return c[i] >= 0.95 * hi52 and (base_hi - base_lo) / base_hi <= 0.20 and c[i] > base_hi and v[i] >= 1.4 * v50[i] and c[i] > s50[i]


def brk(I, i):
    """돌파 조건: 52주 고가 5% 이내 또는 20일 고가 종가 돌파"""
    c, h = I["c"], I["h"]
    if i < 260:
        return False
    return c[i] >= 0.95 * max(h[i - 251:i]) or c[i] > max(h[i - 20:i])


def sig_mine_brk(I, i):
    return sig_mine(I, i) and brk(I, i)


def sig_mine_nobrk(I, i):
    return sig_mine(I, i) and not brk(I, i)


def crossed(a, b, i, k):
    """최근 k일 안에 a가 b를 아래에서 위로 넘었는지"""
    for d in range(i - k + 1, i + 1):
        if d < 1 or not ok(a[d], b[d], a[d - 1], b[d - 1]):
            continue
        if a[d - 1] <= b[d - 1] and a[d] > b[d]:
            return True
    return False


def sig_mine_x1020(I, i):
    return sig_mine(I, i) and crossed(I["e10"], I["e20"], i, 5)


def sig_mine_x200(I, i):
    return sig_mine(I, i) and crossed(I["c"], I["e200"], i, 10)


def sig_mine_a200(I, i):
    return sig_mine(I, i) and ok(I["e200"][i]) and I["c"][i] > I["e200"][i]


def sig_mine_combo(I, i):
    return sig_mine_a200(I, i) and brk(I, i)


def sig_mine_core(I, i):
    """내 매매법에서 거래량 조건만 뺀 것"""
    c, e10, e20, e50, cci = I["c"], I["e10"], I["e20"], I["e50"], I["cci"]
    if not ok(e10[i], e20[i], e50[i], cci[i], cci[i - 1]):
        return False
    return c[i] > e20[i] > e50[i] and e10[i] > e20[i] and any(cci[i - 1] < lv <= cci[i] for lv in (-100, 0, 100))


def combo_vol(mult):
    def f(I, i):
        if not (sig_mine_core(I, i) and ok(I["e200"][i], I["v20"][i]) and I["c"][i] > I["e200"][i] and brk(I, i)):
            return False
        return mult == 0 or I["v"][i] >= mult * I["v20"][i]
    return f


def sig_mine_plus(I, i):
    return sig_mine(I, i) or sig_minervini(I, i) or sig_oneil(I, i)


NOHALF = {"dr_nohalf", "dr_all"}
SHORT = {"st_pull", "st_cci", "st_rsi2"}  # 단타형 스윙: 저항(직전 20일 고점)에서 익절, 1.5 ATR 손절, 최대 10일


def sig_st_pull(I, i):
    """얕은 눌림: 50일선 위, 오늘 저가가 EMA20에 닿았지만 종가는 지키고 양봉"""
    c, l, o, e20, e50 = I["c"], I["l"], I["o"], I["e20"], I["e50"]
    return ok(e20[i], e50[i]) and c[i] > e50[i] and l[i] <= e20[i] * 1.01 and c[i] >= e20[i] and c[i] > o[i]


def sig_st_cci(I, i):
    """눌림 반등: CCI가 -100 아래에서 위로 (추세 조건 없음)"""
    cc = I["cci"]
    return ok(cc[i], cc[i - 1]) and cc[i - 1] < -100 <= cc[i]


def sig_st_rsi2(I, i):
    """단기 과매도: RSI(2) 10 미만, 200일선 위 (래리 코너스 방식)"""
    r, c, s2 = I["rsi2"], I["c"], I["s200"]
    return ok(r[i], s2[i]) and r[i] < 10 and c[i] > s2[i]


def strong(I, i):
    """확신도 높은 신호: 52주 고점 5% 이내 + 3개월 수익률이 지수보다 강함"""
    c, h, ir = I["c"], I["h"], I.get("idx_r63")
    if i < 260 or not ir or ir[i] is None:
        return False
    return c[i] >= 0.95 * max(h[i - 251:i + 1]) and (c[i] / c[i - 63] - 1) > ir[i]


def sig_dr_regime(I, i):
    return sig_mine_combo(I, i) and bool(I.get("idx_up") and I["idx_up"][i])


STRATS = [("mine", "내 매매법", "EMA 리본 + CCI 반등·돌파 + 거래량", sig_mine),
          ("mine_brk", "내 매매법 + 돌파 확인", "[비교] 내 신호 중 신고가 5% 이내·20일 고가 돌파가 겹친 것만", sig_mine_brk),
          ("mine_nobrk", "내 매매법 − 돌파 없음", "[비교] 내 신호 중 돌파 조건이 없던 것만", sig_mine_nobrk),
          ("mine_x1020", "내 매매법 + 10/20일선 골든크로스", "[비교] 내 신호 중 최근 5일 안에 EMA10이 EMA20을 상향 돌파한 것만", sig_mine_x1020),
          ("mine_x200", "내 매매법 + 200일선 상향 돌파", "[비교] 내 신호 중 최근 10일 안에 종가가 EMA200을 상향 돌파한 것만", sig_mine_x200),
          ("mine_a200", "내 매매법 + 200일선 위", "[비교] 내 신호 중 종가가 EMA200 위에 있는 것만", sig_mine_a200),
          ("mine_combo", "내 매매법 + 200일선 위 + 돌파 확인", "[비교] 200일선 위이면서 신고가 5% 이내·20일 고가 돌파가 겹친 것만", sig_mine_combo),
          ("vol_0", "조합 · 거래량 조건 없음", "[거래량 비교] 200일선 위 + 돌파, 거래량 무관", combo_vol(0)),
          ("vol_15", "조합 · 거래량 1.5배", "[거래량 비교] 200일선 위 + 돌파 + 20일 평균의 1.5배 이상", combo_vol(1.5)),
          ("vol_20", "조합 · 거래량 2배", "[거래량 비교] 200일선 위 + 돌파 + 20일 평균의 2배 이상", combo_vol(2.0)),
          ("dr_regime", "드러켄밀러 ① 지수 200일선 아래면 쉬기", "[드러켄밀러] 조합 + 해당 시장 지수(나스닥100·코스피)가 200일선 위일 때만", sig_dr_regime),
          ("dr_nohalf", "드러켄밀러 ② 2R 절반 익절 없이 추세 끝까지", "[드러켄밀러] 조합 + 익절 없이 EMA20 이탈 때만 전량 청산(최대 120일)", sig_mine_combo),
          ("dr_all", "드러켄밀러 ①+②", "[드러켄밀러] 지수 필터 + 추세 끝까지 보유", sig_dr_regime),
          ("st_pull", "단타 ① 얕은 눌림 → 저항 익절", "[단타] 50일선 위에서 EMA20 터치 후 양봉, 직전 20일 고점에서 익절, 1.5 ATR 손절, 최대 10일", sig_st_pull),
          ("st_cci", "단타 ② CCI -100 반등 → 저항 익절", "[단타] 추세 조건 없이 CCI -100 상향 반등, 같은 청산", sig_st_cci),
          ("st_rsi2", "단타 ③ RSI(2) 과매도 → 저항 익절", "[단타] 200일선 위에서 RSI(2) 10 미만, 같은 청산", sig_st_rsi2),
          ("mine_plus", "내 매매법 + 미너비니·오닐 신호 추가", "[비교] 셋 중 하나라도 신호가 나면 진입", sig_mine_plus),
          ("minervini", "미너비니", "추세 템플릿 + 변동성 축소 돌파", sig_minervini),
          ("qulla", "쿨라매기", "주도주 박스권 돌파", sig_qulla),
          ("raschke", "라쉬키 Holy Grail", "강한 추세 20 EMA 눌림목", sig_raschke),
          ("oneil", "오닐 (차트)", "신고가 근처 베이스 돌파", sig_oneil)]


# ── 공통 진입·청산 시뮬레이션 ──────────────────────────────
def simulate(sym, b, I, sig, key, start_idx):
    trades, i, n = [], start_idx, len(b)
    o, h, l, c, e20, atr = I["o"], I["h"], I["l"], I["c"], I["e20"], I["atr"]
    while i < n - 2:
        if not sig(I, i) or not ok(atr[i]):
            i += 1; continue
        j = i + 1
        if key == "raschke":  # 다음 날 신호 봉 고가를 넘어야 진입 (buy stop)
            if h[j] <= h[i]:
                i += 1; continue
            entry = max(o[j], h[i])
        else:
            entry = o[j]
        if key in SHORT:  # 단타형: 직전 20일 고점(저항)까지, 손익비 1 미만이면 패스
            stop, target = entry - 1.5 * atr[i], max(h[i - 19:i + 1])
            risk = entry - stop
            if risk <= 0 or target < entry + risk:
                i += 1; continue
            r_total, k, exit_day, reason = 0.0, j, None, None
            while k < n and k - j < 10:
                if l[k] <= stop:  # 같은 날 손절·익절 둘 다 닿으면 손절로 (보수적)
                    px = min(o[k], stop) if k > j else stop; r_total = (px - entry) / risk; exit_day, reason = k, "손절"; break
                if h[k] >= target:
                    px = max(o[k], target) if k > j else target; r_total = (px - entry) / risk; exit_day, reason = k, "저항 익절"; break
                k += 1
            if exit_day is None:
                k = min(k, n - 1); r_total = (c[k] - entry) / risk; exit_day, reason = k, ("보유 중(평가)" if k >= n - 1 else "10일 만료")
            r_total -= COST * entry / risk
            trades.append({"sym": sym, "in": b[j][0], "out": b[exit_day][0], "r": round(r_total, 3), "days": exit_day - j + 1, "why": reason,
                           "ret": round(r_total * risk / entry * 100, 2), "stop_pct": round(risk / entry * 100, 2), "strong": False})
            i = exit_day + 1; continue
        stop = max(entry - 2 * atr[i], entry * 0.92)
        risk = entry - stop
        if risk <= 0:
            i += 1; continue
        half_on = key not in NOHALF
        half, r_total, k = False, 0.0, j
        exit_day, reason = None, None
        while k < n and k - j < (60 if half_on else 120):
            if l[k] <= stop:  # 손절 (갭 하락이면 시가)
                px = min(o[k], stop) if k > j else stop
                r_total += (0.5 if half else 1.0) * (px - entry) / risk; exit_day, reason = k, "손절"; break
            if half_on and not half and h[k] >= entry + 2 * risk:  # 2R 절반 익절, 손절은 본전으로
                r_total += 0.5 * 2.0; half = True; stop = max(stop, entry)
            if ok(e20[k]) and c[k] < e20[k] and k > j:  # EMA20 종가 이탈 청산
                r_total += (0.5 if half else 1.0) * (c[k] - entry) / risk; exit_day, reason = k, "EMA20 이탈"; break
            k += 1
        if exit_day is None:
            reason = "보유 중(평가)" if k >= n else ("60일 만료" if half_on else "120일 만료")
            k = min(k, n - 1)
            r_total += (0.5 if half else 1.0) * (c[k] - entry) / risk; exit_day = k
        r_total -= COST * entry / risk
        trades.append({"sym": sym, "in": b[j][0], "out": b[exit_day][0], "r": round(r_total, 3), "days": exit_day - j + 1, "why": reason,
                       "ret": round((r_total * risk) / entry * 100, 2), "stop_pct": round(risk / entry * 100, 2), "strong": strong(I, i)})
        i = exit_day + 1
    return trades


def stats(tr):
    if not tr:
        return {"trades": 0}
    rs = [t["r"] for t in tr]; wins = [r for r in rs if r > 0]; loss = [r for r in rs if r <= 0]
    eq, peak, mdd = 1.0, 1.0, 0.0
    for t in sorted(tr, key=lambda x: x["out"]):  # 1회 1% 위험 기준 자산 곡선
        eq *= 1 + 0.01 * t["r"]; peak = max(peak, eq); mdd = min(mdd, eq / peak - 1)
    return {"trades": len(rs), "win_rate": round(len(wins) / len(rs) * 100, 1),
            "avg_win_r": round(sum(wins) / len(wins), 2) if wins else 0, "avg_loss_r": round(sum(loss) / len(loss), 2) if loss else 0,
            "expectancy_r": round(sum(rs) / len(rs), 3),
            "profit_factor": round(sum(wins) / -sum(loss), 2) if loss and sum(loss) < 0 else None,
            "avg_days": round(sum(t["days"] for t in tr) / len(tr), 1),
            "total_r": round(sum(rs), 1), "equity_ret_pct": round((eq - 1) * 100, 1), "mdd_pct": round(mdd * 100, 1),
            "best_r": round(max(rs), 2), "worst_r": round(min(rs), 2),
            "per_year": per_year(tr), **concurrency(tr),
            "pf_1": portfolio(tr, 4, 0.01), "pf_2": portfolio(tr, 4, 0.02), "pf_15": portfolio(tr, 4, 0.015),
            "pf_conv": portfolio(tr, 4, 0.01, conv=0.02), "strong_share_pct": round(sum(1 for t in tr if t.get("strong")) / len(tr) * 100, 1),
            "strong_exp_r": round(sum(t["r"] for t in tr if t.get("strong")) / max(1, sum(1 for t in tr if t.get("strong"))), 3),
            "normal_exp_r": round(sum(t["r"] for t in tr if not t.get("strong")) / max(1, sum(1 for t in tr if not t.get("strong"))), 3)}


def portfolio(tr, slots=4, risk=0.01, cap=0.30, conv=None):
    """실제 계좌처럼: 동시에 최대 slots종목, 종목당 비중 = 위험% ÷ 손절폭(최대 cap), 복리"""
    if not tr:
        return None
    eq, peak, mdd, opn, taken, skip, expo = 1.0, 1.0, 0.0, [], 0, 0, []
    def close_until(d):
        nonlocal eq, peak, mdd, opn
        for x in sorted([x for x in opn if x[0] < d], key=lambda x: x[0]):
            eq += x[1] * x[2] / 100; peak = max(peak, eq); mdd = min(mdd, eq / peak - 1)
        opn = [x for x in opn if x[0] >= d]
    for t in sorted(tr, key=lambda x: x["in"]):
        close_until(t["in"])
        if len(opn) >= slots:
            skip += 1; continue
        rk = conv if (conv and t.get("strong")) else risk  # 확신도 비중: 강한 신호는 conv, 나머지는 risk
        w = min(rk / max(t["stop_pct"] / 100, 1e-4), cap)
        opn.append((t["out"], eq * w, t["ret"])); taken += 1
        expo.append(sum(x[1] for x in opn) / eq)
    close_until("9999")
    yrs = max((dt.date.fromisoformat(max(t["out"] for t in tr)) - dt.date.fromisoformat(min(t["in"] for t in tr))).days / 365.25, 0.1)
    return {"ret_pct": round((eq - 1) * 100, 1), "cagr_pct": round((eq ** (1 / yrs) - 1) * 100, 1), "mdd_pct": round(mdd * 100, 1),
            "taken": taken, "skipped": skip, "avg_invested_pct": round(sum(expo) / len(expo) * 100) if expo else 0}


def per_year(tr):
    y = {}
    for t in tr:
        k = str(t["in"])[:4]; y[k] = y.get(k, 0) + 1
    return dict(sorted(y.items()))


def concurrency(tr):
    """같은 날 동시에 들고 있던 종목 수 (최대 4종목 운용과 비교)"""
    ev = {}
    for t in tr:
        ev[str(t["in"])] = ev.get(str(t["in"]), 0) + 1
        ev[str(t["out"]) + "~"] = ev.get(str(t["out"]) + "~", 0) - 1
    cur = mx = 0; over = 0; last = None; days = {}
    for d in sorted(ev):
        cur += ev[d]; mx = max(mx, cur); days[d[:10]] = cur
    held = list(days.values())
    return {"max_open": mx, "over4_pct": round(sum(1 for x in held if x > 4) / len(held) * 100, 1) if held else 0}


def main(which="bigtech", start=None, end=None, outfile=None, label=None):
    U = UNIVERSES[which]
    yrs = 10 if start else None
    data, grp = {}, {}
    for t, nm, m, g in U["list"]:
        b = load(t, yrs)
        if not b or len(b) < 300:
            print("skip", t); continue
        data[t] = (nm, m, b, indicators(b)); grp[nm] = g
    idx = {}
    for m, it in (("us", "QQQ"), ("kr", "^KS11")):  # 시장 지수: 200일선 위 여부, 3개월 수익률
        bb = load(it, yrs)
        if not bb:
            continue
        cc = [x[4] for x in bb]; s200 = sma(cc, 200)
        idx[m] = {x[0]: (cc[k] > s200[k] if s200[k] else None, cc[k] / cc[k - 63] - 1 if k >= 63 else None) for k, x in enumerate(bb)}
    for t, (nm, m, b, I) in data.items():
        D, last = idx.get(m, {}), (None, None)
        up, r63 = [], []
        for x in b:
            last = D.get(x[0], last); up.append(last[0]); r63.append(last[1])
        I["idx_up"], I["idx_r63"] = up, r63
    first_day = start or (dt.date.today() - dt.timedelta(days=365 * YEARS)).isoformat()
    last_day = end or "9999-12-31"
    vb = load("^VIX", yrs) or []
    vix = {x[0]: x[4] for x in vb}
    def vix_at(d):
        while d not in vix and d > (vb[0][0] if vb else d):
            d = (dt.date.fromisoformat(d) - dt.timedelta(days=1)).isoformat()
        return vix.get(d)
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "period": None, "rules": {
        "진입": "신호가 난 다음 날 시가 (라쉬키는 신호 봉 고가 돌파 시)",
        "손절": "진입가 − 2 ATR, 단 최대 -8%",
        "청산": "2R 도달 시 절반 익절(나머지 손절은 본전으로), 나머지는 EMA20 종가 이탈 시, 최대 60거래일",
        "비용": "왕복 0.1%", "자산 곡선": "거래마다 계좌의 1% 위험(1R=1%)"},
        "universe": [{"sym": t, "name": nm, "market": m, "group": grp[nm]} for t, (nm, m, _, _) in data.items()], "strategies": [], "buyhold": [],
        "key": which, "title": U["title"]}
    all_days = []
    for key, name, desc, sig in STRATS:
        tr_all = []
        for t, (nm, m, b, I) in data.items():
            st = next((i for i, x in enumerate(b) if x[0] >= first_day), len(b))
            st = max(st, 260)
            tr = [x for x in simulate(nm, b, I, sig, key, st) if x["in"] <= last_day]
            for x in tr:
                x["market"] = m; x["group"] = grp[nm]; x["vix"] = vix_at(x["in"])
                k = next((q for q, y in enumerate(b) if y[0] >= x["in"]), None)
                x["idx_up"] = I["idx_up"][k - 1] if k else None
            tr_all += tr
            all_days.append(b[st][0]); all_days.append(min(b[-1][0], last_day))
        s = stats(tr_all)
        s.update({"key": key, "name": name, "desc": desc,
                  "us": stats([x for x in tr_all if x["market"] == "us"]), "kr": stats([x for x in tr_all if x["market"] == "kr"]),
                  "vix_lo": stats([x for x in tr_all if x["vix"] is not None and x["vix"] < 20]),
                  "vix_mid": stats([x for x in tr_all if x["vix"] is not None and 20 <= x["vix"] < 25]),
                  "vix_hi": stats([x for x in tr_all if x["vix"] is not None and x["vix"] >= 25]),
                  "rough": stats([x for x in tr_all if (x["vix"] is not None and x["vix"] >= 20) or x["idx_up"] is False]),
                  "calm": stats([x for x in tr_all if not ((x["vix"] is not None and x["vix"] >= 20) or x["idx_up"] is False)]),
                  "idx_dn": stats([x for x in tr_all if x["idx_up"] is False]),
                  "hot": stats([x for x in tr_all if x["group"] == "hot"]), "faded": stats([x for x in tr_all if x["group"] == "faded"]),
                  "by_symbol": {nm: stats([x for x in tr_all if x["sym"] == nm]) for nm in sorted({x["sym"] for x in tr_all})},
                  "recent": sorted(tr_all, key=lambda x: x["out"], reverse=True)[:8]})
        out["strategies"].append(s)
    for t, (nm, m, b, I) in data.items():
        st = next((i for i, x in enumerate(b) if x[0] >= first_day), 0)
        en = max((i for i, x in enumerate(b) if x[0] <= last_day), default=len(b) - 1)
        a = [I["atr"][i] / b[i][4] * 100 for i in range(st, en + 1) if I["atr"][i]]
        out["buyhold"].append({"name": nm, "market": m, "group": grp[nm], "ret_pct": round((b[en][4] / b[st][4] - 1) * 100, 1),
                               "atr_pct": round(sum(a) / len(a), 2) if a else None})
    out["bench"] = []
    for t, nm in [("QQQ", "나스닥100 (QQQ)"), ("^KS11", "코스피")]:
        bb = load(t, yrs)
        if bb:
            st = next((i for i, x in enumerate(bb) if x[0] >= first_day), 0)
            en = max((i for i, x in enumerate(bb) if x[0] <= last_day), default=len(bb) - 1)
            out["bench"].append({"name": nm, "ret_pct": round((bb[en][4] / bb[st][4] - 1) * 100, 1)})
    ew = [x["ret_pct"] for x in out["buyhold"]]
    if ew:
        out["bench"].append({"name": "대상 종목 똑같이 나눠 보유", "ret_pct": round(sum(ew) / len(ew), 1)})
    out["period"] = f"{min(all_days)} ~ {max(all_days)}" if all_days else None
    out["strategies"].sort(key=lambda s: s.get("expectancy_r", -9), reverse=True)
    if label:
        out["title"] = label
    with open(outfile or U["file"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    for s in out["strategies"]:
        print(s["name"], {k: s.get(k) for k in ("trades", "win_rate", "avg_win_r", "avg_loss_r", "expectancy_r", "profit_factor", "equity_ret_pct", "mdd_pct")})


if __name__ == "__main__":
    for w in (sys.argv[1:] or ["bigtech", "vol"]):
        main(w)
    if not sys.argv[1:]:  # 하락·고변동 구간 스트레스 테스트: 2022년 (나스닥 −33%, 코스피 −25%)
        main("vol", "2022-01-01", "2022-12-31", "backtest_stress_vol.json", "2022 하락장 · 고변동 모멘텀주")
        main("bigtech", "2022-01-01", "2022-12-31", "backtest_stress_big.json", "2022 하락장 · 빅테크")
