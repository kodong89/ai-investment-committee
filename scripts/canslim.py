"""윌리엄 오닐 컵 위드 핸들(컵과 손잡이) 패턴 찾기 + CAN SLIM 점검

패턴 (일봉)
  사전 상승   왼쪽 고점 전 6개월 안에 +30% 이상 오른 상태에서 조정 시작
  컵          왼쪽 고점 → 바닥 → 오른쪽 고점. 길이 7주~1년, 깊이 12~38%, 바닥이 가운데쯤(U자), 오른쪽이 컵 높이 30% 넘게 다시 꺾이지 않음, 오른쪽이 왼쪽 고점의 90~105%까지 회복
  모양        컵 구간을 교과서 U자 곡선과 비교해 차이(RMSE)가 0.13 이하인 것만 (shape_fit)
  손잡이      오른쪽 고점 뒤 1~8주 살짝(2~12%) 흘러내림, 컵 위쪽 40% 안, 거래량은 50일 평균보다 적게
  매수점(피벗) 손잡이 최고가. 종가로 넘고 거래량이 50일 평균의 1.4배 이상이면 돌파, 피벗 +5%까지가 매수 범위
  손절        매수가 −7~8% (오닐 규칙)
"""


def mean(x):
    x = [v for v in x if v is not None]
    return sum(x) / len(x) if x else None


# 기준값 (백테스트에서 바꿔 가며 비교)
FIT_MAX = 0.13       # 교과서 U자와의 차이 상한
PRE_MIN = 1.30       # 사전 상승 배수
RIGHT_MAX = 0.30     # 오른쪽에서 다시 꺾이는 폭 상한(컵 높이 대비)
HANDLE_STRICT = True # 손잡이: 살짝 흘러내림(2% 이상)·거래량 감소·컵 위쪽 40% 필수


def shape_fit(c, iL, r):
    """컵 구간 종가를 0~1로 맞춘 뒤 교과서 U자 곡선(바닥이 둥근 포물선)과의 차이(RMSE). 작을수록 그림과 비슷. 0.08 이하 아주 비슷, 0.13 넘으면 제외"""
    top = max(c[max(0, iL - 2):iL + 3]); seg = c[iL:r + 1]; bot = min(seg); ib = iL + seg.index(bot)
    span = r - iL
    if top <= bot or span < 10 or ib in (iL, r):
        return 9.0
    tb = (ib - iL) / span; yR = (c[r] - bot) / (top - bot)
    best = 9.0
    for pw in (1.5, 2.0):
        e = 0.0
        for k in range(iL, r + 1):
            t = (k - iL) / span; y = (c[k] - bot) / (top - bot)
            ty = ((tb - t) / tb) ** pw if t <= tb else yR * ((t - tb) / (1 - tb)) ** pw
            e += (y - ty) ** 2
        best = min(best, (e / (span + 1)) ** 0.5)
    return best


def handle_ok(cup, piv, hl, hlen, hvol):
    """손잡이: 컵 위쪽 40% 안에서 살짝(2~12%) 흘러내림, 1주 이상이면 거래량은 50일 평균보다 적게"""
    if not hlen:
        return True
    hd = 1 - hl / piv
    if not HANDLE_STRICT:
        return hd <= 0.15 and hl >= cup["bottom"] + 0.5 * (cup["L"] - cup["bottom"])
    if hd > 0.12 or hl < cup["bottom"] + 0.6 * (cup["L"] - cup["bottom"]):
        return False
    if hlen >= 5 and (hd < 0.02 or (hvol is not None and hvol > 1.0)):
        return False
    return True


