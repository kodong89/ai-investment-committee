"""장대양봉 후 눌림 (그림 모양): 거래량 실린 장대양봉으로 급등 → 며칠 거래량 줄며 눌림 → 올라오는 이동평균선(10일·20일)에 닿고 반등 양봉

  장대양봉   3~12일 전. 하루 +6% 이상, 몸통이 ATR 1.5배 이상, 거래량 50일 평균 2배 이상, 종가가 그날 위쪽 30% 안
  눌림       급등 뒤 고점에서 4~25% 조정, 장대양봉 시가 아래로는 안 빠짐, 눌리는 동안 거래량은 장대양봉 날의 60% 이하
  이평선     20일선이 올라가는 중, 최근 3일 안에 10일선이나 20일선에 닿음(2% 이내), 그 아래로 1% 넘게 종가 마감한 날 없음
  타점       오늘 양봉(종가 > 시가, 종가 > 어제 종가) = 반등 첫날 매수. 아직 음봉이면 '반등 대기'
  손절       눌림 최저가 −1%   목표  직전 고점(급등 뒤 최고가)
"""


def sma(x, n):
    out = [None] * len(x); s = 0.0
    for i, v in enumerate(x):
        s += v
        if i >= n:
            s -= x[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def ema(x, n):
    out = [None] * len(x); k = 2 / (n + 1); e = None
    for i, v in enumerate(x):
        e = v if e is None else v * k + e * (1 - k)
        out[i] = e if i >= n - 1 else None
    return out


def atr14(h, l, c):
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, len(c))]
    out = [None] * len(c); a = None
    for i, t in enumerate(tr):
        if i < 14:
            continue
        a = sum(tr[1:15]) / 14 if a is None else (a * 13 + t) / 14
        out[i] = a
    return out


def prep(o, h, l, c, v):
    return {"o": o, "h": h, "l": l, "c": c, "v": v, "m10": ema(c, 10), "m20": sma(c, 20), "v50": sma(v, 50), "atr": atr14(h, l, c)}


def detect(A, n, kr=False):
    o, h, l, c, v, m10, m20, v50, atr = A["o"], A["h"], A["l"], A["c"], A["v"], A["m10"], A["m20"], A["v50"], A["atr"]
    if n < 70 or not m20[n] or not m20[n - 5] or m20[n] <= m20[n - 5]:
        return None
    gmin = 0.08 if kr else 0.06
    for s in range(n - 3, n - 13, -1):
        if not atr[s - 1] or not v50[s - 1]:
            continue
        if c[s] / c[s - 1] - 1 < gmin or c[s] - o[s] < 1.5 * atr[s - 1] or v[s] < 2 * v50[s - 1]:
            continue
        if h[s] > l[s] and c[s] < l[s] + 0.7 * (h[s] - l[s]):
            continue
        # 급등 뒤 고점(장대양봉 날 포함 이후 최고가). 고점 이후 최소 2일 눌림
        seg = h[s:n]; p = s + seg.index(max(seg))
        if n - p < 2:
            return None
        lo = min(l[p + 1:n + 1]); depth = 1 - lo / h[p]
        if not (0.04 <= depth <= 0.25) or lo < o[s]:
            return None
        pv = sum(v[p + 1:n]) / max(1, n - 1 - p) if n - 1 > p else v[n]
        if pv > 0.6 * v[s]:
            return None
        # 이평선 닿음 + 그 아래로 크게 마감하지 않음
        touch = None
        for k in range(n - 2, n + 1):
            for nm, m in (("10일선", m10), ("20일선", m20)):
                if m[k] and l[k] <= m[k] * 1.02:
                    touch = touch or nm
        if not touch:
            return None
        if any(c[k] < m20[k] * 0.99 for k in range(p + 1, n + 1)):
            return None
        bounce = c[n] > o[n] and c[n] > c[n - 1]
        stop = lo * 0.99
        return {"s": s, "p": p, "gain": c[s] / c[s - 1] - 1, "svr": v[s] / v50[s - 1], "peak": h[p], "low": lo, "depth": depth, "pvr": pv / v[s],
                "ma": touch, "bounce": bounce, "stop": stop, "rr": (h[p] - c[n]) / (c[n] - stop) if c[n] > stop else None, "days": n - s}
    return None
