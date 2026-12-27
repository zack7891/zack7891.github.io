#!/usr/bin/env python3
"""Build the static data files read by the browser app.

Downloads daily adjusted closes from Yahoo Finance (via yfinance, no key needed)
for the S&P 500 Total Return index and every current member, reduces them to
month-end values, validates the result, and only then replaces the files in data/.
Any failure exits non-zero and leaves the last good files untouched.

    python scripts/fetch_data.py                    # normal run
    python scripts/fetch_data.py --accept-changes   # skip comparison with the last good files
"""
import argparse
import csv
import io
import json
import math
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
# Set SP500_DATA_DIR to write somewhere other than ROOT/data.
DATA = Path(os.environ.get("SP500_DATA_DIR") or ROOT / "data").resolve()
START = "1988-01-01"  # ^SP500TR daily history begins in January 1988
WIKI_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
USER_AGENT = "Mozilla/5.0 (compatible; sp500-outperformance-fetch/1.0)"
BENCHMARKS = [
    ("^SP500TR", "S&P 500 Total Return index (^SP500TR)", False),
    ("SPY", "SPY ETF adjusted close (proxy for the S&P 500 Total Return index)", True),
]
INDEX_COL = "INDEX"

BATCH_SIZE = 40
ATTEMPTS = 4
MIN_BENCHMARK_MONTHS = 120
MAX_MISSING_SHARE = 0.03      # members with no usable prices
MAX_QUARANTINE_SHARE = 0.02   # members with an unexplained jump
MAX_REVISED_SHARE = 0.05      # members whose past returns changed since the last run
MAX_CELL_DROP = 0.02          # tolerated fall in total price count
JUMP_UP, JUMP_DOWN = 5.0, 0.1 # month-over-month price ratio treated as a data error
INDEX_JUMP = 0.35             # the index has never moved this much in a month


class ValidationError(Exception):
    """The new data is not trustworthy; keep the old files."""


def log(message):
    print(message, flush=True)


# ---------- constituents ----------

def parse_constituents(html):
    """Return ticker/name/sector rows from the Wikipedia page, or raise."""
    for table in pd.read_html(io.StringIO(html)):
        columns = {str(c).strip(): c for c in table.columns}
        if {"Symbol", "Security", "GICS Sector"} <= set(columns):
            out = pd.DataFrame({
                # Yahoo writes share classes with a dash: BRK.B -> BRK-B
                "ticker": table[columns["Symbol"]].astype(str).str.strip().str.replace(".", "-", regex=False),
                "name": table[columns["Security"]].astype(str).str.strip(),
                "sector": table[columns["GICS Sector"]].astype(str).str.strip(),
            })
            check_constituents(out)
            return out.sort_values("ticker").reset_index(drop=True)
    raise ValidationError("constituent table not found on the page")


def check_constituents(frame):
    if not 490 <= len(frame) <= 515:
        raise ValidationError(f"expected about 503 constituents, got {len(frame)}")
    if frame["ticker"].duplicated().any():
        raise ValidationError("duplicate tickers in the constituent list")
    if not frame["ticker"].str.fullmatch(r"[A-Z]{1,5}(-[A-Z])?").all():
        raise ValidationError("malformed ticker in the constituent list")
    if frame["sector"].nunique() != 11:
        raise ValidationError("expected 11 GICS sectors")


def load_constituents(path):
    frame = pd.read_csv(path, dtype=str, keep_default_na=False)
    check_constituents(frame)
    return frame


def refresh_constituents(path, today):
    """Fetch the current list; on any problem fall back to the committed file."""
    import requests
    try:
        response = requests.get(WIKI_URL, headers={"User-Agent": USER_AGENT}, timeout=30)
        response.raise_for_status()
        frame = parse_constituents(response.text)
        frame["as_of"] = today
        log(f"Constituents refreshed: {len(frame)} members")
        return frame
    except Exception as error:  # the committed list is an acceptable substitute
        log(f"WARNING: constituent refresh failed ({error}); using the committed list")
        return load_constituents(path)


# ---------- prices ----------

def yahoo_download(tickers):
    import yfinance as yf
    raw = yf.download(tickers, start=START, interval="1d", auto_adjust=False, actions=False,
                      group_by="column", progress=False, threads=8, timeout=30)
    if raw is None or raw.empty:
        return pd.DataFrame()
    closes = raw["Adj Close"]
    return closes.to_frame(tickers[0]) if isinstance(closes, pd.Series) else closes


