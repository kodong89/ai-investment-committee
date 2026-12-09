"""종목 찾기 (한국·미국 따로): 윌리엄 오닐 컵 위드 핸들 + CAN SLIM

대상: 미국 S&P500 + 나스닥100, 한국 코스피 시총 상위 200 + 코스닥 상위 300 (ETF·우선주·스팩 제외)
   대형주만: 미국 시가총액 100억 달러 이상, 한국 1조원 이상 (시총 상위 20 제외 모든 화면)
1. 거래대금 충분, 200일선 위, 52주 고점 −30% 이내인 종목만 검사
2. 컵 위드 핸들 패턴 찾기 (scripts/canslim.py): 오늘 돌파 / 최근 5일 안 돌파 후 매수 범위 / 돌파 임박 / 손잡이 완성 / 손잡이 만드는 중
3. 패턴이 나온 종목만 실적·수급 조회 → C 분기 이익 · A 연간 이익 · N 신고가 · S 거래량 · L 상대강도 · I 수급 · M 시장(지수 200일선·분산일)
결과: screener.json
"""
import sys, re, io, json, time, datetime as dt
import requests, pandas as pd
import yfinance as yf
sys.path.insert(0, "scripts")
import backtest as B

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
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
    for mk, suf, take in (("KOSPI", ".KS", 200), ("KOSDAQ", ".KQ", 300)):
        got = 0
        for p in (1, 2, 3, 4):
            for it in jget(f"{NM}/stocks/marketValue/{mk}?page={p}&pageSize=100").get("stocks", []):
                code, name = it.get("itemCode"), it.get("stockName", "")
                if got >= take or not code or NOT_STOCK.search(name) or it.get("stockEndType") not in (None, "stock"):
                    continue
                out[code + suf] = {"name": name, "code": code, "sector": "", "mcap": num(it.get("marketValue"))}; got += 1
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


def download_long(tickers, period="5y"):
    rows = {}
    for _ in range(3):   # 빠진 종목만 다시 받기 (yfinance 캐시 잠김 오류 대비, 스레드 끔)
        miss = [t for t in tickers if t not in rows]
        if not miss:
            break
        df = yf.download(miss, period=period, interval="1d", group_by="ticker", auto_adjust=True, progress=False, threads=False)
        for t in miss:
            try:
                d = (df[t] if len(miss) > 1 else df).dropna(subset=["Close"])
                if len(d) >= 300:
                    rows[t] = [(ix.strftime("%Y-%m-%d"), float(r.Open), float(r.High), float(r.Low), float(r.Close), float(r.Volume or 0)) for ix, r in d.iterrows()]
            except Exception:
                pass
        time.sleep(2)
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


# ── 실적·수급 조회 ──────────────────────────────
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


def naver_flow(code):
    """한국 수급(매일 바뀌어 캐시 안 함): 기관·외국인 20일 순매수"""
    tr = jget(f"{NM}/stock/{code}/trend?pageSize=20")
    if not (isinstance(tr, list) and tr):
        return {}
    fo = [num(x.get("foreignerPureBuyQuant")) or 0 for x in tr]; og = [num(x.get("organPureBuyQuant")) or 0 for x in tr]
    vol = sum(num(x.get("accumulatedTradingVolume")) or 0 for x in tr)
    return {"flow20": round((sum(fo) + sum(og)) / vol * 100, 1) if vol else None, "frgn20": sum(fo), "inst20": sum(og),
            "flow5_pos": sum(fo[:5]) + sum(og[:5]) > 0}


FC_FILE = "fund_cache.json"
try:
    FC = json.load(open(FC_FILE, encoding="utf-8"))
except Exception:
    FC = {}
FC = {"_cs": FC.get("_cs", {})}   # 예전 추천용 재무 캐시는 버리고 실적(C·A) 캐시만 유지


# ── 컵 위드 핸들 + CAN SLIM ──────────────────────────────
import canslim as CS
CSC = FC.setdefault("_cs", {})   # 실적(C·A) 캐시 3일


