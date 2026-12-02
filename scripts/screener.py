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
import swingplan as SP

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


def drop_live_bar(data, mkt):
    """장이 아직 열려 있으면 오늘 봉(미완성)을 버림 — 종가 기준으로만 계산"""
    from zoneinfo import ZoneInfo
    tz, close_hm = ("America/New_York", (16, 15)) if mkt == "us" else ("Asia/Seoul", (15, 45))
    now = dt.datetime.now(ZoneInfo(tz)); today = now.date().isoformat()
    if (now.hour, now.minute) >= close_hm or now.weekday() >= 5:
        return data
    out = {t: (b[:-1] if b and b[-1][0] == today else b) for t, b in data.items()}
    print(mkt, "장중이라 오늘 미완성 봉 제외", sum(1 for t in data if data[t] and data[t][-1][0] == today))
    return out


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
            "blue_sky": blue, "state": state, "state_rank": sk, "signal": sk == 0, "vol_ratio": None if vr is None else round(vr, 2), "ema20": round(e20, 2),
            "r1": round((px / c[n - 1] - 1) * 100, 2), "r3": round((px / c[n - 3] - 1) * 100, 2),
            "vr3": round(sum(v[n - 2:n + 1]) / 3 / I["v20"][n], 2) if B.ok(I["v20"][n]) and I["v20"][n] else None,
            "reclaim20": px > e20 and any(c[k] < I["e20"][k] for k in range(n - 5, n) if B.ok(I["e20"][k])),
            "rb_stop": round(min(l[n - 10:n + 1]) - 0.2 * atr, 2), "ema10": round(e10, 2), "dd_before": round((min(l[n - 10:n + 1]) / max(h[n - 60:n + 1]) - 1) * 100, 1), "above50": px > s50}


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


FC_FILE = "fund_cache.json"
try:
    FC = json.load(open(FC_FILE, encoding="utf-8"))
except Exception:
    FC = {}
FETCHED = {"us": 0, "kr": 0}
CAP = {"us": 320, "kr": 420}   # 한 번 실행에 새로 조회하는 최대 종목 수 (나머지는 캐시, 5일마다 갱신)


def naver_fund(code):
    """한국 재무(캐시 대상): PER·추정 PER·PBR·배당수익률, 목표주가·투자의견, 매출·영업이익 성장(추정치), ROE·영업이익률·부채비율"""
    out = {}
    j = jget(f"{NM}/stock/{code}/integration")
    for it in j.get("totalInfos") or []:
        c = it.get("code")
        if c in ("per", "pbr", "cnsPer"):
            out[c] = num(it.get("value"))
        elif c and "dividendYield" in c:
            out["div"] = num(it.get("value"))
    c = j.get("consensusInfo") or {}
    out["target"] = num(c.get("priceTargetMean")); rm = num(c.get("recommMean"))
    out["opinion"] = None if rm is None else "매수" if rm >= 3.5 else "중립" if rm >= 2.5 else "매도"
    fin = (jget(f"{NM}/stock/{code}/finance/annual").get("financeInfo") or {})
    keys = [(k["key"], k.get("isConsensus") == "Y") for k in fin.get("trTitleList", [])]
    rows = {r.get("title", ""): r.get("columns", {}) for r in fin.get("rowList", [])}
    def series(title, actual_only=False):
        col = next((v for k, v in rows.items() if title in k), None) or {}
        vals = [num((col.get(k) or {}).get("value")) for k, e in keys if not (actual_only and e)]
        return [v for v in vals if v is not None]
    def growth(title):
        v = series(title)
        return (v[-1] / v[-2] - 1) if len(v) >= 2 and v[-2] and v[-2] > 0 else None  # 최근 실적 → 다음 해(추정치 있으면 추정치)
    out["rev_growth"], out["op_growth"] = growth("매출액"), growth("영업이익")
    roe, opm, debt = series("ROE", True), series("영업이익률", True), series("부채비율", True)
    out["roe"] = roe[-1] / 100 if roe else None
    out["opm"] = opm[-1] / 100 if opm else None
    out["debt"] = debt[-1] if debt else None   # 부채비율 %
    return out


def naver_flow(code):
    """한국 수급(매일 바뀌어 캐시 안 함): 기관·외국인 20일 순매수"""
    tr = jget(f"{NM}/stock/{code}/trend?pageSize=20")
    if not (isinstance(tr, list) and tr):
        return {}
    fo = [num(x.get("foreignerPureBuyQuant")) or 0 for x in tr]; og = [num(x.get("organPureBuyQuant")) or 0 for x in tr]
    vol = sum(num(x.get("accumulatedTradingVolume")) or 0 for x in tr)
    return {"flow20": round((sum(fo) + sum(og)) / vol * 100, 1) if vol else None, "frgn20": sum(fo), "inst20": sum(og),
            "flow5_pos": sum(fo[:5]) + sum(og[:5]) > 0}


def fund_fx(t, mkt, meta, must=False):
    """재무 지표(5일 캐시). must=False면 이번 실행 조회 한도를 넘을 때 None"""
    c = FC.get(t)
    if c and (dt.date.today() - dt.date.fromisoformat(c["at"])).days < 5:
        return c["fx"]
    if not must and FETCHED[mkt] >= CAP[mkt]:
        return c["fx"] if c else None
    FETCHED[mkt] += 1
    if mkt == "kr":
        nv = naver_fund(meta["code"])
        fx = {"per": nv.get("per"), "fpe": nv.get("cnsPer"), "pbr": nv.get("pbr"), "div": nv.get("div"), "roe": nv.get("roe"),
              "margin": None, "opm": nv.get("opm"), "debt": nv.get("debt"), "rev_growth": nv.get("rev_growth"), "eps_growth": nv.get("op_growth"),
              "peg": None, "ev_ebitda": None, "target": nv.get("target"), "opinion": nv.get("opinion"), "rec": None, "earn_ts": None, "name": None}
    else:
        f = info(t)
        dy = fnum(f, "trailingAnnualDividendYield")
        fx = {"rev_growth": fnum(f, "revenueGrowth"), "eps_growth": fnum(f, "earningsGrowth"), "margin": fnum(f, "profitMargins"),
              "opm": fnum(f, "operatingMargins"), "roe": fnum(f, "returnOnEquity"), "per": fnum(f, "trailingPE"), "fpe": fnum(f, "forwardPE"),
              "peg": fnum(f, "trailingPegRatio") or fnum(f, "pegRatio"), "ev_ebitda": fnum(f, "enterpriseToEbitda"), "pbr": fnum(f, "priceToBook"),
              "debt": fnum(f, "debtToEquity"), "div": round(dy * 100, 2) if dy else None, "target": fnum(f, "targetMeanPrice"),
              "rec": fnum(f, "recommendationMean"), "opinion": None,
              "earn_ts": fnum(f, "earningsTimestamp") or fnum(f, "earningsTimestampStart"), "name": f.get("shortName")}
        time.sleep(0.15)
    if any(v is not None for k, v in fx.items() if k not in ("name", "opinion")):
        FC[t] = {"at": dt.date.today().isoformat(), "fx": fx}
    return fx


