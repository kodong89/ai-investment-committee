"""종목 찾기 (한국·미국 따로, 스윙·중장기 두 가지 모드)

대상: 미국 S&P500 + 나스닥100, 한국 코스피 시총 상위 200 + 코스닥 상위 150 (ETF·우선주·스팩 제외)

[스윙] 수급·촉매·손익비 비중↑  (1차 조건: 거래대금, 200일선 위·50>200, ATR 2.5~10%, 6개월 +, 지수보다 강함, 고점 -25% 이내)
  모멘텀 15 · 추세/신고가 10 · 수급 20 · 촉매 15 · 손익비 20 · 변동성 5 · 재무 15 = 100
[중장기] 밸류에이션·업황 사이클 비중↑  (1차 조건: 거래대금, 6개월 -20% 이상, 고점 -40% 이내, 흑자)
  밸류 25 · 업황 25 · 재무 25 · 추세 15 · 수급 10 = 100

수급   한국: 기관+외국인 20일 순매수 ÷ 20일 거래량, 5일 방향 (네이버) + 상승일/하락일 거래량 비율
       미국: 상승일/하락일 거래량 비율(50일), 최근 5일 거래량 증가 (기관 일별 매매는 무료 자료가 없어 거래량으로 대신)
촉매   실적 발표 4~45일 남음(+) / 3일 이내(위험), 애널리스트 목표가 상승 여력, 투자의견 매수
손익비 진입=현재가, 손절=max(현재가-2ATR, -8%), 목표=현재가+1ATR보다 위의 첫 저항(1년 스윙 고점), 저항 없으면 신고가권
밸류   미국: PEG·선행 PER·EV/EBITDA, 한국: PER·PBR, 공통: 목표가 여력
업황   같은 업종(미국 GICS 세부업종/섹터, 한국 네이버 업종)의 200일선 위 종목 비율과 40일 전 대비 변화, 업종 3개월 수익률
결과: screener.json
"""
import sys, re, io, json, time, statistics as st, datetime as dt
import requests, pandas as pd
import yfinance as yf
sys.path.insert(0, "scripts")
import backtest as B

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
TOP_N, FUND_N = 15, 40
NOT_STOCK = re.compile(r"(KODEX|TIGER|KBSTAR|RISE|ARIRANG|HANARO|KOSEF|ACE |SOL |PLUS |TIMEFOLIO|ETN|스팩|우$|우B$|우C$|\(전환\))")


def num(s):
    s = re.sub(r"<[^>]+>", "", str(s or "")); s = re.sub(r"[^\d.\-]", "", s)
    try:
        return float(s)
    except ValueError:
        return None


def get(url, enc=None):
    for _ in range(2):
        try:
            r = requests.get(url, headers=UA, timeout=20)
            return r.content.decode(enc, "replace") if enc else r.text
        except Exception:
            time.sleep(1)
    return ""


# ── 대상 종목·업종 ────────────────────────────────────
def us_universe():
    out = {}
    try:
        t = pd.read_html(io.StringIO(get("https://en.wikipedia.org/wiki/List_of_S%26P_500_companies")))[0]
        for _, r in t.iterrows():
            out[str(r["Symbol"]).replace(".", "-")] = {"name": str(r["Security"]), "sector": str(r.get("GICS Sector", "")), "sub": str(r.get("GICS Sub-Industry", ""))}
    except Exception as e:
        print("S&P500 목록 실패", e)
    try:
        for t in pd.read_html(io.StringIO(get("https://en.wikipedia.org/wiki/Nasdaq-100"))):
            cols = {str(c).lower(): c for c in t.columns}
            tk = cols.get("ticker") or cols.get("symbol")
            if tk is not None and len(t) > 90:
                for _, r in t.iterrows():
                    s = str(r[tk]).replace(".", "-")
                    out.setdefault(s, {"name": str(r.get(cols.get("company", tk), s)), "sector": str(r.get(cols.get("gics sector", tk), "")),
                                       "sub": str(r.get(cols.get("gics sub-industry", tk), ""))})
                break
    except Exception as e:
        print("나스닥100 목록 실패", e)
    if len(out) < 100:
        for t, nm, m, g in B.UNIVERSES["vol"]["list"] + B.UNIVERSES["bigtech"]["list"]:
            if m == "us":
                out.setdefault(t, {"name": t, "sector": "", "sub": ""})
    return out


