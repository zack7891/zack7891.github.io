/* Pure calculations. No DOM access, so Node can test this file directly.
   Prices are month-end adjusted closes. Dates are "YYYY-MM-DD" strings. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MIN_RISK_MONTHS = 12;
  const MIN_CAGR_YEARS = 0.95; // annualizing a shorter window exaggerates it
  const ROLLING_MONTHS = 12;

  const totalReturn = (from, to) => to / from - 1;
  const excessReturn = (stock, index) => (1 + stock) / (1 + index) - 1;
  const yearsBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * 86400000);
  const cagr = (total, years) => (years >= MIN_CAGR_YEARS ? Math.pow(1 + total, 1 / years) - 1 : null);

  /** Share of periods with a positive excess return; null when there are none. */
  function hitRate(excesses) {
    return excesses.length ? excesses.filter((x) => x > 0).length / excesses.length : null;
  }

  function periodReturns(prices) {
    const out = [];
    for (let i = 1; i < prices.length; i++) out.push(prices[i] / prices[i - 1] - 1);
    return out;
  }

  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

  /** Sample covariance; covariance(x, x) is the sample variance. */
  function covariance(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    return xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i] - my), 0) / (xs.length - 1);
  }

  /** Standard deviation of monthly returns, scaled to a year. */
  function annualizedVolatility(returns) {
    return returns.length < 2 ? null : Math.sqrt(covariance(returns, returns) * 12);
  }

  /** Largest peak-to-trough fall, as a negative number (0 if there was none). */
  function maxDrawdown(prices) {
    let peak = -Infinity, worst = 0;
    for (const p of prices) {
      peak = Math.max(peak, p);
      worst = Math.min(worst, p / peak - 1);
    }
    return worst;
  }

  function beta(stockReturns, indexReturns) {
    if (stockReturns.length < 2) return null;
    const variance = covariance(indexReturns, indexReturns);
    return variance > 0 ? covariance(stockReturns, indexReturns) / variance : null;
  }

  /** True when no weekday remains in the month after this date. */
  function isMonthComplete(date) {
    const d = new Date(date + "T00:00:00Z"), month = d.getUTCMonth();
    do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return d.getUTCMonth() !== month;
  }

  /** Calendar years between two row numbers. Years cut short by the window are marked incomplete. */
  function calendarPeriods(dates, start, end) {
    const periods = [];
    const isDecember = (i) => dates[i].slice(5, 7) === "12";
    let from = start;
    for (let i = start + 1; i <= end; i++) {
      if (!isDecember(i) && i !== end) continue;
      periods.push({
        label: dates[i].slice(0, 4), from, to: i,
        complete: isDecember(from) && isDecember(i) && isMonthComplete(dates[i]),
      });
      from = i;
    }
    return periods;
  }

  /** Overlapping 12-month windows, one ending at each complete month. */
  function rollingPeriods(dates, start, end) {
    const periods = [];
    for (let to = start + ROLLING_MONTHS; to <= end; to++) {
      if (isMonthComplete(dates[to])) periods.push({ label: dates[to].slice(0, 7), from: to - ROLLING_MONTHS, to, complete: true });
    }
    return periods;
  }

  /** Last row dated on or before the given date, or -1. */
  function rowOnOrBefore(dates, date) {
    let row = -1;
    for (let i = 0; i < dates.length && dates[i] <= date; i++) row = i;
    return row;
  }

  /** Start row for a preset window ending at `end`. */
  function presetStart(dates, end, preset) {
    if (preset === "YTD") return Math.max(0, rowOnOrBefore(dates, Number(dates[end].slice(0, 4)) - 1 + "-12-31"));
    return Math.max(0, end - 12 * parseInt(preset, 10)); // one row per month
  }

  /** First row of the unbroken run of prices that ends at `end`, not before `start`. */
  function firstUsableRow(prices, start, end) {
    if (prices[end] == null) return -1;
    let row = end;
    while (row > start && prices[row - 1] != null) row--;
    return row;
  }

  function risk(stock, index, dates, start, end) {
    const last = isMonthComplete(dates[end]) ? end : end - 1; // skip a part-month return
    if (last - start < MIN_RISK_MONTHS) return null;
    const s = periodReturns(stock.slice(start, last + 1)), m = periodReturns(index.slice(start, last + 1));
    return {
      volatility: annualizedVolatility(s), indexVolatility: annualizedVolatility(m),
      drawdown: maxDrawdown(stock.slice(start, end + 1)), indexDrawdown: maxDrawdown(index.slice(start, end + 1)),
      beta: beta(s, m),
    };
  }

  /** All metrics for one stock. Stock and index are always measured over the same rows. */
  function analyze(stock, index, dates, start, end, mode) {
    const first = firstUsableRow(stock, start, end);
    if (first < 0 || first >= end) return null;
    const years = yearsBetween(dates[first], dates[end]);
    const stockTotal = totalReturn(stock[first], stock[end]);
    const indexTotal = totalReturn(index[first], index[end]);
    const measure = (p) => {
      const s = totalReturn(stock[p.from], stock[p.to]), m = totalReturn(index[p.from], index[p.to]);
      return Object.assign({ stock: s, index: m, excess: excessReturn(s, m) }, p);
    };
    const calendar = calendarPeriods(dates, first, end).map(measure);
    const counted = mode === "rolling" ? rollingPeriods(dates, first, end).map(measure) : calendar.filter((p) => p.complete);
    const stockCagr = cagr(stockTotal, years), indexCagr = cagr(indexTotal, years);
    const excess = excessReturn(stockTotal, indexTotal);
    const r = risk(stock, index, dates, first, end);
    return {
      first, end, years, fullWindow: first === start, calendar,
      periods: counted.length, hits: counted.filter((p) => p.excess > 0).length,
      hitRate: hitRate(counted.map((p) => p.excess)),
      totalReturn: stockTotal, indexReturn: indexTotal, excess, beat: excess > 0,
      cagr: stockCagr, indexCagr, excessCagr: stockCagr === null ? null : excessReturn(stockCagr, indexCagr),
      risk: r,
      moreRisk: excess > 0 && r !== null && (r.volatility > r.indexVolatility || r.drawdown < r.indexDrawdown),
    };
  }

  /** Small CSV reader with support for quoted fields. */
  function parseCsv(text) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') field += c;
        else if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function toCsv(rows) {
    const cell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
  }

  return {
    totalReturn, excessReturn, yearsBetween, cagr, hitRate, periodReturns, annualizedVolatility, maxDrawdown, beta,
    isMonthComplete, calendarPeriods, rollingPeriods, rowOnOrBefore, presetStart, firstUsableRow, analyze, parseCsv, toCsv,
  };
});