def enrich(x, mkt, meta):
    fx = dict(fund_fx(x["ticker"], mkt, meta, must=True) or {})
    if mkt == "kr":
        x.update(naver_flow(meta["code"]))
    if x.get("name") in (None, "", x["ticker"]) and fx.get("name"):
        x["name"] = fx["name"]
    fx.pop("name", None)
    x["f"] = fx
    x["earn_days"] = None
    if fx.get("earn_ts"):
        d = (dt.datetime.utcfromtimestamp(fx["earn_ts"]).date() - dt.date.today()).days
        x["earn_days"] = d if -5 <= d <= 120 else None
    x["upside"] = round((fx["target"] / x["price"] - 1) * 100, 1) if fx.get("target") and x["price"] else None
    return x


def pct_rank(vals, v):
    """낮을수록 0에 가까운 백분위 (0~1)"""
    if v is None or not vals:
        return None
    return sum(1 for a in vals if a < v) / len(vals)


def value_pick(rows, mkt, uni):
    """가치주: 좋은 기업(수익성·성장·재무 건전성) + 저평가(업종 안에서 PER·PBR 낮음) + 하락 중인 종목 제외"""
    cands = []
    for x in rows:
        if (x["r126"] if x["r126"] is not None else -100) <= -40 or x["from_high"] < -55:
            continue
        fx = fund_fx(x["ticker"], mkt, uni[x["ticker"]])
        if not fx:
            continue
        pe = fx.get("fpe") if (fx.get("fpe") or 0) > 0 else fx.get("per")
        if not pe or pe <= 0 or pe > 60 or not fx.get("roe") or fx["roe"] < 0.05:
            continue  # 적자·초고평가·저수익 제외
        if fx.get("eps_growth") is not None and fx["eps_growth"] < -0.3:
            continue  # 이익 급감(가치 함정) 제외
        if mkt == "us" and fx.get("margin") is not None and fx["margin"] <= 0:
            continue
        x["f"] = {k: v for k, v in fx.items() if k != "name"}; x["_pe"] = pe
        if fx.get("name") and x.get("name") in (None, "", x["ticker"]):
            x["name"] = fx["name"]
        cands.append(x)
    grp = {}
    for x in cands:
        grp.setdefault(x.get("sector_big") or x.get("sector") or "", []).append(x)
    allpe = [x["_pe"] for x in cands]; allpb = [x["f"]["pbr"] for x in cands if x["f"].get("pbr")]
    for x in cands:
        g = grp.get(x.get("sector_big") or x.get("sector") or "", [])
        pes = [y["_pe"] for y in g] if len(g) >= 5 else allpe
        pbs = [y["f"]["pbr"] for y in g if y["f"].get("pbr")] if len(g) >= 5 else allpb
        fx = x["f"]; pp = pct_rank(pes, x["_pe"]); pb = pct_rank(pbs, fx.get("pbr"))
        # 저평가 40
        v = 15 * (1 - pp) + (10 * (1 - pb) if pb is not None else 4)
        gr = fx.get("eps_growth")
        peg = fx.get("peg") if mkt == "us" and fx.get("peg") and fx["peg"] > 0 else (x["_pe"] / (gr * 100) if gr and gr > 0.02 else None)
        v += 10 if peg and peg < 1 else 7 if peg and peg < 1.5 else 4 if peg and peg < 2.2 else 0
        if mkt == "us":
            ev = fx.get("ev_ebitda"); v += 5 if ev and 0 < ev < 10 else 3 if ev and 0 < ev < 15 else 0
        else:
            dv = fx.get("div"); v += 5 if dv and dv >= 3 else 3 if dv and dv >= 1.5 else 0
        # 좋은 기업 40
        q = 12 if fx["roe"] >= 0.15 else 8 if fx["roe"] >= 0.10 else 4
        m = fx.get("opm") if fx.get("opm") is not None else fx.get("margin")
        q += 8 if m and m >= 0.15 else 5 if m and m >= 0.08 else 2 if m and m > 0 else 0
        rg = fx.get("rev_growth"); q += 8 if rg and rg >= 0.10 else 5 if rg and rg > 0 else 0
        q += 6 if gr and gr >= 0.10 else 3 if gr and gr > 0 else 0
        d = fx.get("debt"); q += 6 if d is not None and d < 100 else 3 if d is not None and d < 200 else 0
        # 안전·추세 20 (떨어지는 칼날 피하기)
        sft = (6 if x["above200"] else 2 if x["above200_prev"] else 0) + (5 if (x["r126"] or 0) > -15 else 0) + (5 if x["from_high"] >= -30 else 0)
        up = x.get("upside") if x.get("upside") is not None else (round((fx["target"] / x["price"] - 1) * 100, 1) if fx.get("target") else None)
        x["upside"] = up; sft += 4 if up is not None and up >= 15 else 0
        x["vparts"] = {"저평가": round(v, 1), "좋은 기업": q, "안전·추세": sft}
        x["vnote"] = f"업종 안에서 PER 하위 {round(pp * 100)}%" + (f" · PBR 하위 {round(pb * 100)}%" if pb is not None else "") + (f" · PEG {peg:.2f}" if peg else "")
    return sorted(cands, key=lambda x: -sum(x["vparts"].values()))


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


