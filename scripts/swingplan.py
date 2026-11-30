"""스윙 진입 계획 엔진 — 실제 운영(screener.py)과 백테스트(plan_backtest.py)가 같은 코드를 씀

패턴 3종 (일봉 종가 기준 감지)
  돌파     20일 박스(폭 15% 이내) 상단 3% 아래에서 대기 → 종가가 박스 상단 위 + 거래량 1.2배
  눌림     EMA10>20>50 상승추세에서 EMA20 근처까지 조정, 거래량 감소, CCI 식음 → 종가가 신호봉 고가 위
  상승초기 CCI 0선 회복(또는 급반전) + EMA10 회복·상승 + 저점 상승 + 거래량 회복 → 종가가 신호봉 고가 위
공통 전제: 종가 > EMA200 (백테스트상 추세 위에서만 유리), 손절폭 10% 이내, 손익비 기준(돌파·눌림 1.5, 상승초기 1.3)

계획(처음 만든 값을 바꾸지 않음)
  trigger  진입 트리거 가격 (종가가 이 위)
  max_buy  최대 허용 매수가 (넘으면 추격 금지 → MISSED)
  stop     손절가 (종가가 이 아래면 계획 취소, 진입 후엔 장중 이탈 시 청산)
  target   1차 목표(위쪽 첫 저항, 너무 멀면 3R) — 손익비 계산용
  valid    유효기간(거래일)
상태
  WAIT     정해진 조건 대기          ENTRY    지금 1차 진입 가능(다음 거래일 최대 허용가 이내)
  MISSED   이번 기회 놓침(허용가 초과)  CANCELLED 계획 취소(손절가 이탈·추세 훼손·기간 만료)
  HOLD     모의 진입 중(성적 추적)      CLOSED   모의 청산(손절 또는 EMA20 종가 이탈)
"""

RR_MIN = {"돌파": 1.5, "눌림": 1.5, "상승초기": 1.3}
VALID = {"돌파": 10, "눌림": 7, "상승초기": 7}
MAX_RISK = 0.10
BRK_MAX_ATR = 1.0   # 돌파 최대 허용가 = 박스 상단 + 1 ATR (최대 +6%) — 0.5 ATR보다 두 종목군 모두에서 좋았음(사전 비교)
BRK_MAX_PCT = 1.06
VERIFIED = {"돌파"}  # 10년 백테스트에서 처음 보는 종목까지 플러스였던 패턴만 "지금 진입" 후보로


def ok(*xs):
    return all(x is not None for x in xs)


def levels_above(h, n, price, atr, look=250, k=5):
    """1년 안의 주요 고점(좌우 k봉보다 높은 봉) 중 price 위, ATR 반 개 안쪽은 하나로"""
    raw = sorted({h[i] for i in range(max(k, n - look), n - k + 1) if h[i] == max(h[i - k:i + k + 1]) and h[i] > price})
    out = []
    for v in raw:
        if not out or v - out[-1] > 0.5 * atr:
            out.append(v)
    return out


def make_target(I, n, trigger, stop, atr):
    risk = trigger - stop
    lv = [v for v in levels_above(I["h"], n, trigger + 0.5 * atr, atr)]
    if lv and lv[0] <= trigger + 3 * risk:
        return lv[0], False
    return trigger + 3 * risk, not lv  # 저항 없음(신고가권) 또는 너무 멂 → 3R


