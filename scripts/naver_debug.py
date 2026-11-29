import json, requests
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
j = requests.get("https://m.stock.naver.com/api/stock/005930/integration", headers=UA, timeout=20).json()
print("integration keys", list(j.keys()))
for k in ("consensusInfo", "dealTrendInfos", "industryCode", "researches"):
    print(k, json.dumps(j.get(k), ensure_ascii=False)[:700])
for u in ["https://m.stock.naver.com/api/stocks/industry/262?page=1&pageSize=5",
          "https://m.stock.naver.com/api/stock/005930/trend?pageSize=3",
          "https://m.stock.naver.com/api/stock/005930/finance/annual",
          "https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100"]:
    try:
        r = requests.get(u, headers=UA, timeout=20); print("==", u, r.status_code, r.text[:900])
    except Exception as e:
        print(u, e)