# ── 스윙 찾기: 진입 계획 고정·추적 (plans.json에 저장, 실행 사이에도 유지) ─────────────
PLAN_FILE = "plans.json"
try:
    PL = json.load(open(PLAN_FILE, encoding="utf-8"))
except Exception:
    PL = {}
MAX_ACTIVE, MAX_NEW = 30, 12


def index_regime_series(idx):
    """지수 일봉 → 날짜별 상승장 여부(200일선 위)"""
    c = [r[4] for r in idx]; s200 = B.sma(c, 200)
    return {r[0]: (s200[k] is not None and c[k] > s200[k]) for k, r in enumerate(idx)}


def plan_market(mkt, data, uni, rows, idx):
    M = PL.setdefault(mkt, {"last": None, "active": [], "history": [], "cool": {}})
    from collections import Counter
    lastd = Counter(b[-1][0] for b in data.values())
    as_of = lastd.most_common(1)[0][0] if lastd else None  # 가장 많은 종목의 마지막 거래일 (일부만 오늘 장중 봉이 있어도 흔들리지 않게)
    if not as_of:
        return None
    data = {t: [x for x in b if x[0] <= as_of] for t, b in data.items()}
    bull = index_regime_series(idx) if idx else {}
    def bull_on(d):
        ks = [k for k in bull if k <= d]
        return bull[max(ks)] if ks else False
    today_events, Icache = [], {}
    def ind(t):
        if t not in Icache:
            Icache[t] = B.indicators(data[t])
        return Icache[t]
    fresh = M.get("last") != as_of  # 같은 거래일에 다시 돌면(예비 실행) 상태를 또 진행하지 않음
    if fresh:
        keep = []
        for p in M["active"]:
            t = p["ticker"]; b = data.get(t)
            if not b:
                keep.append(p); continue
            I = ind(t)
            for k, bar in enumerate(b):
                if bar[0] <= p["last"]:
                    continue
                fx = (FC.get(t) or {}).get("fx") or {}
                ets = fx.get("earn_ts"); earn_soon = False
                if ets:
                    dd = (dt.datetime.utcfromtimestamp(ets).date() - dt.date.fromisoformat(bar[0])).days
                    earn_soon = 0 <= dd <= 3
                ev = SP.step(p, I, k, regime_ok=bull_on(bar[0]), earn_soon=earn_soon, cost=0.001 if mkt == "us" else 0.0025)
                p["last"] = bar[0]; p["price"] = round(b[k][4], 4)
                if ev:
                    p.setdefault("events", []).append({"d": bar[0], "s": p["status"], "why": p.get("why", "")})
                    if ev == "enter":
                        p["in"] = bar[0]
                    if bar[0] == as_of:
                        today_events.append({"ticker": t, "ev": ev})
                if p["status"] in ("MISSED", "CANCELLED", "CLOSED"):
                    break
            if p["status"] in ("MISSED", "CANCELLED", "CLOSED"):
                p["end"] = p["last"]; M["history"].insert(0, p)
                M["cool"][t] = (dt.date.fromisoformat(p["end"]) + dt.timedelta(days=7)).isoformat()  # 끝난 뒤 5거래일은 새 계획 금지
            else:
                keep.append(p)
        M["active"] = keep
        # 새 계획: 활성 계획이 없고 쉬는 기간이 아닌 종목에서 패턴 감지
        have = {p["ticker"] for p in M["active"]}
        rk = sorted([x for x in rows if x.get("rs63") is not None], key=lambda x: x["rs63"])
        rs_rank = {x["ticker"]: (i + 1) / len(rk) for i, x in enumerate(rk)}
        cands = []
        for x in rows:
            t = x["ticker"]
            if t in have or M["cool"].get(t, "") > as_of or data[t][-1][0] != as_of:
                continue
            I = ind(t); d = SP.detect(I, len(data[t]) - 1)
            if not d:
                continue
            fx = (FC.get(t) or {}).get("fx")
            if fx:  # 좋은 기업 관문: 적자이면서 고성장도 아니면 제외 (재무 자료가 없으면 기술적 신호만으로 허용)
                loss = (fx.get("margin") is not None and fx["margin"] < 0) or (mkt == "kr" and fx.get("roe") is not None and fx["roe"] < 0)
                if loss and (fx.get("rev_growth") is None or fx["rev_growth"] < 0.10):
                    continue
            score = (30 if d["pattern"] in SP.VERIFIED else 0) + 20 * rs_rank.get(t, 0.5) + (p_fund(fx) if fx else 10) + 5 * min(d["rr"], 4)
            cands.append((score, x, d, fx))
        cands.sort(key=lambda z: -z[0])
        room = max(0, MAX_ACTIVE - len(M["active"]))
        for score, x, d, fx in cands[:min(MAX_NEW, room)]:
            t = x["ticker"]
            p = {**d, "id": f"{t}-{as_of}", "ticker": t, "code": x.get("code", t), "name": x.get("name") or t, "ind": x.get("sector"), "sec": x.get("sector_big"),
                 "verified": d["pattern"] in SP.VERIFIED, "status": "WAIT", "age": 0, "created": as_of, "last": as_of, "price": x["price"],
                 "score": round(score, 1), "rs63": x.get("rs63"), "events": [{"d": as_of, "s": "WAIT", "why": "계획 생성"}],
                 "fund": {k: fx.get(k) for k in ("per", "fpe", "pbr", "roe", "rev_growth", "eps_growth")} if fx else None}
            M["active"].append(p); today_events.append({"ticker": t, "ev": "new"})
        M["history"] = M["history"][:300]
        M["last"] = as_of; M["today"] = today_events
    hist = M["history"]
    closed = [p for p in hist if p["status"] == "CLOSED"]
    rs = [p["r"] for p in closed]
    rec = {"n": len(rs), "win": round(sum(1 for r in rs if r > 0) / len(rs) * 100, 1) if rs else None,
           "avg_r": round(sum(rs) / len(rs), 2) if rs else None, "recent": closed[:8],
           "missed": sum(1 for p in hist if p["status"] == "MISSED"), "cancelled": sum(1 for p in hist if p["status"] == "CANCELLED")}
    today = {e["ticker"]: e["ev"] for e in M.get("today", [])}
    act = M["active"]
    for p in act:
        p["dist"] = round((p["trigger"] / p["price"] - 1) * 100, 1) if p.get("price") else None
        p["today"] = today.get(p["ticker"])
    ended_today = [p for p in hist if p.get("end") == as_of and p["status"] in ("MISSED", "CANCELLED", "CLOSED")]
    entry = sorted([p for p in act if p["status"] == "ENTRY"], key=lambda p: (-p["verified"], -p["score"]))
    return {"as_of": as_of, "regime_bull": bull_on(as_of) if bull else None,
            "entry": [p for p in entry if p["verified"]][:3], "entry_ref": [p for p in entry if not p["verified"]][:3],
            "wait": sorted([p for p in act if p["status"] == "WAIT"], key=lambda p: (-p["verified"], p["dist"] if p["dist"] is not None else 99))[:15],
            "hold": [p for p in act if p["status"] == "HOLD"], "ended_today": ended_today, "record": rec,
            "new_today": sum(1 for e in M.get("today", []) if e["ev"] == "new")}