NM = "https://m.stock.naver.com/api"


def jget(url):
    for _ in range(2):
        try:
            return requests.get(url, headers=UA, timeout=20).json()
        except Exception:
            time.sleep(1)
    return {}


def kr_universe():
    """네이버 모바일 API: 시가총액 상위(코스피 200, 코스닥 150) + 업종(79개)"""
    out = {}
    for mk, suf, take in (("KOSPI", ".KS", 200), ("KOSDAQ", ".KQ", 150)):
        got = 0
        for p in (1, 2, 3):
            for it in jget(f"{NM}/stocks/marketValue/{mk}?page={p}&pageSize=100").get("stocks", []):
                code, name = it.get("itemCode"), it.get("stockName", "")
                if got >= take or not code or NOT_STOCK.search(name) or it.get("stockEndType") not in (None, "stock"):
                    continue
                out[code + suf] = {"name": name, "code": code, "sector": ""}; got += 1
    code2t = {v["code"]: k for k, v in out.items()}
    groups = jget(f"{NM}/stocks/industry?page=1&pageSize=100").get("groups", [])
    for g in groups:
        for p in range(1, 5):
            L = jget(f"{NM}/stocks/industry/{g['no']}?page={p}&pageSize=100").get("stocks", [])
            for it in L:
                t = code2t.get(it.get("itemCode"))
                if t:
                    out[t]["sector"] = g["name"]
            if len(L) < 100:
                break
            time.sleep(0.1)
    print("한국 종목", len(out), "업종", len(groups), "업종 매칭", sum(1 for v in out.values() if v["sector"]))
    if len(out) < 50:
        for t, nm, m, g in B.UNIVERSES["vol"]["list"] + B.UNIVERSES["bigtech"]["list"]:
            if m == "kr":
                out.setdefault(t, {"name": nm, "code": t[:6], "sector": ""})
    return out


def download(tickers):
    rows = {}
    for i in range(0, len(tickers), 150):
        chunk = tickers[i:i + 150]
        try:
            df = yf.download(chunk, period="2y", interval="1d", group_by="ticker", auto_adjust=True, progress=False, threads=True)
        except Exception as e:
            print("download 실패", e); continue
        for t in chunk:
            try:
                d = (df[t] if len(chunk) > 1 else df).dropna(subset=["Close"])
                if len(d) >= 260:
                    rows[t] = [(ix.strftime("%Y-%m-%d"), float(r.Open), float(r.High), float(r.Low), float(r.Close), float(r.Volume or 0)) for ix, r in d.iterrows()]
            except Exception:
                pass
    return rows


def ret(c, k):
    return c[-1] / c[-1 - k] - 1 if len(c) > k and c[-1 - k] else None


