import requests, json
r = requests.get("https://aic-chart.sukko89.workers.dev/?s=TSLA", timeout=30)
j = r.json(); print("version", j.get("version"), "series", bool(j.get("series")), "resistances", j.get("resistances"), "hi20", j.get("high_20d_prev"))
