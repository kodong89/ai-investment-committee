import re, requests
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
for u in ["https://finance.naver.com/sise/sise_group.naver?type=upjong", "https://finance.naver.com/item/main.naver?code=005930"]:
    h = requests.get(u, headers=UA, timeout=20).content.decode("euc-kr", "replace")
    print("==", u, len(h))
    for kw in ("upjong", "_per", "_pbr", "목표주가"):
        i = h.find(kw); print(kw, i, repr(h[max(0, i - 150):i + 250]) if i >= 0 else "")
for u in ["https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=5", "https://m.stock.naver.com/api/stock/005930/integration", "https://m.stock.naver.com/api/stock/005930/basic"]:
    try:
        r = requests.get(u, headers=UA, timeout=20); print("==", u, r.status_code, r.text[:1500])
    except Exception as e:
        print(u, e)
