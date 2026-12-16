"""종목 이름 → 코드 목록 (names.json)

사이트가 AI 없이 "삼성전자", "엔비디아" 같은 이름으로 종목을 찾을 수 있게 미리 만들어 둔다.
- 한국: 네이버 증권 코스피·코스닥 전 종목(시총순) + ETF 전 종목
- 미국: S&P500 + 나스닥100 (위키백과) + 자주 쓰는 ETF
결과: names.json  {"updated", "kr": [[코드, 이름], ...], "us": [[티커, 이름], ...]}
"""
import io, json, time, datetime as dt
import requests, pandas as pd

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
NM = "https://m.stock.naver.com/api"


def jget(url):
    for _ in range(3):
        try:
            return requests.get(url, headers=UA, timeout=20).json()
        except Exception:
            time.sleep(1)
    return {}


def kr_list():
    out, seen = [], set()
    for mk in ("KOSPI", "KOSDAQ"):
        for p in range(1, 40):
            L = jget(f"{NM}/stocks/marketValue/{mk}?page={p}&pageSize=100").get("stocks", [])
            for it in L:
                code, name = it.get("itemCode"), (it.get("stockName") or "").strip()
                if code and name and code not in seen:
                    seen.add(code); out.append([code, name])
            if len(L) < 100:
                break
            time.sleep(0.1)
    try:
        r = requests.get("https://finance.naver.com/api/sise/etfItemList.nhn", headers=UA, timeout=20)
        for it in r.json().get("result", {}).get("etfItemList", []):
            code, name = it.get("itemcode"), (it.get("itemname") or "").strip()
            if code and name and code not in seen:
                seen.add(code); out.append([code, name])
    except Exception as e:
        print("ETF 목록 실패", e)
    return out


US_ETF = [("SPY", "SPDR S&P 500 ETF"), ("QQQ", "Invesco QQQ"), ("TQQQ", "ProShares UltraPro QQQ 3X"), ("SQQQ", "ProShares UltraPro Short QQQ"),
          ("SOXL", "Direxion Semiconductor Bull 3X"), ("SOXX", "iShares Semiconductor ETF"), ("SMH", "VanEck Semiconductor ETF"),
          ("TSLL", "Direxion Tesla Bull 2X"), ("NVDL", "GraniteShares NVIDIA 2X"), ("CONL", "GraniteShares Coinbase 2X"),
          ("UPRO", "ProShares UltraPro S&P500 3X"), ("SCHD", "Schwab US Dividend Equity ETF"), ("VOO", "Vanguard S&P 500 ETF"),
          ("VTI", "Vanguard Total Stock Market ETF"), ("IWM", "iShares Russell 2000 ETF"), ("DIA", "SPDR Dow Jones ETF"),
          ("TLT", "iShares 20+ Year Treasury Bond ETF"), ("GLD", "SPDR Gold Shares"), ("ARKK", "ARK Innovation ETF"), ("IBIT", "iShares Bitcoin Trust")]


def us_list():
    out = {}
    try:
        t = pd.read_html(io.StringIO(requests.get("https://en.wikipedia.org/wiki/List_of_S%26P_500_companies", headers=UA, timeout=20).text))[0]
        for _, r in t.iterrows():
            out[str(r["Symbol"]).replace(".", "-")] = str(r["Security"])
    except Exception as e:
        print("S&P500 목록 실패", e)
    try:
        for t in pd.read_html(io.StringIO(requests.get("https://en.wikipedia.org/wiki/Nasdaq-100", headers=UA, timeout=20).text)):
            cols = {str(c).lower(): c for c in t.columns}
            tk = cols.get("ticker") or cols.get("symbol")
            if tk is not None and len(t) > 90:
                nm = cols.get("company") or cols.get("security") or tk
                for _, r in t.iterrows():
                    out.setdefault(str(r[tk]).replace(".", "-"), str(r[nm]))
                break
    except Exception as e:
        print("나스닥100 목록 실패", e)
    for t, n in US_ETF:
        out.setdefault(t, n)
    return [[k, v] for k, v in out.items()]


def main():
    try:
        old = json.load(open("names.json", encoding="utf-8"))
    except Exception:
        old = {"kr": [], "us": []}
    kr, us = kr_list(), us_list()
    print("한국", len(kr), "미국", len(us))
    # 수집이 크게 실패하면 이전 목록 유지
    out = {"updated": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
           "kr": kr if len(kr) >= 1000 else old.get("kr", kr), "us": us if len(us) >= 300 else old.get("us", us)}
    json.dump(out, open("names.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
