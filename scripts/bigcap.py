"""시가총액 상위 20 (미국·한국 따로) 매수 점검

대형주는 컵 위드 핸들 같은 패턴이 잘 안 나와서, 내 매매법(슈퍼트렌드) + 실적 + 가격 + 애널리스트로 판정
  추세 25   슈퍼트렌드(ATR10×3.5) 녹색 10 · 200일선 위이고 EMA50 > EMA200 10 · 3개월 수익률이 지수보다 높음 5
  타점 25   ① 눌림 ② 돌파 ③ 전환 중 하나 25 / 녹색인데 타점 대기 10 / 빨강 0   (종목 분석의 '내 매매법 판정'과 같은 규칙)
  실적 20   최근 분기 이익 전년 대비 +20% 이상 20 · +10% 14 · 플러스 8
  가격 15   PEG(예상 PER ÷ 예상 이익 성장률, 성장률 2~100%일 때만) 1 미만 15 · 1.5 미만 10 · 2.5 미만 5 / 못 쓰면 예상 PER 12 미만 10 · 20 미만 5
  목표가 15 애널리스트 평균 목표가까지 +20% 이상 15 · +10% 10 · 플러스 5
판정: 슈퍼트렌드 빨강 → 매수 금지 / 타점 + 60점 이상 + 상승장 → 매수 타점 / 녹색 + 60점 이상 → 좋은 종목·타점 대기 / 나머지 관망
"""
import time
import yfinance as yf
import backtest as B

US_CAND = ["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "META", "AVGO", "TSLA", "BRK-B", "LLY", "JPM", "WMT", "V", "ORCL", "MA", "XOM", "NFLX",
           "COST", "JNJ", "PLTR", "HD", "ABBV", "BAC", "PG", "AMD", "UNH", "KO", "GE", "CSCO", "CVX", "WFC", "MU", "IBM", "CRM", "MS", "GS",
           "AXP", "PM", "LRCX", "AMAT", "INTC", "CAT", "TMUS", "MRK", "APP", "ISRG", "LIN", "PEP", "KLAC", "ANET"]


def supertrend(h, l, c, n=10, m=3.5):
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, len(c))]
    atr = B.rma(tr, n); line = [None] * len(c); trend = [None] * len(c)
    up1 = dn1 = None; t = 1
    for i in range(len(c)):
        if atr[i] is None:
            continue
        src = (h[i] + l[i]) / 2; up = src - m * atr[i]; dn = src + m * atr[i]
        pu = up if up1 is None else up1; pd = dn if dn1 is None else dn1
        if i > 0 and c[i - 1] > pu:
            up = max(up, pu)
        if i > 0 and c[i - 1] < pd:
            dn = min(dn, pd)
        t = 1 if t == -1 and c[i] > pd else -1 if t == 1 and c[i] < pu else t
        trend[i] = t; line[i] = up if t == 1 else dn; up1, dn1 = up, dn
    return line, trend


def resistance(h, l, c, atr, i, look=300, k=3):
    """현재가 위 가장 가까운 저항: 실제로 0.7 ATR 이상 밀린 고점(좌우 3봉) 중 가장 낮은 것. 구간 아래쪽 끝 = max(시가,종가) 대신 고점의 97% 근사"""
    best = None
    for j in range(max(k, i - look), i - k + 1):
        if not atr[j] or h[j] <= c[i]:
            continue
        if h[j] < max(h[j - k:j + k + 1]):
            continue
        if h[j] - min(l[j + 1:j + 1 + k]) < 0.7 * atr[j]:
            continue
        if best is None or h[j] < best:
            best = h[j]
    return best