# ── 기술적 계산 ───────────────────────────────────────
def tech(t, b, idx_r63):
    I = B.indicators(b); c, h, l, v = I["c"], I["h"], I["l"], I["v"]; n = len(c) - 1
    s50, s200, atr = I["s50"][n], I["s200"][n], I["atr"][n]
    if not B.ok(s50, s200, atr):
        return None
    e10, e20, e50, cci = I["e10"][n], I["e20"][n], I["e50"][n], I["cci"][n]
    r63, r126 = ret(c, 63), ret(c, 126)
    hi52 = max(h[-252:]); hi20 = max(h[n - 20:n])
    s200p = I["s200"][n - 40]
    # 수급(거래량): 50일 상승일/하락일 거래량 비율, 최근 5일 거래량 ÷ 50일 평균
    up = sum(v[k] for k in range(n - 49, n + 1) if c[k] > c[k - 1]); dn = sum(v[k] for k in range(n - 49, n + 1) if c[k] < c[k - 1])
    ud = up / dn if dn else None
    rv5 = (sum(v[n - 4:n + 1]) / 5) / (sum(v[n - 49:n + 1]) / 50) if sum(v[n - 49:n + 1]) else None
    # 손익비: 손절 = max(현재가-2ATR, -8%), 목표 = 현재가+1ATR 위 첫 저항(1년 5봉 스윙 고점)
    px = c[n]; stop = max(px - 2 * atr, px * 0.92); risk = px - stop
    piv = sorted({round(h[k], 4) for k in range(max(5, n - 250), n - 4) if h[k] == max(h[k - 5:k + 6]) and h[k] > px + atr})
    target, blue = (piv[0], False) if piv else (px + 3 * atr, True)
    rr = (target - px) / risk if risk > 0 else None
    vr = v[n] / I["v20"][n] if B.ok(I["v20"][n]) and I["v20"][n] else None
    if B.sig_mine_combo(I, n):
        state, sk = "진입 신호 · 내 매매법 조건 전부 충족", 0
    elif px > hi20 and vr and vr >= 1.2 and px > e20:
        state, sk = f"진입 신호 · 20일 고점 돌파 + 거래량 {vr:.1f}배", 0
    elif px > hi20:
        state, sk = f"돌파 중 · 거래량 부족 ({vr:.1f}배)" if vr else "돌파 중", 1
    elif B.ok(cci) and cci < -100 and px > e50:
        state, sk = "눌림 (CCI -100 아래, 반등 대기)", 2
    else:
        state, sk = f"돌파 대기 · 20일 고점까지 +{(hi20 / px - 1) * 100:.1f}%", 3
    return {"ticker": t, "price": round(px, 2), "date": b[-1][0], "atr_pct": round(atr / px * 100, 2),
            "r63": None if r63 is None else round(r63 * 100, 1), "r126": None if r126 is None else round(r126 * 100, 1),
            "rs63": None if r63 is None or idx_r63 is None else round((r63 - idx_r63) * 100, 1),
            "from_high": round((px / hi52 - 1) * 100, 1), "value20": sum(c[k] * v[k] for k in range(n - 19, n + 1)) / 20,
            "above200": px > s200, "s50_over_200": s50 > s200, "above200_prev": B.ok(s200p) and c[n - 40] > s200p,
            "ribbon": B.ok(e10, e20, e50) and e10 > e20 > e50, "above_e20": px > e20, "ud": None if ud is None else round(ud, 2),
            "rv5": None if rv5 is None else round(rv5, 2), "stop": round(stop, 2), "target": round(target, 2), "rr": None if rr is None else round(rr, 2),
            "blue_sky": blue, "state": state, "state_rank": sk, "signal": sk == 0, "vol_ratio": None if vr is None else round(vr, 2), "ema20": round(e20, 2)}


def cycle_map(rows, key):
    """업종별 업황: 200일선 위 비율(지금, 40일 전), 3개월 수익률 중앙값"""
    g = {}
    for x in rows:
        k = x.get(key) or ""
        if k:
            g.setdefault(k, []).append(x)
    out = {}
    for k, L in g.items():
        if len(L) < 3:
            continue
        b_now = sum(x["above200"] for x in L) / len(L); b_prev = sum(x["above200_prev"] for x in L) / len(L)
        med = st.median(x["r63"] for x in L if x["r63"] is not None)
        d = b_now - b_prev
        label = ("회복 초기" if b_now < 0.5 and d > 0.15 else "확장" if b_now >= 0.6 and d >= 0 else "둔화" if b_now >= 0.5 and d < -0.1
                 else "침체" if b_now < 0.3 and d <= 0 else "중립")
        pts = 10 * b_now + 10 * min(1, max(0, (d + 0.2) / 0.4)) + (5 if med > 0 else 0)
        out[k] = {"n": len(L), "breadth": round(b_now * 100), "breadth_chg": round(d * 100), "med_r63": round(med, 1), "label": label, "pts": round(pts, 1)}
    return out


# ── 재무·촉매·밸류·수급(종목별 조회) ───────────────────
def info(t):
    for _ in range(2):
        try:
            return yf.Ticker(t).info or {}
        except Exception:
            time.sleep(1)
    return {}


def fnum(f, k):
    v = f.get(k)
    return float(v) if isinstance(v, (int, float)) else None