def _eps_rows(df):
    for k in ("Diluted EPS", "Basic EPS"):
        if df is not None and k in getattr(df, "index", []):
            return [float(v) for v in df.loc[k].tolist() if v == v]   # 최신 → 과거
    return []


def growths(vals):
    """과거→최신 값 목록에서 해마다 성장률 (기준이 0 이하면 None)"""
    return [None if not a or a <= 0 else b / a - 1 for a, b in zip(vals, vals[1:])]


def cs_fund(t, mkt, meta):
    """C(최근 분기 이익 전년 대비) · 매출 성장 · A(연간 EPS 성장 최근 3년) · ROE · 기관 보유"""
    c = CSC.get(t)
    if c and (dt.date.today() - dt.date.fromisoformat(c["at"])).days < 3:
        return c["d"]
    d = {"c_eps": None, "c_rev": None, "c_basis": None, "a_eps": [], "roe": None, "inst": None, "name": None, "earn_ts": None}
    try:
        if mkt == "kr":
            def ser(fin, title):
                keys = [(k["key"], k.get("isConsensus") == "Y") for k in fin.get("trTitleList", [])]
                rows = {r.get("title", ""): r.get("columns", {}) for r in fin.get("rowList", [])}
                col = next((v for k, v in rows.items() if k.strip().startswith(title)), None) or {}
                return [num((col.get(k) or {}).get("value")) for k, e in keys if not e]
            q = jget(f"{NM}/stock/{meta['code']}/finance/quarter").get("financeInfo") or {}
            a = jget(f"{NM}/stock/{meta['code']}/finance/annual").get("financeInfo") or {}
            yoy = lambda v: (v[-1] / v[-5] - 1) if len(v) >= 5 and v[-1] is not None and v[-5] and v[-5] > 0 else None
            eps, op, rev = [x for x in ser(q, "EPS")], ser(q, "영업이익"), ser(q, "매출액")
            d["c_eps"], d["c_basis"] = (yoy(eps), "EPS") if yoy(eps) is not None else (yoy(op), "영업이익")
            d["c_rev"] = yoy(rev)
            ae = [v for v in ser(a, "EPS") if v is not None]
            d["a_eps"] = growths(ae[-4:])
            roe = [v for v in ser(a, "ROE") if v is not None]
            d["roe"] = roe[-1] / 100 if roe else None
        else:
            tk = yf.Ticker(t); f = tk.info or {}
            d["c_eps"], d["c_basis"] = fnum(f, "earningsQuarterlyGrowth") if fnum(f, "earningsQuarterlyGrowth") is not None else fnum(f, "earningsGrowth"), "EPS"
            d["c_rev"], d["roe"], d["inst"], d["name"] = fnum(f, "revenueGrowth"), fnum(f, "returnOnEquity"), fnum(f, "heldPercentInstitutions"), f.get("shortName")
            d["earn_ts"] = fnum(f, "earningsTimestamp") or fnum(f, "earningsTimestampStart")
            try:
                d["a_eps"] = growths(_eps_rows(tk.income_stmt)[:4][::-1])
            except Exception:
                pass
            time.sleep(0.2)
    except Exception as e:
        print("실적 조회 실패", t, e)
    CSC[t] = {"at": dt.date.today().isoformat(), "d": d}
    return d


def rs_ratings(data):
    """오닐식 상대강도(1~99): 최근 3개월 40% + 6·9·12개월 각 20%, 대상 종목 안에서 백분위"""
    sc = {}
    for t, b in data.items():
        c = [x[4] for x in b]
        if len(c) > 253:
            sc[t] = 0.4 * ret(c, 63) + 0.2 * ret(c, 126) + 0.2 * ret(c, 189) + 0.2 * ret(c, 252)
    order = sorted(sc, key=sc.get)
    return {t: max(1, min(99, round((i + 1) / len(order) * 99))) for i, t in enumerate(order)}


