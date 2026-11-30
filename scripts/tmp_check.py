import sys; sys.path.insert(0, "scripts")
import screener as S, backtest as B, swingplan as SP
uni = S.kr_universe(); data = S.download(list(uni))
from collections import Counter
cnt = Counter(); last = Counter(b[-1][0] for b in data.values())
for t, b in data.items():
    I = B.indicators(b); n = len(b) - 1; c, h, l = I["c"], I["h"], I["l"]
    if not I["e200"][n] or c[n] <= I["e200"][n]: cnt["200일선 아래"] += 1; continue
    cnt["200일선 위"] += 1
    top, bot = max(h[n-20:n]), min(l[n-20:n])
    if (top-bot)/top <= 0.15: cnt["박스 15% 이내"] += 1
    if top*0.97 <= c[n] <= top: cnt["상단 3% 안"] += 1
    if (top-bot)/top <= 0.25 and top*0.97 <= c[n] <= top: cnt["박스 25% 이내+상단 3%"] += 1
    if SP.detect(I, n): cnt["계획 감지"] += 1
print("last dates", last.most_common(3)); print(dict(cnt))
