"""시총 상위 20 매수 조건이 과거 3년 동안 얼마나 자주 나왔는지 + 신호 뒤 성과
조건(기술적 부분만, 과거 실적·목표가는 무료 자료가 없어 제외):
  슈퍼트렌드 녹색 + 타점(눌림·돌파·전환) + (상승장 또는 종목 정배열) + 저항까지 손익비 ≥ X
손익비 기준을 2 / 1.5 / 1 / 없음으로 바꿔 가며 비교. 성과: 다음 날 시가 진입, 손절(내 매매법 손절가) 또는 슈퍼트렌드 빨강 전환 종가 청산
"""
import sys, json, statistics as st, datetime as dt
import yfinance as yf
sys.path.insert(0, "scripts")
import screener as SC, bigcap as BC, backtest as B

def regime(idx_t):
    d = yf.download(idx_t, period="5y", auto_adjust=True, progress=False)
    cl = d["Close"]; cl = cl.iloc[:, 0] if hasattr(cl, "columns") else cl
    ds, c = cl.index.strftime("%Y-%m-%d").tolist(), cl.tolist(); s = B.sma(c, 200)
    return {ds[k]: s[k] is not None and c[k] > s[k] for k in range(len(c))}

def run(mkt, top, idx_t):
    data = SC.download_long(top); bull = regime(idx_t)
    start = (dt.date.today() - dt.timedelta(days=365 * 3)).isoformat()
    sig = []
    for t, b in data.items():
        line, trend = BC.supertrend([x[2] for x in b], [x[3] for x in b], [x[4] for x in b])
        for i in range(300, len(b) - 1):
            if b[i][0] < start or trend[i] != 1:
                continue
            s = BC.st_check(b[:i + 1])
            if not s["entries"] or not (bull.get(b[i][0]) or s["ribbon"]):
                continue
            # 성과: 다음 날 시가 진입, 손절가 아래 종가 또는 빨강 전환 시 종가 청산
            en = b[i + 1][1]; stop = s["stop"] or en * 0.92; ret = None
            for k in range(i + 1, min(len(b), i + 250)):
                if b[k][3] <= stop:
                    ret = min(b[k][1], stop) / en - 1; break
                if trend[k] == -1:
                    ret = b[k][4] / en - 1; break
            if ret is None:
                ret = b[min(len(b), i + 250) - 1][4] / en - 1
            sig.append({"t": t, "d": b[i][0], "rr": s["rr"], "bull": bool(bull.get(b[i][0])), "ret": ret, "e": s["entries"], "adx": s["adx"]})
    res = {}
    total_days = sum(1 for d in bull if d >= start)
    # 지금 규칙(손익비는 주의만) 기준으로 ADX 조건 비교. 같은 종목 연속 신호는 20거래일에 1번만 셈(실제 매매 횟수에 가깝게)
    def dedup(L):
        out, last = [], {}
        for x in sorted(L, key=lambda x: (x["t"], x["d"])):
            if x["t"] in last and (dt.date.fromisoformat(x["d"]) - last[x["t"]]).days < 28:
                continue
            last[x["t"]] = dt.date.fromisoformat(x["d"]); out.append(x)
        return out
    for name, lo, hi in (("ADX 안 봄", 0, 999), ("ADX 20 초과", 20, 999), ("ADX 25 초과", 25, 999), ("ADX 20 이하만", 0, 20)):
        L = dedup([x for x in sig if lo < (x["adx"] or 0) <= hi or (lo == 0 and hi == 999)])
        r = [x["ret"] for x in L]; dd = {x["d"] for x in L}
        res[name] = {"n": len(L), "per_month": round(len(L) / 36, 1), "days_with_signal_pct": round(len(dd) / total_days * 100, 1) if total_days else None,
                     "win": round(sum(1 for v in r if v > 0) / len(r) * 100, 1) if r else None, "avg": round(st.mean(r) * 100, 2) if r else None,
                     "med": round(st.median(r) * 100, 2) if r else None, "weak_mkt_n": sum(1 for x in L if not x["bull"]),
                     "recent": [(x["d"], x["t"]) for x in sorted(L, key=lambda x: x["d"])[-6:]]}
        print(mkt, name, res[name])
    return res

def main():
    J = json.load(open("screener.json", encoding="utf-8"))
    out = {"updated": dt.datetime.utcnow().isoformat()}
    for m, idx in (("us", "^GSPC"), ("kr", "^KS11")):
        top = [x["ticker"] for x in J["markets"][m]["big20"]]
        out[m] = run(m, top, idx)
    json.dump(out, open("freq_bt.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