def dist_days(idx):
    """지수 분산일(최근 25거래일): 0.2% 넘게 내렸는데 거래량이 전날보다 많은 날. 5일 이상이면 시장에 매도 압력"""
    if not idx or len(idx) < 30 or not any(x[5] for x in idx[-26:]):
        return None
    return sum(1 for k in range(len(idx) - 25, len(idx)) if idx[k][4] < idx[k - 1][4] * 0.998 and idx[k][5] > idx[k - 1][5] > 0)


def cs_card(t, b, p, meta, mkt, rs, reg, flow):
    f = cs_fund(t, mkt, meta)
    c = [x[4] for x in b]; px = c[-1]; hi52 = max(x[2] for x in b[-252:])
    gC, gA = f["c_eps"], [g for g in f["a_eps"] if g is not None]
    def pts_c(g):
        return 6 if g is None else 20 if g >= 0.25 else 14 if g >= 0.10 else 5 if g > 0 else 0
    def pts_a(L):
        if not L:
            return 5
        return 15 if all(g > 0 for g in L) and sum(L) / len(L) >= 0.2 else 10 if all(g > 0 for g in L) else 5 if L[-1] > 0 else 0
    nh = p["pivot"] / hi52
    brk_vr = p.get("vr_brk") if p.get("after") else p["vr"] if p["brk"] else None
    s_pts = (10 if brk_vr >= 1.4 else 4) if brk_vr is not None else (8 if (p["hvol"] or 9) < 0.9 else 5 if (p["hvol"] or 9) < 1.0 else 2)
    if mkt == "kr":
        i_ok = None if flow.get("flow20") is None else flow["flow20"] > 0
    else:
        i_ok = None if p.get("ud") is None else p["ud"] >= 1.0
    parts = {"패턴": CS.quality(p), "C 분기 이익": pts_c(gC), "A 연간 이익": pts_a(gA), "N 신고가": 10 if nh >= 0.95 else 6 if nh >= 0.85 else 2,
             "S 거래량": s_pts, "L 상대강도": 15 if rs >= 90 else 12 if rs >= 80 else 8 if rs >= 60 else 3, "I 수급": 5 if i_ok else 2 if i_ok is None else 0}
    # 기준 완화(12/7): C 분기 이익 +10% 이상 또는 매출 +15% 이상 · A 최근 1년 이익 증가 · L 상대강도 60 이상
    gR = f["c_rev"]
    c_ok = None if gC is None and gR is None else (gC is not None and gC >= 0.10) or (gR is not None and gR >= 0.15)
    chk = {"C": c_ok, "A": None if not gA else gA[-1] > 0, "N": nh >= 0.9, "S": None if brk_vr is None else brk_vr >= 1.4,
           "L": rs >= 60, "I": i_ok, "M": reg == "상승장"}
    good = chk["C"] is not False and chk["A"] is not False and chk["L"] and (gC is not None or bool(gA))
    I = B.indicators(b); ribbon = I["e10"][-1] > I["e20"][-1] > I["e50"][-1] > I["e200"][-1]   # 종목 자체 정배열
    why = "실적 자료 없음 · 직접 확인" if gC is None and not gA else "분기 이익 약함" if chk["C"] is False else "연간 이익 감소" if chk["A"] is False else "상대강도 60 미만" if not chk["L"] else ""
    if p["grade"] in (0, 1):
        verdict = ("매수 후보" if chk["M"] else "매수 후보 · 시장 약세라 비중 절반" if ribbon else "시장 약함 · 정배열 아님 보류") if good else f"돌파 · {why}"
    elif p["grade"] in (2, 3):
        verdict = "돌파 대기 · 실적 OK" if good else f"패턴만 · {why}"
    else:
        verdict = "손잡이 완성 대기" if good else f"관찰 · {why}"
    buy = max(p["pivot"], px) if p["grade"] in (0, 1) else p["pivot"]
    earn = None
    if f.get("earn_ts"):
        dd = (dt.datetime.utcfromtimestamp(f["earn_ts"]).date() - dt.date.today()).days
        earn = dd if -3 <= dd <= 60 else None
    r1 = lambda v: None if v is None else round(v * 100, 1)
    return {"ticker": t, "code": meta.get("code", t), "name": (f.get("name") if mkt == "us" and f.get("name") else meta["name"]), "ind": meta.get("sub") if mkt == "us" else meta.get("sector"),
            "sec": meta.get("sector"), "price": round(px, 2), "date": b[-1][0], "grade": p["grade"], "state": p["state"], "verdict": verdict, "good": good,
            "pivot": round(p["pivot"], 2), "gap": round((p["pivot"] / px - 1) * 100, 1), "buy": round(buy, 2), "stop": round(buy * 0.93, 2), "sma50": round(sum(c[-50:]) / 50, 2),
            "cup": {"fit": round(p["fit"], 3), "depth": r1(p["depth"]), "weeks": p["weeks"], "hdays": p["hlen"], "hdepth": r1(p["hdepth"]), "hvol": None if p["hvol"] is None else round(p["hvol"], 2),
                    "vr": None if brk_vr is None else round(brk_vr, 2), "pre": r1(p["pre"]), "after": p.get("after")},
            "rs": rs, "ribbon": ribbon, "fund": {"c_eps": r1(gC), "c_basis": f.get("c_basis"), "c_rev": r1(f["c_rev"]), "a_eps": [r1(g) for g in f["a_eps"]], "roe": r1(f["roe"]), "inst": r1(f["inst"])},
            "flow20": flow.get("flow20"), "earn_days": earn, "chk": chk, "parts": parts, "score": sum(parts.values()), "spark": CS.spark(b, p)}



