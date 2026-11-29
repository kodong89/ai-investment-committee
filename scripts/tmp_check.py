import yfinance as yf
d = yf.download("STX", period="1y", auto_adjust=True, progress=False)
c = d["Close"].squeeze(); h = d["High"].squeeze(); l = d["Low"].squeeze()
print("last", c.index[-1].date(), round(float(c.iloc[-1]), 2))
print("52w high", round(float(h.max()), 2), h.idxmax().date(), "52w low", round(float(l.min()), 2))
print("sma50", round(float(c.tail(50).mean()), 2), "sma200", round(float(c.tail(200).mean()), 2))
tr = (h - l).combine((h - c.shift()).abs(), max).combine((l - c.shift()).abs(), max)
print("atr14", round(float(tr.tail(14).mean()), 2))
print(c.resample("ME").last().round(1).to_string())