# ── 추천 종목 5: 모든 수단을 한 점수로 (추세·셋업·수급·재무·저평가·업황·촉매) + 이유 문장 ─────────────
def fmt_pct(v, sign=True):
    return ("+" if sign and v > 0 else "") + (f"{v:.0f}" if abs(v) >= 10 else f"{v:.1f}") + "%"


EH_FILE = "est_hist.json"   # 한국 컨센서스 EPS 기록(추정치 변화 계산용, 매일 쌓임)
try:
    EH = json.load(open(EH_FILE, encoding="utf-8"))
except Exception:
    EH = {}


def est_rev(x, mkt, meta):
    """애널리스트 이익 전망 변화(약 3개월): 미국은 Yahoo EPS 추정 추이, 한국은 네이버 컨센서스 EPS를 매일 기록해 비교"""
    t = x["ticker"]; today = dt.date.today().isoformat()
    c = (FC.get(t) or {}).get("rev")
    if c and c.get("at") == today:
        return c.get("v"), c.get("note")
    v, note = None, None
    try:
        if mkt == "us":
            et = yf.Ticker(t).eps_trend
            if et is not None and len(et):
                for per in ("+1y", "0y"):
                    if per in et.index:
                        cur, old = float(et.loc[per, "current"]), float(et.loc[per, "90daysAgo"])
                        if old and old > 0:
                            v = cur / old - 1; note = "내년" if per == "+1y" else "올해"; break
        else:
            j = jget(f"{NM}/stock/{meta['code']}/integration")
            eps = next((num(i.get("value")) for i in (j.get("totalInfos") or []) if i.get("code") == "cnsEps"), None)
            if eps:
                H = EH.setdefault(meta["code"], [])
                if not H or H[-1][0] != today:
                    H.append([today, eps]); del H[:-120]
                old = [e for d, e in H if (dt.date.today() - dt.date.fromisoformat(d)).days >= 20]
                if old and old[0] > 0:
                    v = eps / old[0] - 1; note = f"{(dt.date.today() - dt.date.fromisoformat(H[0][0])).days}일"
    except Exception as e:
        print("est_rev", t, e)
    FC.setdefault(t, {"at": today, "fx": {}})["rev"] = {"at": today, "v": v, "note": note}
    return v, note


W_BULL = {"추세": 24, "셋업": 12, "수급": 15, "재무": 15, "저평가": 12, "업황": 10, "촉매": 6, "추정치": 6}
W_DEF = {"추세": 12, "셋업": 5, "수급": 12, "재무": 25, "저평가": 25, "업황": 8, "촉매": 6, "추정치": 7}
RAW_MAX = {"추세": 20, "셋업": 10, "수급": 15, "재무": 20, "저평가": 20, "업황": 10, "촉매": 5, "추정치": 5}