# ── 대형주만: 미국 100억 달러, 한국 1조원(네이버 시총 단위 억원) 이상 ──
MIN_CAP = {"us": 10e9, "kr": 10000}
_CAP = {}


def big_enough(t, mkt, meta):
    if mkt == "kr":
        return (meta.get("mcap") or 0) >= MIN_CAP["kr"]
    if t not in _CAP:
        try:
            _CAP[t] = float(yf.Ticker(t).fast_info["marketCap"] or 0)
        except Exception:
            _CAP[t] = None
    return _CAP[t] is None or _CAP[t] >= MIN_CAP["us"]   # 조회 실패면 통과 (S&P500·나스닥100이라 대부분 대형주)


# ── 시가총액 상위 20 매수 점검 ──────────────────────────────
import bigcap as BC
import surgepull as SPL


def kr_val(code):
    """한국: 예상 PER·PBR·애널리스트 목표가(네이버), 예상 EPS 성장(연간 컨센서스 ÷ 최근 실적)"""
    d = {}
    it = jget(f"{NM}/stock/{code}/integration")
    for x in it.get("totalInfos", []) or []:
        k, v = str(x.get("key", "")), num(x.get("value"))
        if k.startswith("추정PER") or x.get("code") == "cnsPer":
            d["fpe"] = v
        elif k == "PER" or x.get("code") == "per":
            d["pe"] = v
        elif k == "PBR" or x.get("code") == "pbr":
            d["pbr"] = v
    ci = it.get("consensusInfo") or {}
    d["target"] = num(ci.get("priceTargetMean")); d["rec"] = num(ci.get("recommMean"))
    a = jget(f"{NM}/stock/{code}/finance/annual").get("financeInfo") or {}
    keys = [(k["key"], k.get("isConsensus") == "Y") for k in a.get("trTitleList", [])]
    rows = {r.get("title", "").strip(): r.get("columns", {}) for r in a.get("rowList", [])}
    col = next((v for k, v in rows.items() if k.startswith("EPS")), {}) or {}
    act = [num((col.get(k) or {}).get("value")) for k, e in keys if not e]; cns = [num((col.get(k) or {}).get("value")) for k, e in keys if e]
    act = [x for x in act if x is not None]; cns = [x for x in cns if x is not None]
    if act and cns and act[-1] > 0:
        d["fg"] = cns[0] / act[-1] - 1
    return d


