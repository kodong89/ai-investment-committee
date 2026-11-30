import yfinance as yf
d = yf.download("TSLA", period="2y", auto_adjust=False, progress=False)
h = d["High"].squeeze(); c = d["Close"].squeeze(); l = d["Low"].squeeze()
print("last", c.index[-1].date(), round(float(c.iloc[-1]), 2))
y = h.tail(252); print("52w high", round(float(y.max()), 2), y.idxmax().date())
piv = [(h.index[k].date(), round(float(h.iloc[k]), 2)) for k in range(len(h) - 252, len(h) - 5) if h.iloc[k] == h.iloc[k - 5:k + 6].max()]
print("pivot highs (1y)", piv)
print("near 498.8:", [(x.date(), round(float(v), 2)) for x, v in h.tail(400).items() if 495 <= v <= 502])