def naver_item(code):
    """한국: PER·PBR·추정 PER, 목표주가·투자의견(컨센서스), 기관·외국인 20일 순매수, 매출·영업이익 성장(추정치 포함)"""
    out = {}
    j = jget(f"{NM}/stock/{code}/integration")
    for it in j.get("totalInfos") or []:
        if it.get("code") in ("per", "pbr", "cnsPer"):
            out[it["code"]] = num(it.get("value"))
    c = j.get("consensusInfo") or {}
    out["target"] = num(c.get("priceTargetMean")); rm = num(c.get("recommMean"))
    out["opinion"] = None if rm is None else "매수" if rm >= 3.5 else "중립" if rm >= 2.5 else "매도"
    tr = jget(f"{NM}/stock/{code}/trend?pageSize=20")
    if isinstance(tr, list) and tr:
        fo = [num(x.get("foreignerPureBuyQuant")) or 0 for x in tr]; og = [num(x.get("organPureBuyQuant")) or 0 for x in tr]
        vol = sum(num(x.get("accumulatedTradingVolume")) or 0 for x in tr)
        out.update({"flow20": round((sum(fo) + sum(og)) / vol * 100, 1) if vol else None, "frgn20": sum(fo), "inst20": sum(og),
                    "flow5_pos": sum(fo[:5]) + sum(og[:5]) > 0, "flow_days": len(tr)})
    fin = (jget(f"{NM}/stock/{code}/finance/annual").get("financeInfo") or {})
    keys = [(k["key"], k.get("isConsensus") == "Y") for k in fin.get("trTitleList", [])]
    rows = {r.get("title", ""): r.get("columns", {}) for r in fin.get("rowList", [])}
    def growth(title):
        col = rows.get(title) or {}
        vals = [(k, e, num((col.get(k) or {}).get("value"))) for k, e in keys]
        vals = [v for v in vals if v[2] is not None]
        if len(vals) < 2:
            return None
        a, b2 = vals[-2][2], vals[-1][2]  # 최근 실적 → 다음 해(추정치 있으면 추정치)
        return (b2 / a - 1) if a and a > 0 else None
    out["rev_growth"], out["op_growth"] = growth("매출액"), growth("영업이익")
    roe_row = next((v for k, v in rows.items() if "ROE" in k), None)
    if roe_row:
        act = [num((roe_row.get(k) or {}).get("value")) for k, e in keys if not e]
        act = [v for v in act if v is not None]
        out["roe"] = act[-1] / 100 if act else None
    return out


def enrich(x, mkt, meta):
    f = info(x["ticker"])
    fx = {"rev_growth": fnum(f, "revenueGrowth"), "eps_growth": fnum(f, "earningsGrowth"), "margin": fnum(f, "profitMargins"),
          "roe": fnum(f, "returnOnEquity"), "fpe": fnum(f, "forwardPE"), "peg": fnum(f, "trailingPegRatio") or fnum(f, "pegRatio"),
          "ev_ebitda": fnum(f, "enterpriseToEbitda"), "pbr": fnum(f, "priceToBook"), "target": fnum(f, "targetMeanPrice"),
          "rec": fnum(f, "recommendationMean"), "opinion": None, "earn_ts": fnum(f, "earningsTimestamp") or fnum(f, "earningsTimestampStart")}
    if mkt == "kr":
        nv = naver_item(meta["code"])
        fx["per"], fx["fpe"] = nv.get("per"), nv.get("cnsPer")
        fx["pbr"] = nv.get("pbr") or fx["pbr"]; fx["roe"] = nv.get("roe") if nv.get("roe") is not None else fx["roe"]
        fx["target"] = nv.get("target") or fx["target"]; fx["opinion"] = nv.get("opinion")
        if nv.get("rev_growth") is not None: fx["rev_growth"] = nv["rev_growth"]
        if nv.get("op_growth") is not None: fx["eps_growth"] = nv["op_growth"]
        for k in ("flow20", "inst20", "frgn20", "flow5_pos"):
            x[k] = nv.get(k)
    else:
        fx["per"] = fnum(f, "trailingPE")
    if x.get("name") in (None, "", x["ticker"]) and f.get("shortName"):
        x["name"] = f["shortName"]
    x["f"] = fx
    # 실적 발표까지 남은 일수
    x["earn_days"] = None
    if fx["earn_ts"]:
        d = (dt.datetime.utcfromtimestamp(fx["earn_ts"]).date() - dt.date.today()).days
        x["earn_days"] = d if -5 <= d <= 120 else None
    x["upside"] = round((fx["target"] / x["price"] - 1) * 100, 1) if fx["target"] and x["price"] else None
    return x