def big20(mkt, data, uni, reg, idx):
    if mkt == "us":
        caps = BC.us_caps()
    else:
        caps = {t: v.get("mcap") for t, v in uni.items() if v.get("mcap")}
    top = sorted(caps, key=caps.get, reverse=True)[:20]
    miss = [t for t in top if t not in data]
    if miss:
        data.update(drop_live_bar(download(miss), mkt))
    idx_r3 = idx[-1][4] / idx[-64][4] - 1 if idx and len(idx) > 64 else None
    out = []
    for rank, t in enumerate(top, 1):
        b = data.get(t)
        if not b:
            continue
        try:
            stc = BC.st_check(b); px = b[-1][4]
            meta = uni.get(t, {"name": t, "code": t, "sector": "", "sub": ""})
            if mkt == "us":
                f0 = info(t); fe, te = fnum(f0, "forwardEps"), fnum(f0, "trailingEps")
                f = {"name": f0.get("shortName") or meta["name"], "fpe": fnum(f0, "forwardPE"), "pe": fnum(f0, "trailingPE"), "c_eps": fnum(f0, "earningsQuarterlyGrowth"),
                     "c_rev": fnum(f0, "revenueGrowth"), "target": fnum(f0, "targetMeanPrice"), "n_an": fnum(f0, "numberOfAnalystOpinions"),
                     "fg": (fe / te - 1) if fe and te and te > 0 else None}
                time.sleep(0.2)
            else:
                cf = cs_fund(t, mkt, meta); f = dict(kr_val(meta["code"]), name=meta["name"], c_eps=cf.get("c_eps"), c_rev=cf.get("c_rev"))
            # PEG는 성장률 2~100%일 때만 (실적이 바닥에서 튀어 오르는 경기민감주는 성장률이 수백%라 PEG가 0에 가까워져 의미 없음)
            f["peg"] = f["fpe"] / (f["fg"] * 100) if f.get("fpe") and f["fpe"] > 0 and f.get("fg") and 0.02 < f["fg"] <= 1.0 else None
            f["upside"] = f["target"] / px - 1 if f.get("target") else None
            parts = BC.score(stc, f, idx_r3); sc = sum(parts.values())
            if not stc["green"]:
                verdict, tier = "매수 금지 · 슈퍼트렌드 빨강", 3
            # 손익비 2:1은 차단하지 않고 카드에 주의로만 표시 (대형주 3년 점검: 신호만 1/10로 줄고 수익은 나아지지 않음)
            elif stc["entries"] and sc >= 60:
                # 상승장이면 매수. 시장이 약해도 종목 자체가 정배열(EMA 10>20>50>200)이면 비중 절반으로 매수
                # 시장이 약할 때는 정배열 종목의 돌파·전환만 비중 절반으로 허용 (눌림은 약세장 10년 백테스트에서 손실: 미국 −0.8%, 한국 −0.6%)
                brk_like = any(e in ("돌파", "전환") for e in stc["entries"])
                verdict, tier = ("매수 타점", 0) if reg == "상승장" else ("매수 타점 · 시장 약세라 비중 절반", 0) if stc["ribbon"] and brk_like \
                    else ("눌림 타점이지만 시장 약세 · 대기", 1) if stc["ribbon"] else ("타점이지만 시장 약세 · 정배열 아님", 1)
            elif sc >= 60:
                verdict, tier = "좋은 종목 · 타점 대기", 1
            else:
                verdict, tier = "관망", 2
            r1 = lambda v: None if v is None else round(v * 100, 1)
            out.append({"rank": rank, "ticker": t, "code": meta.get("code", t), "name": f.get("name") or meta["name"], "ind": meta.get("sub") if mkt == "us" else meta.get("sector"),
                        "sec": meta.get("sector"), "mcap": caps[t], "price": round(px, 2), "verdict": verdict, "tier": tier, "score": sc, "parts": parts, "st": {k: v for k, v in stc.items() if k != "r3"},
                        "r3": r1(stc["r3"]), "fund": {"c_eps": r1(f.get("c_eps")), "c_rev": r1(f.get("c_rev")), "fpe": None if f.get("fpe") is None else round(f["fpe"], 1),
                        "fg": r1(f.get("fg")), "peg": None if f.get("peg") is None else round(f["peg"], 2), "upside": r1(f.get("upside")), "target": f.get("target")}})
        except Exception as e:
            print("big20 err", t, e)
    out.sort(key=lambda x: (x["tier"], -x["score"]))
    print(mkt, "시총20", [(x["name"][:10], x["verdict"], x["score"]) for x in out[:6]])
    return out