def recommend(mkt, liq, uni, active, reg=None):
    W = W_BULL if reg == "상승장" else W_DEF  # 상승장은 추세·돌파, 그 외는 재무·저평가 비중↑ (백테스트상 국면마다 통하는 게 달랐음)
    plan_of = {p["ticker"]: p for p in active}
    pool = []
    for x in liq:
        if (x["r126"] if x["r126"] is not None else -100) <= -30 or x["from_high"] < -45:
            continue  # 떨어지는 칼날 제외
        fx = fund_fx(x["ticker"], mkt, uni[x["ticker"]])
        if not fx:
            continue
        loss = (fx.get("margin") is not None and fx["margin"] < 0) or (mkt == "kr" and fx.get("roe") is not None and fx["roe"] < 0)
        if loss and (fx.get("rev_growth") is None or fx["rev_growth"] < 0.15):
            continue  # 적자이면서 고성장도 아니면 제외
        if fx.get("eps_growth") is not None and fx["eps_growth"] < -0.3:
            continue  # 이익 급감
        x["f"] = {k: v for k, v in fx.items() if k != "name"}
        if fx.get("name") and x.get("name") in (None, "", x["ticker"]):
            x["name"] = fx["name"]
        pe = fx.get("fpe") if (fx.get("fpe") or 0) > 0 else fx.get("per")
        x["_pe"] = pe if pe and 0 < pe < 200 else None
        pool.append(x)
    # 업종 안 밸류 백분위
    grp = {}
    for x in pool:
        grp.setdefault(x.get("sector_big") or x.get("sector") or "", []).append(x)
    allpe = [x["_pe"] for x in pool if x["_pe"]]; allpb = [x["f"]["pbr"] for x in pool if (x["f"].get("pbr") or 0) > 0]
    rk = sorted([x for x in pool if x.get("rs63") is not None], key=lambda x: x["rs63"])
    rsr = {x["ticker"]: (i + 1) / len(rk) for i, x in enumerate(rk)}

    def score(x):
        fx = x["f"]; g = grp.get(x.get("sector_big") or x.get("sector") or "", [])
        pes = [y["_pe"] for y in g if y["_pe"]] if len(g) >= 5 else allpe
        pbs = [y["f"]["pbr"] for y in g if (y["f"].get("pbr") or 0) > 0] if len(g) >= 5 else allpb
        pp = pct_rank(pes, x["_pe"]) if x["_pe"] else None
        pb = pct_rank(pbs, fx.get("pbr")) if (fx.get("pbr") or 0) > 0 else None
        gr = fx.get("eps_growth")
        peg = fx.get("peg") if mkt == "us" and fx.get("peg") and fx["peg"] > 0 else (x["_pe"] / (gr * 100) if x["_pe"] and gr and gr > 0.02 else None)
        x["_val"] = {"pp": pp, "pb": pb, "peg": peg}
        # 추세·모멘텀 20
        trend = 10 * rsr.get(x["ticker"], 0.3) + (5 if x["above200"] and x["s50_over_200"] else 2 if x["above200"] else 0) + (2.5 if x["ribbon"] else 0) + (2.5 if x["above_e20"] else 0)
        # 셋업 10 (10년 백테스트에서 검증된 돌파 대기·돌파)
        p = plan_of.get(x["ticker"]); setup = 0; x["_setup"] = None
        if p and p.get("verified"):
            setup = 10; x["_setup"] = f"20일 박스 상단 {p['trigger']:.2f} 바로 아래 · 종가로 넘으면 돌파(현재가 대비 {fmt_pct(p['dist'] or 0)})" if p["status"] == "WAIT" else "돌파 진입 신호 발생"
        elif x.get("signal"):
            setup = 8; x["_setup"] = "20일 고점을 거래량과 함께 돌파"
        elif x.get("state_rank") == 3 and "+" in x.get("state", "") and float(re.findall(r"\+([\d.]+)%", x["state"])[0]) <= 3:
            setup = 5; x["_setup"] = "20일 고점 3% 이내 · 돌파 대기"
        flow = p_flow(x, mkt, 15)
        qual = p_fund(fx) * 20 / 25
        val = 0.0
        if pp is not None:
            val += 9 * (1 - pp)
        val += 6 * (1 - pb) if pb is not None else 2
        val += 5 if peg and peg < 1 else 3 if peg and peg < 1.5 else 1 if peg and peg < 2.2 else 0
        cy = x["cycle"]["pts"] * 10 / 25 if x.get("cycle") else 4
        up = x.get("upside") if x.get("upside") is not None else (round((fx["target"] / x["price"] - 1) * 100, 1) if fx.get("target") else None)
        x["upside"] = up
        cat = (3 if up is not None and up >= 20 else 2 if up is not None and up >= 10 else 0) + (2 if fx.get("opinion") in ("매수", "강력매수") or (fx.get("rec") or 9) <= 2 else 0)
        rv = x.get("_rev")
        revp = 2 if rv is None else 5 if rv >= 0.10 else 4 if rv >= 0.03 else 3 if rv >= 0.01 else 2 if rv > -0.01 else 1 if rv > -0.03 else 0
        raw = {"추세": trend, "셋업": setup, "수급": flow, "재무": qual, "저평가": val, "업황": cy, "촉매": cat, "추정치": revp}
        x["_parts"] = {k: round(raw[k] / RAW_MAX[k] * W[k], 1) for k in raw}
        return sum(x["_parts"].values())

    for x in pool:
        x["_s"] = score(x)
    top = sorted(pool, key=lambda x: -x["_s"])[:20]
    for x in top:  # 상위 20개만 수급(한국 기관·외국인)·실적일·목표가·이익 전망 변화 다시 조회해서 최종 점수
        enrich(x, mkt, uni[x["ticker"]]); x["_rev"], x["_revn"] = est_rev(x, mkt, uni[x["ticker"]]); x["_s"] = score(x)
        if x.get("earn_days") is not None and 0 <= x["earn_days"] <= 3:
            x["_s"] -= 15  # 실적 발표 직전은 피함
    picked, cnt = [], {}
    for x in sorted(top, key=lambda x: -x["_s"]):  # 한 업종은 최대 2개 (같이 빠지는 위험 줄이기)
        g = (x.get("sector_big") if mkt == "us" else x.get("sector")) or x["ticker"]
        if cnt.get(g, 0) >= 2:
            continue
        cnt[g] = cnt.get(g, 0) + 1; picked.append(x)
        if len(picked) == 5:
            break
    top = picked
    out = []
    for x in top:
        fx, v, P = x["f"], x["_val"], x["_parts"]
        why = []
        if x.get("rs63") is not None and x["rs63"] > 5:
            if (x["r126"] or 0) > 0:
                why.append((P["추세"], f"최근 3개월 지수보다 {x['rs63']:.0f}%p 강한 주도주 (6개월 {fmt_pct(x['r126'] or 0)})"))
            else:
                why.append((P["추세"] * 0.8, f"최근 3개월 지수보다 {x['rs63']:.0f}%p 강하게 반등 중 (6개월로는 아직 {fmt_pct(x['r126'] or 0)})"))
        elif x["above200"]:
            why.append((P["추세"] * 0.6, "200일선 위 상승 추세 유지"))
        if x["_setup"]:
            why.append((P["셋업"] + 5, x["_setup"]))
        if mkt == "kr" and x.get("flow20") is not None and x["flow20"] >= 2:
            why.append((P["수급"], f"기관·외국인이 20일간 순매수 (거래량의 {x['flow20']:.1f}%)"))
        elif x.get("ud") and x["ud"] >= 1.3:
            why.append((P["수급"] * 0.8, f"오르는 날 거래량이 내리는 날의 {x['ud']}배 · 매수세 우위"))
        q = [f"ROE {fx['roe'] * 100:.0f}%" if fx.get("roe") and fx["roe"] >= 0.1 else "", f"매출 {fmt_pct(fx['rev_growth'] * 100)}" if fx.get("rev_growth") and fx["rev_growth"] >= 0.05 else "",
             f"{'영업' if mkt == 'kr' else ''}이익 {fmt_pct(fx['eps_growth'] * 100)}" if fx.get("eps_growth") and fx["eps_growth"] >= 0.05 else ""]
        q = [a for a in q if a]
        if q:
            why.append((P["재무"], "실적 좋은 회사: " + " · ".join(q)))
        if x.get("cycle") and x["cycle"]["label"] in ("확장", "회복 초기"):
            why.append((P["업황"] + 2, f"{'업종(' + str(x.get('cycle_name')) + ')' if mkt == 'kr' else '속한 업종'} {x['cycle']['label']} 국면 · 업종 종목 {x['cycle']['breadth']}%가 200일선 위"))
        if x.get("upside") is not None and x["upside"] >= 15:
            why.append((P["촉매"] + 3, f"애널리스트 평균 목표가 {fmt_pct(x['upside'])}" + (" · 매수 의견" if fx.get("opinion") in ("매수", "강력매수") or (fx.get("rec") or 9) <= 2 else "")))
        if x.get("_rev") is not None and abs(x["_rev"]) >= 0.02:
            why.append((P["추정치"] + 4, f"애널리스트 {x['_revn'] or ''} 이익 전망 {fmt_pct(x['_rev'] * 100)} {'상향' if x['_rev'] > 0 else '하향'}"
                        + (" (3개월 새)" if mkt == "us" else " 사이")))
        why = [t for _, t in sorted(why, key=lambda z: -z[0])][:3]
        # 왜 저평가인지(아니면 아니라고)
        pe, pp, pb, peg = x["_pe"], v["pp"], v["pb"], v["peg"]
        sec = (x.get("cycle_name") or "같은 업종") if mkt == "kr" else "같은 업종"
        lo = lambda q: "가장 싼 편(하위 5% 안)" if q < 0.05 else f"하위 {q * 100:.0f}%"
        if pe is None:
            vt, cheap = "적자라 PER을 따질 수 없어요 · 성장성 때문에 추천", "n/a"
        elif pp is not None and pp <= 0.35:
            vt = f"업종 안에서 싼 편: PER {pe:.1f}배로 {sec} {lo(pp)}"
            if pb is not None and pb <= 0.35: vt += f", PBR {fx['pbr']:.2f}배도 {lo(pb)}"
            if peg and peg < 1: vt += f" · 이익 성장 대비로도 싸요(PEG {peg:.2f})"
            cheap = "yes"
        elif peg and peg < 1:
            vt, cheap = f"PER {pe:.1f}배로 업종 중간이지만, 이익이 빨리 늘어 성장 대비로는 싸요(PEG {peg:.2f})", "growth"
        elif pp is not None and pp <= 0.65:
            vt, cheap = f"업종 평균 수준(PER {pe:.1f}배) · 싸서가 아니라 추세·실적 때문에 추천", "fair"
        else:
            vt, cheap = f"저평가는 아니에요(PER {pe:.1f}배, 업종 상위 {(1 - (pp or 0)) * 100:.0f}%) · 강한 추세·실적 때문에 추천", "no"
        if mkt == "kr" and fx.get("div") and fx["div"] >= 2.5:
            vt += f" · 배당 {fx['div']:.1f}%"
        out.append({"ticker": x["ticker"], "code": x.get("code", x["ticker"]), "name": x["name"], "ind": x.get("sector"), "sec": x.get("sector_big"),
                    "price": x["price"], "score": round(x["_s"]), "parts": P, "why": why, "value_text": vt, "cheap": cheap,
                    "stop_pct": round(min(2 * x["atr_pct"], 8.0), 1), "rev": None if x.get("_rev") is None else round(x["_rev"] * 100, 1),
                    "r126": x["r126"], "rs63": x["rs63"], "from_high": x["from_high"], "earn_days": x.get("earn_days"), "upside": x.get("upside"),
                    "fund": {"per": fx.get("per"), "fpe": fx.get("fpe"), "pbr": fx.get("pbr"), "roe": None if fx.get("roe") is None else round(fx["roe"] * 100, 1)}})
    return out