def _cup_at(h, l, c, r, n):
    """오른쪽 고점 r에 대해 가장 가까운 왼쪽 고점을 찾아 컵 모양을 확인. 맞으면 dict, 아니면 None"""
    if r < 60:
        return None
    running = max(h[r - 34:r])  # 컵 안쪽 최고가 (왼쪽 고점 후보 바로 뒤 ~ 오른쪽 고점 앞)
    for iL in range(r - 35, max(30, r - 260), -1):   # 컵 길이 최소 7주(오닐 기준)
        peak = h[iL] >= max(h[iL - 5:iL]) and h[iL] >= max(h[iL + 1:iL + 6])
        L = h[iL]; inner = running; running = max(running, h[iL])
        if not peak or L < 0.97 * inner:   # 왼쪽 고점 = 컵 안쪽보다 높은(3% 오차) 국지 고점
            continue
        if h[r] > L * 1.05:   # 오른쪽이 더 높으면 더 앞의 높은 고점을 찾음
            continue
        if h[r] < L * 0.90:   # 오른쪽이 아직 덜 올라옴
            return None
        seg = l[iL:r + 1]; bottom = min(seg); ib = iL + seg.index(bottom)
        depth = 1 - bottom / L
        if depth < 0.12:      # 얕으면 더 앞에서 시작한 컵인지 계속 찾음
            continue
        if depth > 0.38:
            return None
        span = r - iL; pos = (ib - iL) / span
        if not (0.15 <= pos <= 0.85):
            return None
        pre = min(c[max(0, iL - 130):iL + 1])
        if pre > L / PRE_MIN:   # 사전 상승 부족
            return None
        # 오른쪽이 꾸준히 올라와야 컵: 바닥 이후 올라오다 컵 높이의 30% 넘게 다시 꺾이면 울퉁불퉁한 바닥(W자 등)이라 제외
        rm, dd = 0.0, 0.0
        for k in range(ib, r + 1):
            rm = max(rm, h[k]); dd = max(dd, rm - l[k])
        if dd > RIGHT_MAX * (L - bottom):
            return None
        low_band = bottom + (L - bottom) / 3
        u = sum(1 for k in range(iL, r + 1) if c[k] <= low_band) / (span + 1)  # 아래 1/3에 머문 시간: 직선 V자 ≈ 0.33, 둥근 U자 ≈ 0.5
        if u < 0.38:
            return None
        fit = shape_fit(c, iL, r)
        if fit > FIT_MAX:   # 교과서 U자 곡선과 모양이 다름
            return None
        return {"iL": iL, "ib": ib, "r": r, "L": L, "bottom": bottom, "depth": depth, "weeks": round(span / 5), "u": u, "pre": L / pre - 1, "fit": fit}
    return None


def find_cup(b, n=None):
    """b = [(날짜, 시가, 고가, 저가, 종가, 거래량)], n = 판단 기준 봉(기본 마지막). 가장 최근 컵·손잡이 1개"""
    h = [x[2] for x in b]; l = [x[3] for x in b]; c = [x[4] for x in b]; v = [x[5] for x in b]
    n = len(b) - 1 if n is None else n
    if n < 200:
        return None
    v50 = mean(v[n - 50:n]) or 0
    best = None
    for r in range(n - 1, n - 41, -1):
        brk = c[n] > h[r]
        m = n - 1 if brk else n
        if r > m or (r < m and max(h[r + 1:m + 1]) > h[r]):
            continue
        cup = _cup_at(h, l, c, r, n)
        if not cup:
            continue
        hlen = m - r
        hl = min(l[r + 1:m + 1]) if hlen else None
        hdepth = 1 - hl / h[r] if hl else 0.0
        hv = (mean(v[r + 1:m + 1]) / v50) if hlen and v50 else None
        if not handle_ok(cup, h[r], hl, hlen, hv):
            continue  # 손잡이가 너무 깊거나, 컵 아래쪽까지 빠지거나, 흘러내림 없이 평평하거나, 거래량이 줄지 않음
        if hlen > 40:
            continue
        cand = dict(cup, pivot=h[r], hlen=hlen, hdepth=hdepth, hl=hl, brk=brk and hlen >= 5,
                    hvol=(mean(v[r + 1:m + 1]) / v50) if hlen and v50 else None, vr=(v[n] / v50) if v50 else None, n=n)
        # 손잡이가 5일 이상인 것 우선, 그중 가장 높은 고점(= 손잡이 시작점, 진짜 오른쪽 고점)
        if best is None or (best["hlen"] < 5 <= hlen) or ((hlen >= 5) == (best["hlen"] >= 5) and h[r] > best["pivot"]):
            best = cand
    return best