def download(tickers, fetch=yahoo_download, sleep=time.sleep):
    """Batched download. Tickers still missing after a pass are retried with backoff."""
    pieces, pending = {}, list(tickers)
    for attempt in range(ATTEMPTS):
        if attempt:
            delay = 15 * 2 ** (attempt - 1)
            log(f"{len(pending)} tickers missing; retrying in {delay}s")
            sleep(delay)
        for i in range(0, len(pending), BATCH_SIZE):
            batch = pending[i:i + BATCH_SIZE]
            try:
                frame = fetch(batch)
            except Exception as error:  # a failed batch is retried on the next pass
                log(f"Batch starting {batch[0]} failed: {error}")
                continue
            for ticker in batch:
                if ticker in frame.columns and frame[ticker].notna().any():
                    pieces[ticker] = frame[ticker].dropna()
            sleep(1)
        pending = [t for t in pending if t not in pieces]
        if not pending:
            break
    if not pieces:
        return pd.DataFrame()
    daily = pd.DataFrame(pieces)
    daily.index = pd.DatetimeIndex(daily.index).tz_localize(None).normalize()
    return daily.sort_index()


def drop_unfinished_day(daily, now_ny):
    """Remove today's bar when the US session has not clearly finished."""
    if daily.empty or now_ny.hour >= 17:
        return daily
    return daily[daily.index < pd.Timestamp(now_ny.date())]


def to_month_end(daily):
    """Last value per month. Rows carry the benchmark's last trading date in that month,
    so the final row is month-to-date and dated accordingly."""
    index = daily[INDEX_COL].dropna()
    daily = daily.loc[:index.index[-1]]  # never let stocks run past the benchmark
    # A price up to 5 sessions old may stand in at month end; anything older is a gap.
    on_calendar = daily.reindex(index.index).ffill(limit=5)
    dates = index.index.to_series().groupby(index.index.to_period("M")).max()
    return on_calendar.loc[dates.values]


# ---------- validation ----------

def find_jumps(monthly):
    """Tickers with a month-over-month ratio that looks like a missed split or bad print."""
    ratios = monthly / monthly.shift(1)
    bad = (ratios > JUMP_UP) | (ratios < JUMP_DOWN) | (monthly <= 0)
    return {t: str(bad.index[bad[t]][0].date()) for t in monthly.columns if bad[t].any()}


def validate(monthly, expected, today):
    """Check a fresh month-end table. Returns (clean table, missing, quarantined)."""
    index = monthly[INDEX_COL]
    if index.isna().any() or len(index) < MIN_BENCHMARK_MONTHS:
        raise ValidationError(f"benchmark history is incomplete ({len(index)} months)")
    if (index.pct_change().abs() > INDEX_JUMP).any() or (index <= 0).any():
        raise ValidationError("implausible monthly move in the benchmark")
    if monthly.index.to_period("M").to_series().diff().dropna().map(lambda d: d.n).ne(1).any():
        raise ValidationError("benchmark is missing whole months")
    age = (pd.Timestamp(today) - monthly.index[-1]).days
    if age > 7:
        raise ValidationError(f"newest benchmark price is {age} days old")

    # A member must have a price on the latest row to count as current.
    present = [t for t in expected if t in monthly.columns and pd.notna(monthly[t].iloc[-1])]
    missing = sorted(set(expected) - set(present))
    if len(missing) > MAX_MISSING_SHARE * len(expected):
        raise ValidationError(f"{len(missing)} of {len(expected)} members have no current price: {missing[:20]}")

    jumps = find_jumps(monthly[present])
    if len(jumps) > MAX_QUARANTINE_SHARE * len(expected):
        raise ValidationError(f"{len(jumps)} members have unexplained price jumps: {jumps}")
    keep = [t for t in present if t not in jumps]
    return monthly[[INDEX_COL] + keep], missing, jumps


def compare_with_previous(new, old, same_benchmark):
    """Guard against a silently degraded download."""
    if new.index[-1] < old.index[-1]:
        raise ValidationError("new data ends earlier than the last good data")
    if len(new) < len(old):
        raise ValidationError(f"row count fell from {len(old)} to {len(new)}")
    shared = [t for t in old.columns if t in new.columns and (t != INDEX_COL or same_benchmark)]
    before, after = int(old[shared].count().sum()), int(new[shared].count().sum())
    if after < before * (1 - MAX_CELL_DROP):
        raise ValidationError(f"price count for the same tickers fell from {before} to {after}")

    # Dividends rescale old adjusted prices but leave past monthly returns alone.
    old_full = old.iloc[:-1]  # the old final row was month-to-date
    new_aligned = new[shared].copy()
    new_aligned.index = new_aligned.index.to_period("M")
    old_aligned = old_full[shared].copy()
    old_aligned.index = old_aligned.index.to_period("M")
    new_aligned = new_aligned.reindex(old_aligned.index)
    gap = (new_aligned.pct_change(fill_method=None) - old_aligned.pct_change(fill_method=None)).abs()
    revised = [t for t in shared if (gap[t] > 0.05).any()]
    if INDEX_COL in revised or len(revised) > MAX_REVISED_SHARE * len(shared):
        raise ValidationError(f"past returns changed for {len(revised)} series: {revised[:20]}")
    if revised:
        log(f"WARNING: past returns were revised for {revised}")