# ── 급반등 주도주: 눌렸던 주도주가 거래량과 함께 업종째 반등할 때 ─────────────
def rebound(mkt, liq, uni):
    def gkey(x):
        return x.get("sector") or x.get("sector_big") or ""
    groups = {}
    for x in liq:
        groups.setdefault(gkey(x), []).append(x)
    if mkt == "us":  # 미국 세부업종이 너무 작으면 큰 섹터로
        for k in [k for k, L in groups.items() if len(L) < 4]:
            for x in groups.pop(k):
                groups.setdefault(x.get("sector_big") or "", []).append(x)
    heat = {}
    for k, L in groups.items():
        if len(L) >= 4 and k:
            r3 = sorted(x["r3"] for x in L)
            heat[k] = {"n": len(L), "up": sum(1 for x in L if x["r3"] > 0), "med": round(r3[len(r3) // 2], 2)}
    hk = sorted(heat, key=lambda k: -heat[k]["med"])
    hrank = {k: 1 - i / max(1, len(hk) - 1) for i, k in enumerate(hk)}
    gof = {x["ticker"]: k for k, L in groups.items() for x in L}
    th = 5 if mkt == "us" else 6
    cands = []
    for x in liq:
        if not ((x["r3"] >= th or x["r1"] >= 3.5) and ((x.get("vr3") or 0) >= 1.2 or (x.get("vol_ratio") or 0) >= 1.5)):
            continue
        if not ((x["r126"] or -100) > 0 or x["above200"]) or x["dd_before"] > -8:
            continue  # 장기 추세가 살아있는 주도주가 눌렸다가 반등할 때만
        fx = (FC.get(x["ticker"]) or {}).get("fx") or {}
        if ((fx.get("margin") or 0) < 0 or (mkt == "kr" and (fx.get("roe") or 0) < 0)) and (fx.get("rev_growth") or 0) < 0.15:
            continue
        cands.append(x)
    # 강한 업종의 대장주: 업종이 같이 오를 때 그 안에서 추세 좋은 종목 (눌림 조건 없이)
    lead = []
    for k in [k for k in hk[:5] if heat[k]["med"] > 2]:
        L = [x for x in groups[k] if ((x["r126"] or -100) > 0 or x["above200"]) and x["r3"] > 0]
        if not L:
            continue
        rr3 = sorted(L, key=lambda x: x["r3"]); rr6 = sorted(L, key=lambda x: x["r126"] or -100)
        sc = {x["ticker"]: 0.5 * (rr3.index(x) + 1) / len(L) + 0.35 * (rr6.index(x) + 1) / len(L) + 0.15 * min(1, (x.get("vr3") or 0) / 2) for x in L}
        top3 = sorted(L, key=lambda x: -sc[x["ticker"]])[:3]
        lead.append({"group": k, "heat": heat[k], "names": [{"ticker": x["ticker"], "code": x.get("code", x["ticker"]), "name": x.get("name") or x["ticker"],
                     "r3": x["r3"], "r126": x["r126"], "from_high": x["from_high"], "vr3": x.get("vr3")} for x in top3]})
    if not cands:
        return {"picks": [], "hot": [[k, heat[k]] for k in hk[:5]], "leaders": lead}
    def rk(key, rev=False):
        L = sorted(cands, key=lambda x: (x.get(key) or -999))
        return {x["ticker"]: (i + 1) / len(L) for i, x in enumerate(L)}
    r3r, vrr, lr = rk("r3"), rk("vr3"), rk("r126")
    for x in cands:
        k = gof.get(x["ticker"]); h = heat.get(k)
        room = -x["from_high"]
        x["_rb"] = round(25 * r3r[x["ticker"]] + 15 * vrr[x["ticker"]] + 15 * lr[x["ticker"]] + (5 if x["above200"] else 0)
                         + (20 * hrank.get(k, 0.3) if h else 6) + (10 if x["reclaim20"] else 0) + (10 if 3 <= room <= 25 else 5 if room < 3 else 2), 1)
        x["_g"] = k
    top = sorted(cands, key=lambda x: -x["_rb"])[:5]
    picks = []
    for x in top:
        h = heat.get(x["_g"]); why = [f"3일 {x['r3']:+.1f}% 급반등 · 거래량 평소의 {x.get('vr3') or x.get('vol_ratio')}배"]
        if h and h["up"] >= h["n"] * 0.6:
            why.append(f"업종 동반 반등: 같은 업종 {h['n']}종목 중 {h['up']}개 상승(평균 {h['med']:+.1f}%)")
        why.append(f"6개월 {x['r126']:+.0f}% 주도주가 고점 대비 {x['dd_before']:.0f}%까지 눌렸다가 반등" if (x["r126"] or 0) > 0 else f"200일선 위 추세에서 고점 대비 {x['dd_before']:.0f}% 눌렸다가 반등")
        if x["reclaim20"]:
            why.append("며칠 전까지 20일선 아래였다가 다시 올라섬")
        room = -x["from_high"]
        why.append(f"전고점까지 +{room:.0f}% 남음" if room >= 3 else "전고점 바로 아래 · 돌파 여부가 관건")
        risk = (1 - x["rb_stop"] / x["price"]) * 100 if x.get("rb_stop") else None
        caution = (f"손절 기준: 최근 10일 저점 {x['rb_stop']:,} (−{risk:.1f}%)" + (" · 손절폭이 12%를 넘어 비중을 줄이거나 패스" if risk and risk > 12 else "")) if risk else ""
        picks.append({"ticker": x["ticker"], "code": x.get("code", x["ticker"]), "name": x.get("name") or x["ticker"], "ind": x.get("sector"), "sec": x.get("sector_big"),
                      "price": x["price"], "score": round(x["_rb"]), "r1": x["r1"], "r3": x["r3"], "why": why[:4], "caution": caution, "group": x["_g"]})
    return {"picks": picks, "hot": [[k, heat[k]] for k in hk[:5]], "leaders": lead}


# ── 추천 성적표: 매일 추천을 저장하고 1주(5거래일)·1개월(21거래일) 뒤 수익을 지수와 비교 ─────────────
RH_FILE = "rec_history.json"
try:
    RH = json.load(open(RH_FILE, encoding="utf-8"))
except Exception:
    RH = {}


def scorecard(mkt, data, idx, rec, rb):
    from collections import Counter
    lastd = Counter(b[-1][0] for b in data.values())
    as_of = lastd.most_common(1)[0][0] if lastd else None
    M = RH.setdefault(mkt, {})
    if as_of and as_of not in M and rec:  # 그날 첫 계산 결과만 기록 (같은 날 다시 돌아도 바꾸지 않음)
        M[as_of] = {"rec": [[x["ticker"], x["name"], x["price"]] for x in rec],
                    "rb": [[x["ticker"], x["name"], x["price"]] for x in ((rb or {}).get("picks") or [])]}
    ic = {r[0]: r[4] for r in idx} if idx else {}
    idates = [r[0] for r in idx] if idx else []
    def fwd(closes_by_date, dates, d, h):
        if d not in closes_by_date:
            return None
        k = dates.index(d)
        return (closes_by_date[dates[k + h]] / closes_by_date[d] - 1) * 100 if k + h < len(dates) else None
    out = {}
    for kind in ("rec", "rb"):
        S = {"w1": [], "m1": []}; recent = []
        for d in sorted(M):
            day = {"d": d, "w1": [], "iw1": None}
            for h, key in ((5, "w1"), (21, "m1")):
                ir = fwd(ic, idates, d, h)
                for t, nm, px in M[d].get(kind, []):
                    b = data.get(t)
                    if not b or ir is None:
                        continue
                    cb = {r[0]: r[4] for r in b}; ds = [r[0] for r in b]
                    r = fwd(cb, ds, d, h)
                    if r is None:
                        continue
                    S[key].append((r, ir))
                    if key == "w1":
                        day["w1"].append(r); day["iw1"] = ir
            if day["w1"]:
                recent.append({"d": d, "avg": round(sum(day["w1"]) / len(day["w1"]), 2), "idx": round(day["iw1"], 2), "n": len(day["w1"])})
        agg = lambda L: {"n": len(L), "avg": round(sum(a for a, _ in L) / len(L), 2), "idx": round(sum(b for _, b in L) / len(L), 2),
                         "beat": round(sum(1 for a, b in L if a > b) / len(L) * 100), "win": round(sum(1 for a, _ in L if a > 0) / len(L) * 100)} if L else {"n": 0}
        out[kind] = {"w1": agg(S["w1"]), "m1": agg(S["m1"]), "recent": recent[-8:][::-1]}
    out["since"] = min(M) if M else None; out["days"] = len(M)
    return out


def run_market(mkt, uni, idx_t, min_val):
    idx = B.load(idx_t); ic = [r[4] for r in idx] if idx else []
    idx_r63 = ret(ic, 63); reg = None
    if len(ic) > 220:
        s200, s50 = B.sma(ic, 200), B.sma(ic, 50)
        reg = "상승장" if ic[-1] > s200[-1] else ("조정장" if s200[-1] > s200[-21] and s50[-1] > s200[-1] else "하락장")
    data = drop_live_bar(download(list(uni)), mkt)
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
        elif mode == "value":
            parts = dict(x["vparts"])
        else:
            cy = x["cycle"]["pts"] if x["cycle"] else 10
            if x["cycle"] and x["cycle"]["label"] == "회복 초기":
                cy = min(25, cy + 5)
            parts = {"밸류": p_value(x, mkt), "업황": round(cy, 1), "재무": pf,
                     "추세": 5 * x["above200"] + 5 * ((x["r126"] or 0) > 0) + 5 * ((x["rs63"] or 0) > 0), "수급": fl}
        keep = {k: x.get(k) for k in ("ticker", "code", "name", "price", "date", "atr_pct", "r63", "r126", "rs63", "from_high", "ud", "rv5",
                                      "flow20", "flow5_pos", "stop", "target", "rr", "blue_sky", "state", "state_rank", "signal", "vol_ratio", "ema20", "earn_days", "upside", "cycle_name")}
        keep.update({"vnote": x.get("vnote") if mode == "value" else None, "ind": x.get("sector"), "sec": x.get("sector_big"), "cycle": x["cycle"], "catalysts": notes, "parts": parts, "score": round(sum(parts.values())),
                     "fund": {k: (round(v * 100, 1) if k in ("rev_growth", "eps_growth", "margin", "roe", "opm") and v is not None else (round(v, 2) if isinstance(v, float) else v))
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

    val = value_pick(liq, mkt, uni)
    vtop = []
    for x in val[:TOP_N]:
        enrich(x, mkt, uni[x["ticker"]])  # 캐시 재무 + 한국 수급·실적일·목표가 여력
        vtop.append(card(x, "value"))
    swing = sorted([card(x, "swing") for x in sw if x["ticker"] in need and not bad(x, "swing")], key=lambda c: -c["score"])[:TOP_N]
    long_ = sorted([card(x, "long") for x in lg if x["ticker"] in need and not bad(x, "long")], key=lambda c: -c["score"])[:TOP_N]
    top_cycles = sorted(([k, v] for k, v in cyc.items() if v["n"] >= 4), key=lambda kv: -kv[1]["pts"])
    print(mkt, "대상", len(uni), "데이터", len(data), "스윙 1차", len(sw), "중장기 1차", len(lg), "조회", len(need))
    print(mkt, "가치주 후보", len(val), "재무 조회", FETCHED[mkt])
    try:
        plans = plan_market(mkt, data, uni, liq, idx)
    except Exception as e:
        import traceback; traceback.print_exc(); plans = None
    try:
        rec = recommend(mkt, liq, uni, (PL.get(mkt) or {}).get("active", []), reg)
        print(mkt, "추천", [(r["name"], r["score"], r["cheap"]) for r in rec])
    except Exception as e:
        import traceback; traceback.print_exc(); rec = None
    try:
        rb = rebound(mkt, liq, uni); print(mkt, "급반등", [(p["name"], p["score"], p["r3"]) for p in rb["picks"]], "강한 업종", [(k, v["med"]) for k, v in rb["hot"]])
    except Exception as e:
        import traceback; traceback.print_exc(); rb = None
    try:
        sc = scorecard(mkt, data, idx, rec, rb); print(mkt, "성적표", sc["days"], "일", sc["rec"]["w1"], sc["rec"]["m1"])
    except Exception as e:
        import traceback; traceback.print_exc(); sc = None
    print(mkt, "계획", plans and {k: len(plans[k]) for k in ("entry", "entry_ref", "wait", "hold", "ended_today")})
    return {"regime": reg, "plans": plans, "rec": rec, "rebound": rb, "scorecard": sc, "universe_n": len(uni), "data_n": len(data), "swing_pass": len(sw), "long_pass": len(lg), "value": vtop, "value_pass": len(val),
            "fund_cover": sum(1 for x in liq if FC.get(x["ticker"])), "liq_n": len(liq),
            "as_of": max((x["date"] for x in rows), default=None), "swing": swing, "long": long_,
            "cycles_top": top_cycles[:6], "cycles_bottom": top_cycles[-4:][::-1] if len(top_cycles) > 6 else []}


def snapshot(R):
    return {mode: {x["ticker"]: {"rank": i + 1, "state": x["state"], "state_rank": x["state_rank"]} for i, x in enumerate(R.get(mode, []))} for mode in ("swing", "long", "value")}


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
    for mode in ("swing", "long", "value"):
        P = prev.get(mode, {})
        if not P:  # 이 모드는 비교할 직전 결과가 없음(새로 생긴 모드)
            continue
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
    for fn, obj in ((RH_FILE, RH), (EH_FILE, EH)):
        with open(fn, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    with open(PLAN_FILE, "w", encoding="utf-8") as f:
        json.dump(PL, f, ensure_ascii=False, separators=(",", ":"))
    with open(FC_FILE, "w", encoding="utf-8") as f:
        json.dump(FC, f, ensure_ascii=False, separators=(",", ":"))
    for m, R in out["markets"].items():
        for mode in ("swing", "long", "value"):
            for x in R[mode][:4]:
                print(m, mode, x["name"], x["score"], x["parts"], x["state"], x.get("catalysts"), x.get("cycle_name"), (x.get("cycle") or {}).get("label"))


if __name__ == "__main__":
    main()