def quality(p):
    """패턴 품질 25점"""
    d = p["depth"]
    s = 7 if 0.15 <= d <= 0.33 else 4
    if p["hlen"] >= 5:
        s += 6 if p["hdepth"] <= 0.10 else 3
    if p["hvol"] is not None:
        s += 4 if p["hvol"] < 0.9 else 2 if p["hvol"] < 1.0 else 0
    s += 4 if p["u"] >= 0.5 else 2
    if p["hl"]:
        s += 4 if p["hl"] >= p["bottom"] + 0.67 * (p["L"] - p["bottom"]) else 2
    return s


def status(b, p):
    """오늘 종가 기준 상태. (등급, 문구) 등급 0=오늘 돌파 1=돌파 후 매수 범위 2=돌파 임박 3=손잡이 완성 4=손잡이 만드는 중 9=제외"""
    c = b[-1][4]; piv = p["pivot"]
    if p.get("after"):
        k = p["after"]
        if c < piv * 0.93:
            return 9, "돌파 실패 (피벗 −7% 아래)"
        if c > piv * 1.05:
            return 9, f"돌파 {k}일째 · 매수 범위(+5%) 넘음"
        if c < piv:   # 돌파 뒤 다시 피벗 아래 = 힘이 약함, 다시 넘는지 확인
            return 2, f"{k}일 전 돌파 후 피벗 아래로 밀림 ({(c / piv - 1) * 100:+.1f}%) · 다시 넘는지 확인"
        return 1, f"{k}일 전 돌파 · 아직 매수 범위 (피벗 {(c / piv - 1) * 100:+.1f}%)"
    if p["brk"]:
        if c > piv * 1.05:
            return 9, "오늘 돌파했지만 피벗 +5% 넘음 (추격 금지)"
        if (p["vr"] or 0) >= 1.4:
            return 0, f"오늘 돌파 · 거래량 {p['vr']:.1f}배"
        return 2, f"피벗 위 마감했지만 거래량 {p['vr'] or 0:.1f}배 (1.4배 미만 · 확인 필요)"
    gap = piv / c - 1
    if p["hlen"] >= 5:
        return (2, f"돌파 임박 · 피벗까지 +{gap * 100:.1f}%") if gap <= 0.05 else (3, f"손잡이 완성 · 피벗까지 +{gap * 100:.1f}%")
    # 손잡이가 아직 없거나 짧음: 매수점은 지금까지 오른쪽 고점(앞으로 손잡이 최고가가 될 자리)
    p["pivot"] = max(piv, b[-1][2]); lip = c / p["L"] * 100
    if p["hlen"] == 0:
        return 4, f"컵 오른쪽 고점 만드는 중 (왼쪽 고점의 {lip:.0f}%) · 손잡이 아직 없음"
    return 4, f"손잡이 만드는 중 ({p['hlen']}일째) · 1주 이상 쉬어야 완성"


def scan(b):
    """오늘 기준 패턴 + 최근 5일 안에 돌파한 패턴. 없으면 None"""
    n = len(b) - 1
    p = find_cup(b, n)
    if not (p and p["brk"]):
        for k in range(1, 6):
            q = find_cup(b, n - k)
            if q and q["brk"] and all(b[j][4] >= q["pivot"] * 0.93 for j in range(n - k + 1, n + 1)):
                q["after"] = k; q["vr_brk"] = q["vr"]; p = q
                break
    if not p:
        return None
    g, txt = status(b, p)
    p["grade"], p["state"] = g, txt
    return p


def spark(b, p, pts=90):
    """컵 시작 약간 앞부터 오늘까지 종가(최대 pts개) + 왼쪽 고점·바닥·오른쪽 고점 위치"""
    s = max(0, p["iL"] - 15); c = [x[4] for x in b[s:]]
    step = max(1, -(-len(c) // pts))
    pos = lambda i: round((i - s) / step)
    return {"c": [round(v, 4) for v in c[::step]], "iL": pos(p["iL"]), "ib": pos(p["ib"]), "r": pos(p["r"]), "pivot": round(p["pivot"], 4)}