# ── 점수 ─────────────────────────────────────────────
def p_fund(fx):
    """성장·수익성 0~25"""
    rg, eg, pm, roe = fx["rev_growth"], fx["eps_growth"], fx["margin"], fx["roe"]
    s = 8 if rg is not None and rg >= 0.10 else 4 if rg is not None and rg > 0 else 0
    s += 8 if eg is not None and eg >= 0.10 else 4 if eg is not None and eg > 0 else 0
    s += 5 if (pm is not None and pm > 0) or (fx.get("per") or 0) > 0 else 0
    s += 4 if roe is not None and roe >= 0.15 else 2 if roe is not None and roe > 0 else 0
    return s


def p_flow(x, mkt, full):
    """수급 0~full"""
    s = 0.0
    ud, rv = x.get("ud"), x.get("rv5")
    s += 0.4 * full * (1 if ud and ud >= 1.5 else 0.6 if ud and ud >= 1.2 else 0.3 if ud and ud >= 1.0 else 0)
    if mkt == "kr" and x.get("flow20") is not None:
        fl = x["flow20"]
        s += 0.45 * full * (1 if fl >= 5 else 0.6 if fl >= 2 else 0.3 if fl > 0 else 0)
        s += 0.15 * full * (1 if x.get("flow5_pos") else 0)
    else:
        s += 0.6 * full * (1 if rv and rv >= 1.5 else 0.6 if rv and rv >= 1.2 else 0.3 if rv and rv >= 1.0 else 0)
    return round(s, 1)


def p_catalyst(x, mkt):
    """촉매 0~15 (실적 임박 3일 이내는 위험 표시)"""
    s, notes = 0, []
    ed = x.get("earn_days")
    if ed is not None and 4 <= ed <= 45:
        s += 6; notes.append(f"실적 D-{ed}")
    elif ed is not None and 0 <= ed <= 3:
        notes.append(f"⚠ 실적 D-{ed} (발표 전 진입 위험)")
    up = x.get("upside")
    if up is not None:
        s += 6 if up >= 25 else 4 if up >= 15 else 2 if up >= 5 else 0; notes.append(f"목표가 {up:+.0f}%")
    fx = x["f"]
    if (mkt == "us" and fx.get("rec") is not None and fx["rec"] <= 2.0) or (mkt == "kr" and fx.get("opinion") in ("매수", "강력매수")):
        s += 3; notes.append("투자의견 매수")
    return s, notes


def p_rr(x):
    rr = x.get("rr")
    if x.get("blue_sky"):
        return 16
    return 20 if rr and rr >= 3 else 14 if rr and rr >= 2 else 8 if rr and rr >= 1.5 else 0


def p_value(x, mkt):
    """밸류 0~25"""
    fx, s = x["f"], 0
    if mkt == "us":
        peg, fpe, ev = fx["peg"], fx["fpe"], fx["ev_ebitda"]
        s += 10 if peg and 0 < peg < 1 else 7 if peg and 0 < peg < 1.5 else 3 if peg and 0 < peg < 2.5 else 0
        s += 7 if fpe and 0 < fpe < 15 else 5 if fpe and 0 < fpe < 25 else 2 if fpe and 0 < fpe < 40 else 0
        s += 3 if ev and 0 < ev < 12 else 1 if ev and 0 < ev < 20 else 0
    else:
        per, pbr = fx.get("fpe") or fx.get("per"), fx.get("pbr")
        s += 9 if per and 0 < per < 10 else 6 if per and 0 < per < 15 else 3 if per and 0 < per < 25 else 0
        s += 8 if pbr and 0 < pbr < 1 else 5 if pbr and 0 < pbr < 1.5 else 2 if pbr and 0 < pbr < 3 else 0
        s += 3 if fx.get("roe") and fx["roe"] >= 0.10 else 0
    up = x.get("upside")
    s += 5 if up is not None and up >= 25 else 3 if up is not None and up >= 10 else 0
    return min(25, s)