def detect(I, n):
    """n일 종가 기준 새 계획 후보. 없으면 None"""
    o, h, l, c, v = I["o"], I["h"], I["l"], I["c"], I["v"]
    e10, e20, e50, e200, cci, atr, v20 = I["e10"], I["e20"], I["e50"], I["e200"], I["cci"], I["atr"], I["v20"]
    if n < 260 or not ok(e10[n], e20[n], e50[n], e200[n], cci[n], cci[n - 1], cci[n - 3], atr[n], v20[n]) or c[n] <= e200[n]:
        return None
    A = atr[n]
    cands = []
    # ① 돌파: 직전 20일 박스(오늘 제외), 폭 15% 이내, 오늘 종가가 상단 3% 아래~상단 사이
    top, bot = max(h[n - 20:n]), min(l[n - 20:n])
    if (top - bot) / top <= 0.15 and top * 0.97 <= c[n] <= top and e20[n] > e50[n] and c[n] > e50[n]:
        trig = top; mx = min(top + BRK_MAX_ATR * A, top * BRK_MAX_PCT); st = max(bot, top - 2 * A)
        cands.append(("돌파", trig, mx, st, f"박스 상단 {trig:.2f} 종가 돌파 + 거래량 20일 평균 1.2배"))
    # ② 눌림: 상승추세, 최근 3일 저가가 EMA20 1% 안, 거래량 감소, CCI 0 이하로 식음
    if (e10[n] > e20[n] > e50[n] and c[n] > e50[n] and min(l[n - 2:n + 1]) <= e20[n] * 1.01
            and sum(v[n - 4:n + 1]) / 5 < v20[n] and min(cci[n - 2:n + 1]) <= 0 and c[n - 63] and c[n] > c[n - 63]):
        trig = h[n]; mx = trig + 0.5 * A; st = min(l[n - 4:n + 1]) - 0.2 * A
        cands.append(("눌림", trig, mx, st, f"신호봉 고가 {trig:.2f} 종가 돌파"))
    # ③ 상승초기: CCI 0선 회복 또는 3일 새 150 넘게 급반전, EMA10 위·상승, 저점 상승, 거래량 회복, 과열 아님
    turn = (cci[n - 1] < 0 <= cci[n]) or (cci[n] > 0 and cci[n] - cci[n - 3] > 150)
    if (turn and c[n] > e10[n] and e10[n] > e10[n - 1] and min(l[n - 5:n + 1]) > min(l[n - 15:n - 5])
            and v[n] >= v20[n] and c[n] <= e20[n] + 1.5 * A):
        trig = h[n]; mx = trig + 0.5 * A; st = min(l[n - 5:n + 1]) - 0.2 * A
        cands.append(("상승초기", trig, mx, st, f"신호봉 고가 {trig:.2f} 종가 돌파"))
    for pat, trig, mx, st, how in cands:  # 우선순위: 돌파 > 눌림 > 상승초기
        risk = trig - st
        if risk <= 0 or risk / trig > MAX_RISK:
            continue  # 손절이 너무 멀면 계획을 만들지 않음 (손절을 억지로 좁히지 않음)
        tgt, blue = make_target(I, n, trig, st, A)
        rr = (tgt - trig) / risk
        if rr < RR_MIN[pat]:
            continue
        return {"pattern": pat, "trigger": round(trig, 4), "max_buy": round(mx, 4), "stop": round(st, 4), "target": round(tgt, 4),
                "rr": round(rr, 2), "blue_sky": blue, "how": how, "valid": VALID[pat], "atr": round(A, 4),
                "cancel": f"종가가 손절가 {st:.2f} 아래" + (" 또는 EMA50 아래" if pat != "상승초기" else "") + f" · {VALID[pat]}거래일 안에 미발생"}
    return None


def step(p, I, k, regime_ok=True, earn_soon=False, cost=0.0):
    """k일 종가로 계획 상태를 한 단계 진행. p를 직접 고치고 이벤트 문자열(또는 None)을 돌려줌"""
    o, h, l, c, v, e20, e50, v20 = I["o"], I["h"], I["l"], I["c"], I["v"], I["e20"], I["e50"], I["v20"]
    s = p["status"]
    if s == "WAIT":
        p["age"] = p.get("age", 0) + 1
        if c[k] < p["stop"] or (p["pattern"] != "상승초기" and ok(e50[k]) and c[k] < e50[k]):
            p["status"] = "CANCELLED"; p["why"] = "손절가 이탈" if c[k] < p["stop"] else "EMA50 아래로 추세 훼손"; return "cancel"
        trig_ok = c[k] > p["trigger"] and (p["pattern"] != "돌파" or (ok(v20[k]) and v[k] >= 1.2 * v20[k]))
        if c[k] > p["max_buy"]:
            p["status"] = "MISSED"; p["why"] = f"종가 {c[k]:.2f}가 최대 허용가 {p['max_buy']:.2f} 초과 · 추격 금지"; return "missed"
        if trig_ok and regime_ok and not earn_soon:
            p["status"] = "ENTRY"; p["why"] = "진입 조건 충족 · 다음 거래일 최대 허용가 이내에서 1차 진입"; return "entry"
        if trig_ok:
            p["note"] = "가격 조건 충족 · " + ("시장 국면(지수 200일선 아래) 대기" if not regime_ok else "실적 발표 임박 대기")
        if p["age"] >= p["valid"]:
            p["status"] = "CANCELLED"; p["why"] = f"{p['valid']}거래일 안에 진입 조건 미발생"; return "cancel"
        return None
    if s == "ENTRY":  # 다음 거래일 체결 판정 (모의)
        if o[k] <= p["max_buy"]:
            px = o[k]
        elif l[k] <= p["max_buy"]:
            px = p["max_buy"]
        else:
            p["status"] = "MISSED"; p["why"] = f"시가 {o[k]:.2f}가 최대 허용가 초과(갭 상승) · 추격 금지"; return "missed"
        p.update({"status": "HOLD", "entry": round(px, 4), "held": 0})
        if l[k] <= p["stop"]:
            return _close(p, min(o[k], p["stop"]) if o[k] < p["stop"] else p["stop"], "손절", cost)
        return "enter"
    if s == "HOLD":
        p["held"] = p.get("held", 0) + 1
        if l[k] <= p["stop"]:
            return _close(p, min(o[k], p["stop"]), "손절", cost)
        if ok(e20[k]) and c[k] < e20[k]:
            return _close(p, c[k], "EMA20 종가 이탈", cost)
        if p["held"] >= 60:
            return _close(p, c[k], "60일 보유", cost)
    return None


def _close(p, px, why, cost=0.0):
    risk = p["entry"] - p["stop"]
    p.update({"status": "CLOSED", "exit": round(px, 4), "why": why,
              "r": round((px - p["entry"]) / risk - cost * p["entry"] / risk, 3) if risk > 0 else 0,
              "ret": round((px / p["entry"] - 1) * 100, 2)})
    return "close"
