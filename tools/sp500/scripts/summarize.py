#!/usr/bin/env python3
"""Reduce the month-end prices to the small summary drawn on the homepage.

For each member with a price ten years ago: annualized return relative to the
S&P 500 Total Return index, counted in one-point bins. Standard library only.
"""
import csv, json, math, os
from pathlib import Path

DATA = Path(os.environ.get("SP500_DATA_DIR", "demos/sp500/data"))
YEARS, LOW, HIGH = 10, -16, 24

rows = list(csv.DictReader(open(DATA / "prices_monthly.csv", newline="")))
end = rows[-1]
start = rows[-1 - 12 * YEARS]
index = float(end["INDEX"]) / float(start["INDEX"])
relative = []
for ticker in end:
    if ticker in ("date", "INDEX") or not start[ticker] or not end[ticker]:
        continue
    ratio = float(end[ticker]) / float(start[ticker]) / index
    relative.append((ratio ** (1 / YEARS) - 1) * 100)

bins = [0] * (HIGH - LOW)
for value in relative:
    bins[min(max(math.floor(value), LOW), HIGH - 1) - LOW] += 1
summary = {"from": start["date"], "to": end["date"], "years": YEARS, "low": LOW,
           "bins": bins, "stocks": len(relative), "beat": sum(v > 0 for v in relative)}
(DATA / "summary.json").write_text(json.dumps(summary) + "\n")
print(summary)