def run_market(mkt, uni, idx_t, min_val):
    idx = B.load(idx_t); ic = [r[4] for r in idx] if idx else []
    idx_r63 = ret(ic, 63); reg = None
    if len(ic) > 220:
        s200, s50 = B.sma(ic, 200), B.sma(ic, 50)
        reg = "상승장" if ic[-1] > s200[-1] else ("조정장" if s200[-1] > s200[-21] and s50[-1] > s200[-1] else "하락장")
    data = download(list(uni))
    rows = []
    for t, b in data.items():
        try:
            x = tech(t, b, idx_r63)
        except Exception as e:
            x = None; print("err", t, e)
        if x:
            meta = uni[t]; x["name"] = meta["name"]; x["code"] = meta.get("code", t)
            x["sector"] = meta.get("sub") if mkt == "us" else meta.get("sector")
            x["sector_big"] = meta.get("sector") if mkt == "us" else meta.get("sector")
            rows.append(x)
    cyc = cycle_map(rows, "sector")
    cyc_big = cycle_map(rows, "sector_big") if mkt == "us" else {}
    for x in rows:
        c = cyc.get(x["sector"]) or cyc_big.get(x.get("sector_big")) or None
        x["cycle"] = c; x["cycle_name"] = x["sector"] if x["sector"] in cyc else x.get("sector_big")
    liq = [x for x in rows if x["value20"] >= min_val]
    # 스윙 1차
    sw = [x for x in liq if x["above200"] and x["s50_over_200"] and 2.5 <= x["atr_pct"] <= 10 and (x["r126"] or 0) > 0
          and (x["rs63"] or -1) > 0 and x["from_high"] >= -25]
    key = lambda x: 0.5 * (x["r126"] or 0) + 0.3 * (x["r63"] or 0) + 0.2 * (x["rs63"] or 0)
    for i, x in enumerate(sorted(sw, key=key)):
        x["mom_rank"] = (i + 1) / len(sw)
        a = x["atr_pct"]
        x["pre_sw"] = 15 * x["mom_rank"] + 5 * max(0, 1 + x["from_high"] / 25) + (2.5 if x["ribbon"] else 0) + (2.5 if x["above_e20"] else 0) \
            + p_flow(x, "us", 20) + p_rr(x) + (5 if 3 <= a <= 6 else 3)
    # 중장기 1차
    lg = [x for x in liq if (x["r126"] or -100) > -20 and x["from_high"] >= -40]
    for x in lg:
        x["pre_lg"] = (x["cycle"]["pts"] if x["cycle"] else 10) + 5 * x["above200"] + 5 * ((x["r126"] or 0) > 0) + 5 * ((x["rs63"] or 0) > 0)
    need = {x["ticker"]: x for x in sorted(sw, key=lambda x: -x["pre_sw"])[:FUND_N]}
    need.update({x["ticker"]: x for x in sorted(lg, key=lambda x: -x["pre_lg"])[:FUND_N]})
    for t, x in need.items():
        try:
            enrich(x, mkt, uni[t])
        except Exception as e:
            print("enrich err", t, e); x["f"] = None
        time.sleep(0.2)

    def card(x, mode):
        fx = x["f"]; pf = p_fund(fx); fl = p_flow(x, mkt, 20 if mode == "swing" else 10)
        cat, notes = p_catalyst(x, mkt)
        if mode == "swing":
            parts = {"모멘텀": round(15 * x.get("mom_rank", 0), 1), "추세·신고가": round(5 * max(0, 1 + x["from_high"] / 25) + (2.5 if x["ribbon"] else 0) + (2.5 if x["above_e20"] else 0), 1),
                     "수급": fl, "촉매": cat, "손익비": p_rr(x), "변동성": 5 if 3 <= x["atr_pct"] <= 6 else 3, "재무": round(pf * 15 / 25, 1)}
            if x.get("earn_days") is not None and 0 <= x["earn_days"] <= 3:
                parts["촉매"] -= 10
        else:
            cy = x["cycle"]["pts"] if x["cycle"] else 10
            if x["cycle"] and x["cycle"]["label"] == "회복 초기":
                cy = min(25, cy + 5)
            parts = {"밸류": p_value(x, mkt), "업황": round(cy, 1), "재무": pf,
                     "추세": 5 * x["above200"] + 5 * ((x["r126"] or 0) > 0) + 5 * ((x["rs63"] or 0) > 0), "수급": fl}
        keep = {k: x.get(k) for k in ("ticker", "code", "name", "price", "date", "atr_pct", "r63", "r126", "rs63", "from_high", "ud", "rv5",
                                      "flow20", "flow5_pos", "stop", "target", "rr", "blue_sky", "state", "state_rank", "signal", "vol_ratio", "ema20", "earn_days", "upside", "cycle_name")}
        keep.update({"ind": x.get("sector"), "sec": x.get("sector_big"), "cycle": x["cycle"], "catalysts": notes, "parts": parts, "score": round(sum(parts.values())),
                     "fund": {k: (round(v * 100, 1) if k in ("rev_growth", "eps_growth", "margin", "roe") and v is not None else (round(v, 2) if isinstance(v, float) else v))
                              for k, v in fx.items() if k not in ("earn_ts",)}})
        return keep

    def bad(x, mode):
        fx = x.get("f")
        if not fx:
            return True
        loss = (fx["margin"] is not None and fx["margin"] < 0) or (mkt == "kr" and fx.get("roe") is not None and fx["roe"] < 0)
        if mode == "long":
            return loss  # 중장기는 흑자만
        return loss and (fx["rev_growth"] is None or fx["rev_growth"] < 0.10)  # 스윙은 적자라도 고성장이면 허용

    swing = sorted([card(x, "swing") for x in sw if x["ticker"] in need and not bad(x, "swing")], key=lambda c: -c["score"])[:TOP_N]
    long_ = sorted([card(x, "long") for x in lg if x["ticker"] in need and not bad(x, "long")], key=lambda c: -c["score"])[:TOP_N]
    top_cycles = sorted(([k, v] for k, v in cyc.items() if v["n"] >= 4), key=lambda kv: -kv[1]["pts"])
    print(mkt, "대상", len(uni), "데이터", len(data), "스윙 1차", len(sw), "중장기 1차", len(lg), "조회", len(need))
    return {"regime": reg, "universe_n": len(uni), "data_n": len(data), "swing_pass": len(sw), "long_pass": len(lg),
            "as_of": max((x["date"] for x in rows), default=None), "swing": swing, "long": long_,
            "cycles_top": top_cycles[:6], "cycles_bottom": top_cycles[-4:][::-1] if len(top_cycles) > 6 else []}