def st_check(b):
    I = B.indicators(b); h, l, c = I["h"], I["l"], I["c"]; i = len(c) - 1
    line, trend = supertrend(h, l, c)
    atr = I["atr"][i]; green = trend[i] == 1
    days = 0
    for k in range(i, 0, -1):
        if trend[k] != trend[i]:
            break
        days += 1
    e10, e20, e50, e200, adx = I["e10"][i], I["e20"][i], I["e50"][i], I["e200"][i], I["adx"][i]
    ribbon = e10 > e20 > e50 > e200
    cci, cciP = I["cci"][i], I["cci"][i - 1]
    v20 = sum(I["v"][i - 20:i]) / 20; vr = I["v"][i] / v20 if v20 else None
    dist = (c[i] - line[i]) / atr if atr else None
    near = min(l[i - 2:i + 1]) <= e20 + 0.5 * atr or (dist is not None and dist <= 2)
    dipmin = min(I["cci"][i - 4:i]); dipped = -250 <= dipmin <= 0
    turn_up = cci > cciP and cciP <= 30
    res = resistance(h, l, c, I["atr"], i)
    prev_res = resistance(h, l, c, I["atr"], i - 1)
    ent = []
    if green and near and dipped and turn_up:
        ent.append("눌림")
    if green and cci > 100 and prev_res and c[i - 1] <= prev_res < c[i] and (vr or 0) >= 1.2:
        ent.append("돌파")
    if green and days <= 2 and ribbon and adx > 20:
        ent.append("전환")
    wait = None
    if not green:
        wait = f"빨강 · 종가가 {line[i]:,.2f} 위로 올라 녹색이 되면 재검토"
    elif not ent:
        wait = "① 눌림 진행 중 · CCI가 다시 고개 드는 날" if near and dipped else "① EMA20 근처까지 눌리면" if not near else "① CCI가 0 아래로 빠졌다 오를 때"
        if res:
            wait += f" / ② {res:,.2f} 종가 돌파 시"
    # 손절: 선이 ATR 2.5배 안이면 슈퍼트렌드 선, 멀면 최근 10일 저점·EMA20 중 ATR 1~2.2배 거리
    stop, why = None, None
    if green:
        if dist <= 2.5:
            stop, why = line[i], "슈퍼트렌드 선"
        else:
            cand = sorted([(v, n) for v, n in ((min(l[i - 9:i + 1]), "최근 10일 저점"), (e20, "EMA20")) if atr <= c[i] - v <= 2.2 * atr], reverse=True)
            stop, why = cand[0] if cand else (c[i] - 2 * atr, "ATR 2배")
    rr = None
    if stop and res:
        rr = (res - c[i]) / (c[i] - stop)
    return {"green": green, "days": days, "line": round(line[i], 2), "dist": None if dist is None else round(dist, 1), "entries": ent, "wait": wait,
            "above200": c[i] > I["s200"][i] and e50 > e200, "ribbon": ribbon, "adx": round(adx or 0), "cci": round(cci or 0),
            "stop": None if stop is None else round(stop, 2), "stop_why": why, "res": None if res is None else round(res, 2), "rr": None if rr is None else round(rr, 1),
            "r3": c[i] / c[i - 63] - 1}


def us_caps():
    caps = {}
    for t in US_CAND:
        try:
            caps[t] = float(yf.Ticker(t).fast_info["marketCap"])
        except Exception:
            pass
        time.sleep(0.1)
    return caps


def score(st, f, idx_r3):
    p = {"추세": (10 if st["green"] else 0) + (10 if st["above200"] else 0) + (5 if idx_r3 is not None and st["r3"] > idx_r3 else 0),
         "타점": 25 if st["entries"] else 10 if st["green"] else 0}
    g = f.get("c_eps")
    p["실적"] = 6 if g is None else 20 if g >= 0.2 else 14 if g >= 0.1 else 8 if g > 0 else 0
    peg = f.get("peg")
    fpe = f.get("fpe")
    if peg is None:   # PEG를 못 쓰면 예상 PER만으로 (적자·성장률 이상치)
        p["가격"] = 0 if not fpe or fpe <= 0 else 10 if fpe < 12 else 5 if fpe < 20 else 0
    else:
        p["가격"] = 15 if peg < 1 else 10 if peg < 1.5 else 5 if peg < 2.5 else 0
    up = f.get("upside")
    p["목표가"] = 5 if up is None else 15 if up >= 0.2 else 10 if up >= 0.1 else 5 if up > 0 else 0
    return p