def run_market(mkt, uni, idx_t, min_val):
    idx = B.load(idx_t); ic = [r[4] for r in idx] if idx else []
    reg = None
    if len(ic) > 220:
        s200, s50 = B.sma(ic, 200), B.sma(ic, 50)
        reg = "상승장" if ic[-1] > s200[-1] else ("조정장" if s200[-1] > s200[-21] and s50[-1] > s200[-1] else "하락장")
    data = drop_live_bar(download(list(uni)), mkt)
    rs = rs_ratings(data)
    # 시장별 컵 기준 (10년 백테스트에서 가장 좋았던 것): 미국은 손잡이 규칙(살짝 흘러내림·거래량 감소) 필수, 한국은 느슨하게.
    # 교과서 U자와의 비교(fit)는 둘 다 걸러내지 않고 카드에 참고로만 표시
    CS.FIT_MAX, CS.PRE_MIN, CS.RIGHT_MAX = 9.0, 1.25, 9.0
    CS.HANDLE_STRICT = mkt == "us"
    cards, found, scanned, pulls, surges = [], 0, 0, [], []
    for t, b in data.items():
        try:
            c = [x[4] for x in b]; v = [x[5] for x in b]
            if sum(c[k] * v[k] for k in range(-20, 0)) / 20 < min_val:
                continue
            if mkt == "kr" and not big_enough(t, mkt, uni[t]):   # 한국은 시총을 이미 알아서 여기서 바로 거름
                continue
            s200 = sum(c[-200:]) / 200
            if c[-1] < s200 or c[-1] < 0.70 * max(x[2] for x in b[-252:]):
                continue
            scanned += 1
            try:   # 눌림목: 종목 분석 '내 매매법' ① 눌림과 같은 규칙
                stc = BC.st_check(b)
                if stc["green"] and stc["ribbon"] and "눌림" in stc["entries"]:
                    if big_enough(t, mkt, uni[t]):
                        pulls.append((t, b, stc))
            except Exception as e:
                print("pull err", t, e)
            try:   # 장대양봉 후 눌림 (그림 모양)
                A = SPL.prep([x[1] for x in b], [x[2] for x in b], [x[3] for x in b], c, v)
                sp = SPL.detect(A, len(c) - 1, kr=mkt == "kr")
                if sp:
                    if big_enough(t, mkt, uni[t]):
                        surges.append((t, b, A, sp))
            except Exception as e:
                print("surge err", t, e)
            p = CS.scan(b)
            if not p or p["grade"] == 9:
                continue
            found += 1
            n = len(c) - 1
            up = sum(v[k] for k in range(n - 49, n + 1) if c[k] > c[k - 1]); dn = sum(v[k] for k in range(n - 49, n + 1) if c[k] < c[k - 1])
            p["ud"] = up / dn if dn else None
            flow = naver_flow(uni[t]["code"]) if mkt == "kr" else {}
            if not big_enough(t, mkt, uni[t]):
                continue
            cards.append(cs_card(t, b, p, uni[t], mkt, rs.get(t, 50), reg, flow))
        except Exception as e:
            print("cup err", t, e)
    cards.sort(key=lambda x: (x["grade"] if x["grade"] < 4 else 4, not x["good"], -x["score"]))
    print(mkt, "대상", len(uni), "데이터", len(data), "검사", scanned, "패턴", found, [(x["name"], x["state"], x["score"]) for x in cards[:8]])
    # 눌림목: 상대강도 높은 순 상위 10. 상승장일 때만 매수 (약세장 눌림은 10년 백테스트에서 손실)
    pulls.sort(key=lambda x: -rs.get(x[0], 0))
    pull_cards = []
    for t, b, stc in pulls[:10]:
        meta = uni[t]
        pull_cards.append({"ticker": t, "code": meta.get("code", t), "name": meta["name"], "ind": meta.get("sub") if mkt == "us" else meta.get("sector"), "sec": meta.get("sector"),
                           "price": round(b[-1][4], 2), "rs": rs.get(t), "r3": round(stc["r3"] * 100, 1), "st": {k: v for k, v in stc.items() if k != "r3"},
                           "tier": 0 if reg == "상승장" else 1, "verdict": "눌림 매수 타점" if reg == "상승장" else "시장 약세 · 눌림은 대기"})
    # 장대양봉 후 눌림: 오늘 반등 양봉 먼저, 그다음 상대강도 순. 상승장일 때만 매수
    surges.sort(key=lambda x: (not x[3]["bounce"], -rs.get(x[0], 0)))
    surge_cards = []
    for t, b, A, sp in surges[:12]:
        meta = uni[t]; n = len(b) - 1; k0 = max(0, sp["s"] - 8)
        r2 = lambda x: None if x is None else round(x, 4)
        if sp["bounce"]:
            verdict, tier = ("매수 타점", 0) if reg == "상승장" else ("반등했지만 시장 약세 · 대기", 1)
        else:
            verdict, tier = "지지선에서 눌리는 중", 2
        surge_cards.append({"ticker": t, "code": meta.get("code", t), "name": meta["name"], "ind": meta.get("sub") if mkt == "us" else meta.get("sector"), "sec": meta.get("sector"),
            "price": round(b[-1][4], 2), "rs": rs.get(t), "verdict": verdict, "tier": tier, "bounce": sp["bounce"], "days": sp["days"], "gain": round(sp["gain"] * 100, 1),
            "svr": round(sp["svr"], 1), "depth": round(sp["depth"] * 100, 1), "pvr": round(sp["pvr"], 2), "ma": sp["ma"], "sup": round(sp["sup"], 2), "stop": round(sp["stop"], 2), "peak": round(sp["peak"], 2),
            "rr": None if sp["rr"] is None else round(sp["rr"], 1),
            "bars": {"o": [r2(x) for x in A["o"][k0:]], "h": [r2(x) for x in A["h"][k0:]], "l": [r2(x) for x in A["l"][k0:]], "c": [r2(x) for x in A["c"][k0:]],
                     "m": [r2(x) for x in A["m20" if sp["ma"] != "10일선" else "m10"][k0:]], "s": sp["s"] - k0}})
    print(mkt, "장대양봉 후 눌림", len(surges), [(x["name"][:12], x["verdict"]) for x in surge_cards[:5]])
    print(mkt, "눌림목", len(pulls), [(x["name"][:12], x["rs"]) for x in pull_cards[:5]])
    try:
        top20 = big20(mkt, data, uni, reg, idx)
    except Exception as e:
        print("시총20 실패", e); top20 = []
    return {"regime": reg, "dist_days": dist_days(idx), "universe_n": len(uni), "data_n": len(data), "scanned": scanned, "found": found, "big20": top20,
            "as_of": max((b[-1][0] for b in data.values()), default=None), "strict_handle": CS.HANDLE_STRICT, "cups": cards[:30], "pulls": pull_cards, "pull_n": len(pulls), "surges": surge_cards, "surge_n": len(surges)}


def main():
    try:
        old = json.load(open("screener.json", encoding="utf-8"))
    except Exception:
        old = {}
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "kind": "cup", "markets": {}}
    out["markets"]["us"] = run_market("us", us_universe(), "^IXIC", 30e6)
    out["markets"]["kr"] = run_market("kr", kr_universe(), "^KS11", 5e9)
    for m in ("us", "kr"):
        O = (old.get("markets") or {}).get(m)
        if not out["markets"][m].get("as_of") and O and old.get("kind") == "cup":  # 이번 계산이 실패하면 예전 결과 유지
            out["markets"][m] = O
    with open("screener.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    with open(FC_FILE, "w", encoding="utf-8") as f:
        json.dump(FC, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