def snapshot(R):
    return {mode: {x["ticker"]: {"rank": i + 1, "state": x["state"], "state_rank": x["state_rank"]} for i, x in enumerate(R.get(mode, []))} for mode in ("swing", "long")}


def compare(R, old):
    """직전 거래일 결과와 비교: 같은 날 다시 돌리면 그 전 거래일과 비교를 유지"""
    if not old:
        return
    if old.get("as_of") == R.get("as_of"):
        prev, prev_as_of = old.get("prev"), old.get("prev_as_of")
    else:
        prev, prev_as_of = snapshot(old), old.get("as_of")
    if not prev:
        return
    R["prev"], R["prev_as_of"] = prev, prev_as_of
    for mode in ("swing", "long"):
        P = prev.get(mode, {})
        for i, x in enumerate(R.get(mode, [])):
            p = P.get(x["ticker"])
            x["chg"] = {"new": p is None, "rank_prev": p["rank"] if p else None, "state_prev": p["state"] if p else None,
                        "signal_new": bool(x.get("signal")) and (p is None or p["state_rank"] != 0)}
        R[f"{mode}_out"] = [t for t in P if t not in {x["ticker"] for x in R.get(mode, [])}]


def main():
    try:
        old = json.load(open("screener.json", encoding="utf-8"))
    except Exception:
        old = {}
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "markets": {}}
    out["markets"]["us"] = run_market("us", us_universe(), "^IXIC", 30e6)
    out["markets"]["kr"] = run_market("kr", kr_universe(), "^KS11", 5e9)
    for m in ("us", "kr"):
        R, O = out["markets"][m], (old.get("markets") or {}).get(m)
        if not R.get("as_of") and O:  # 이번 계산이 실패하면 예전 결과 유지
            out["markets"][m] = O; continue
        compare(R, O)
    with open("screener.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    for m, R in out["markets"].items():
        for mode in ("swing", "long"):
            for x in R[mode][:4]:
                print(m, mode, x["name"], x["score"], x["parts"], x["state"], x.get("catalysts"), x.get("cycle_name"), (x.get("cycle") or {}).get("label"))


if __name__ == "__main__":
    main()