# ---------- output ----------

def load_previous(data_dir):
    meta_path, prices_path = data_dir / "meta.json", data_dir / "prices_monthly.csv"
    if not (meta_path.exists() and prices_path.exists()):
        return None, None
    meta = json.loads(meta_path.read_text())
    if meta.get("status") != "ok":
        return None, None
    return meta, pd.read_csv(prices_path, index_col="date", parse_dates=["date"])


def format_price(value):
    if value is None or math.isnan(value):
        return ""
    # Six significant digits, never in exponent form.
    decimals = max(0, 5 - math.floor(math.log10(value)))
    text = f"{value:.{decimals}f}"
    return text.rstrip("0").rstrip(".") if "." in text else text


def write_outputs(data_dir, monthly, constituents, meta):
    """Write everything to a staging folder first, then swap the files in."""
    staging = data_dir / ".staging"
    staging.mkdir(parents=True, exist_ok=True)
    with open(staging / "prices_monthly.csv", "w", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["date", *monthly.columns])
        for date, row in zip(monthly.index, monthly.itertuples(index=False, name=None)):
            writer.writerow([date.date().isoformat(), *map(format_price, row)])
    constituents.to_csv(staging / "constituents.csv", index=False, lineterminator="\n")
    (staging / "meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    for name in ("prices_monthly.csv", "constituents.csv", "meta.json"):
        os.replace(staging / name, data_dir / name)
    staging.rmdir()


def fetch_benchmark(now_ny, fetch=yahoo_download, sleep=time.sleep):
    for ticker, label, is_proxy in BENCHMARKS:
        daily = drop_unfinished_day(download([ticker], fetch, sleep), now_ny)
        if ticker in daily and len(daily) > MIN_BENCHMARK_MONTHS * 20:
            age = (pd.Timestamp(now_ny.date()) - daily.index[-1]).days
            if age <= 7:
                return daily[ticker], {"ticker": ticker, "label": label, "is_proxy": is_proxy}
        log(f"WARNING: benchmark {ticker} unavailable or stale")
    raise ValidationError("no benchmark could be downloaded")


def build(data_dir, constituents, now_ny, accept_changes=False, fetch=yahoo_download, sleep=time.sleep):
    today = now_ny.date().isoformat()
    tickers = constituents["ticker"].tolist()
    series, benchmark = fetch_benchmark(now_ny, fetch, sleep)
    daily = drop_unfinished_day(download(tickers, fetch, sleep), now_ny)
    if daily.empty:
        raise ValidationError("no stock prices could be downloaded")
    daily = daily.join(series.rename(INDEX_COL), how="outer")

    monthly, missing, jumps = validate(to_month_end(daily), tickers, today)
    old_meta, old = load_previous(data_dir)
    if old is not None and not accept_changes:
        compare_with_previous(monthly, old, old_meta["benchmark"]["ticker"] == benchmark["ticker"])

    meta = {
        "status": "ok",
        "data_as_of": monthly.index[-1].date().isoformat(),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "benchmark": benchmark,
        "constituents_as_of": constituents["as_of"].iloc[0],
        "first_month": monthly.index[0].date().isoformat(),
        "rows": len(monthly),
        "constituents": len(tickers),
        "stocks_with_prices": monthly.shape[1] - 1,
        "price_count": int(monthly.count().sum()),
        "missing": missing,
        "quarantined": jumps,
    }
    write_outputs(data_dir, monthly, constituents, meta)
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--accept-changes", action="store_true",
                        help="skip the comparison with the last good files (all other checks still run)")
    args = parser.parse_args()
    now_ny = datetime.now(ZoneInfo("America/New_York"))
    try:
        constituents = refresh_constituents(DATA / "constituents.csv", now_ny.date().isoformat())
        meta = build(DATA, constituents, now_ny, args.accept_changes)
    except ValidationError as error:
        log(f"::error::Data not updated, last good files kept: {error}")
        return 1
    log(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
