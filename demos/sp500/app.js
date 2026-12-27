(function () {
  "use strict";
  const C = window.Calc;
  const $ = (id) => document.getElementById(id);
  const SMALL_SAMPLE_YEARS = 5;
  const STALE_DAYS = 7;

  let data = null;          // { meta, dates, index, stocks: [{ticker, name, sector, prices}] }
  let shown = [];           // analysed rows currently in the table
  let sort = { key: "hitRate", dir: -1 };
  let preset = "10";
  let openRow = null;

  // ---------- formatting ----------
  const pct = (x, digits = 1) => (x == null ? "n/a" : (x * 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + "%");
  const signed = (x) => (x == null ? "n/a" : (x > 0 ? "+" : "") + pct(x));
  const longDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
  const monthYear = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short" });
  const dollars = (x) => "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // ---------- table columns ----------
  const COLUMNS = [
    { key: "ticker", label: "Ticker", text: true, value: (r) => r.stock.ticker },
    { key: "name", label: "Name", text: true, value: (r) => r.stock.name },
    { key: "sector", label: "Sector", text: true, value: (r) => r.stock.sector },
    { key: "hitRate", label: "Hit rate", value: (r) => r.hitRate, show: (r) => (r.hitRate == null ? "n/a" : `${pct(r.hitRate, 0)} (${r.hits} of ${r.periods})`) },
    { key: "periods", label: "Periods", value: (r) => r.periods, show: (r) => String(r.periods) },
    { key: "beat", label: "Beat index", value: (r) => Number(r.beat), show: (r) => (r.beat ? (r.moreRisk ? "Yes, with more risk" : "Yes") : "No") },
    { key: "totalReturn", label: "Total return", value: (r) => r.totalReturn, show: (r) => pct(r.totalReturn) },
    { key: "excess", label: "Excess return", value: (r) => r.excess, show: (r) => signed(r.excess) },
    { key: "cagr", label: "CAGR", value: (r) => r.cagr, show: (r) => pct(r.cagr) },
    { key: "excessCagr", label: "Excess CAGR", value: (r) => r.excessCagr, show: (r) => signed(r.excessCagr) },
    { key: "volatility", label: "Volatility", risk: true, value: (r) => r.risk && r.risk.volatility, show: (r) => pct(r.risk && r.risk.volatility) },
    { key: "drawdown", label: "Max drawdown", risk: true, value: (r) => r.risk && r.risk.drawdown, show: (r) => pct(r.risk && r.risk.drawdown) },
    { key: "beta", label: "Beta", risk: true, value: (r) => r.risk && r.risk.beta, show: (r) => (r.risk && r.risk.beta != null ? r.risk.beta.toFixed(2) : "n/a") },
  ];
  const visibleColumns = () => COLUMNS.filter((c) => !c.risk || $("risk").checked);

  function compare(a, b) {
    const column = COLUMNS.find((c) => c.key === sort.key);
    const x = column.value(a), y = column.value(b);
    if (x == null || y == null) {
      if (x != null || y != null) return x == null ? 1 : -1; // blanks last either way
    } else if (x !== y) {
      return sort.dir * (column.text ? x.localeCompare(y) : x - y);
    }
    return b.excess - a.excess || a.stock.ticker.localeCompare(b.stock.ticker);
  }

  // ---------- loading ----------
  function showMessage(title, text) {
    $("message").replaceChildren(el("h2", { textContent: title }), el("p", { textContent: text }));
    $("message").hidden = false;
    $("app").hidden = true;
  }

  async function get(path) {
    const response = await fetch(path, { cache: "no-cache" });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.text();
  }

  async function load() {
    try {
      const meta = JSON.parse(await get("data/meta.json"));
      if (meta.status !== "ok") {
        $("asof").textContent = "Data as of: not yet generated";
        showMessage("Data not yet generated", "No market data has been collected yet, so there is nothing to show. Results appear here after the \"Update data\" workflow has run for the first time.");
        return;
      }
      const [prices, members] = await Promise.all([get("data/prices_monthly.csv"), get("data/constituents.csv")]);
      data = assemble(meta, C.parseCsv(prices), C.parseCsv(members));
    } catch (error) {
      $("asof").textContent = "Data as of: unavailable";
      showMessage("Data could not be loaded", `Try reloading the page. If you opened the file directly, serve the folder over HTTP instead. (${error.message})`);
      return;
    }
    start();
  }

  function assemble(meta, rows, members) {
    const [header, ...body] = rows;
    if (body.length !== meta.rows || header.length !== meta.stocks_with_prices + 2) throw new Error("data files do not match each other");
    const info = new Map(members.slice(1).map((m) => [m[0], m]));
    const column = (i) => body.map((r) => (r[i] === "" ? null : Number(r[i])));
    return {
      meta,
      dates: body.map((r) => r[0]),
      index: column(1),
      stocks: header.slice(2).map((ticker, i) => {
        const [, name, sector] = info.get(ticker);
        return { ticker, name, sector, prices: column(i + 2) };
      }),
    };
  }

  // ---------- calculation ----------
  function currentWindow() {
    const first = $("start").value, last = $("end").value;
    if (!first || !last) return { error: "Choose a start and an end date." };
    const end = C.rowOnOrBefore(data.dates, last);
    const from = Math.max(0, C.rowOnOrBefore(data.dates, first));
    if (end <= from) return { error: "The end date must be at least one month-end after the start date." };
    return { from, end };
  }

  function update() {
    const range = currentWindow();
    for (const button of document.querySelectorAll("[data-preset]")) button.setAttribute("aria-pressed", String(button.dataset.preset === preset));
    if (range.error) {
      shown = [];
      $("headline").textContent = range.error;
      $("context").textContent = $("excluded").textContent = "";
      $("warning").hidden = true;
      return renderTable();
    }
    const { from, end } = range, { dates, index } = data;
    const mode = $("mode").value, history = $("history").value, sector = $("sector").value;
    const threshold = Math.min(100, Math.max(0, Number($("threshold").value) || 0)) / 100;

    const pool = data.stocks.filter((s) => !sector || s.sector === sector);
    const eligible = [];
    for (const stock of pool) {
      const result = C.analyze(stock.prices, index, dates, from, end, mode);
      // Allow a couple of days of slack: month-ends are not exactly a year apart.
      if (result && (result.fullWindow || (history !== "full" && result.years >= Number(history) - 0.02))) eligible.push(Object.assign(result, { stock }));
    }
    const benchmark = C.analyze(index, index, dates, from, end, mode);
    const passes = (r) => r.hitRate !== null && r.hitRate >= threshold - 1e-9;
    const noPeriods = benchmark.periods === 0;
    const passing = eligible.filter(passes);
    shown = ($("passing").checked && !noPeriods ? passing : eligible).sort(compare);

    // Headline
    const unit = mode === "rolling" ? "rolling 12-month window" : "calendar year";
    const beatCount = eligible.filter((r) => r.beat).length;
    const where = sector ? ` in ${sector}` : "";
    $("headline").replaceChildren(
      el("strong", { textContent: `${noPeriods ? beatCount : passing.length} of ${eligible.length}` }),
      noPeriods ? ` current members${where} beat the index over this period`
        : ` current members${where} beat the index in at least ${pct(threshold, 0)} of ${unit}s`,
    );
    const parts = [`${longDate(dates[from])} to ${longDate(dates[end])}${noPeriods ? "" : `, ${plural(benchmark.periods, unit)}`}.`];
    if (!noPeriods) parts.push(`${beatCount} of ${eligible.length} beat it over the period as a whole.`);
    let indexText = `The index returned ${pct(benchmark.totalReturn)}`;
    if (benchmark.cagr !== null) indexText += ` (${pct(benchmark.cagr)} a year)`;
    if ($("risk").checked && benchmark.risk) indexText += `, with ${pct(benchmark.risk.volatility)} volatility and a ${pct(benchmark.risk.drawdown)} max drawdown`;
    parts.push(indexText + ".");
    $("context").textContent = parts.join(" ");

    // Small samples. Overlapping windows are judged by the years they span.
    const spanned = mode === "rolling" ? (benchmark.periods + 11) / 12 : benchmark.periods;
    let warning = "";
    if (noPeriods) warning = `This period contains no full ${unit}, so there is no hit rate and the threshold is not applied. Choose a longer period to judge consistency.`;
    else if (spanned < SMALL_SAMPLE_YEARS) warning = `Small sample: only ${plural(benchmark.periods, unit)}${mode === "rolling" ? ", which overlap" : ""}. A high hit rate here could easily be luck.`;
    else if (eligible.some((r) => !r.fullWindow)) warning = "Some stocks have a shorter history than the period. Check the number of periods beside each hit rate.";
    $("warning").textContent = warning;
    $("warning").hidden = !warning;

    const notes = [];
    if (pool.length > eligible.length) notes.push(`${plural(pool.length - eligible.length, "member")} left out for too little price history in this period.`);
    const { missing, quarantined } = data.meta;
    if (missing.length) notes.push(`No price data for: ${missing.join(", ")}.`);
    if (Object.keys(quarantined).length) notes.push(`Removed because of a suspicious price jump: ${Object.keys(quarantined).join(", ")}.`);
    $("excluded").textContent = notes.join(" ");
    renderTable();
  }

  // ---------- table ----------
  function renderTable() {
    const columns = visibleColumns();
    $("sort").value = ["hitRate", "excess", "ticker"].includes(sort.key) ? sort.key : "";
    $("results").tHead.replaceChildren(el("tr", {}, ...columns.map((c) => {
      const button = el("button", { type: "button", textContent: c.label });
      button.dataset.sort = c.key;
      const th = el("th", { scope: "col", className: c.text ? "text" : "" }, button);
      if (c.key === sort.key) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending");
      return th;
    })));
    $("results").tBodies[0].replaceChildren(...shown.map((r, i) => {
      const row = el("tr", {}, ...columns.map((c) => {
        if (c.key === "ticker") {
          const button = el("button", { type: "button", className: "link", textContent: r.stock.ticker });
          button.setAttribute("aria-label", `${r.stock.ticker}, show charts`);
          return el("th", { scope: "row", className: "text" }, button);
        }
        const cell = el("td", { className: c.text ? "text" : "", textContent: c.show ? c.show(r) : c.value(r) });
        if (c.key === "name" && !r.fullWindow) cell.append(el("span", { className: "since", textContent: ` since ${monthYear(data.dates[r.first])}` }));
        return cell;
      }));
      row.dataset.row = i;
      return row;
    }));
    $("rowcount").textContent = shown.length ? `Showing ${plural(shown.length, "stock")}. Select one to see its charts.` : "No stocks match these settings.";
    $("export").disabled = !shown.length;
  }

  function setSort(key) {
    if (!key) return;
    const text = COLUMNS.find((c) => c.key === key).text;
    sort = { key, dir: sort.key === key ? -sort.dir : text ? 1 : -1 };
    shown.sort(compare);
    renderTable();
  }

  function exportCsv() {
    const { dates, meta } = data, columns = visibleColumns();
    const raw = (c, r) => {
      const v = c.key === "beat" ? (r.beat ? "yes" : "no") : c.value(r);
      return v == null ? "" : typeof v === "number" ? Number(v.toFixed(6)) : v;
    };
    const rows = [
      [...columns.map((c) => c.key), "beat_with_more_risk", "start", "end", "benchmark", "hit_rate_basis"],
      ...shown.map((r) => [...columns.map((c) => raw(c, r)), r.moreRisk ? "yes" : "no", dates[r.first], dates[r.end], meta.benchmark.ticker, $("mode").value]),
    ];
    const url = URL.createObjectURL(new Blob([C.toCsv(rows)], { type: "text/csv" }));
    el("a", { href: url, download: `beat-sp500-${dates[shown[0].end]}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- charts ----------
  function svg(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (text != null) node.textContent = text;
    return node;
  }

  function niceTicks(min, max, count) {
    const rough = (max - min) / count, power = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 5, 10].find((m) => m * power >= rough) * power;
    const ticks = [];
    for (let t = Math.floor(min / step); t <= Math.ceil(max / step - 1e-9); t++) ticks.push(t * step);
    return ticks;
  }

  function showTooltip(event, title, lines) {
    const tip = $("tooltip");
    tip.replaceChildren(el("div", { className: "tip-title", textContent: title }), ...lines.map(([value, label, key]) =>
      el("div", {}, ...(key ? [el("i", { className: `key ${key}` })] : []), el("strong", { textContent: value }), ` ${label}`)));
    tip.hidden = false;
    $("detail").append(tip); // a modal dialog covers anything outside it
    const box = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(event.clientX + 12, innerWidth - box.width - 8)) + "px";
    tip.style.top = Math.max(8, event.clientY - box.height - 12) + "px";
  }
  const hideTooltip = () => { $("tooltip").hidden = true; };

  function chartFrame(container, height, label) {
    const width = Math.max(280, container.clientWidth);
    const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": label });
    container.replaceChildren(root);
    root.addEventListener("pointerleave", hideTooltip);
    return { root, width, height, left: 52, right: width - 12, top: 12, bottom: height - 26 };
  }

  function drawBars(r) {
    const f = chartFrame($("bars"), 220, `Yearly excess return of ${r.stock.ticker} over the index. Figures are in the table below.`);
    const values = r.calendar.map((p) => p.excess);
    const ticks = niceTicks(Math.min(0, ...values), Math.max(0.01, ...values), 4);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const y = (v) => f.bottom - ((v - lo) / (hi - lo)) * (f.bottom - f.top);
    for (const t of ticks) {
      f.root.append(svg("line", { x1: f.left, x2: f.right, y1: y(t), y2: y(t), class: Math.abs(t) < 1e-9 ? "axis" : "grid" }),
        svg("text", { x: f.left - 8, y: y(t) + 4, "text-anchor": "end" }, pct(t, hi - lo < 0.05 ? 1 : 0)));
    }
    const slot = (f.right - f.left) / values.length, w = Math.min(24, Math.max(3, slot - 2));
    const every = Math.ceil(38 / slot);
    r.calendar.forEach((p, i) => {
      const x = f.left + slot * i + (slot - w) / 2, up = p.excess >= 0;
      const h = Math.abs(y(p.excess) - y(0)), c = Math.min(4, h, w / 2), s = up ? -1 : 1;
      const path = `M${x},${y(0)}v${s * (h - c)}q0,${s * c} ${c},${s * c}h${w - 2 * c}q${c},0 ${c},${-s * c}v${-s * (h - c)}z`;
      f.root.append(svg("path", { d: path, class: `${up ? "up" : "down"}${p.complete ? "" : " partial"}` }));
      if (i % every === 0) f.root.append(svg("text", { x: x + w / 2, y: f.height - 8, "text-anchor": "middle" }, p.label + (p.complete ? "" : "*")));
      const hit = svg("rect", { x: f.left + slot * i, y: f.top, width: slot, height: f.bottom - f.top, class: "hit" });
      hit.addEventListener("pointermove", (e) => showTooltip(e, p.label + (p.complete ? "" : " (part year)"),
        [[signed(p.excess), "excess"], [pct(p.stock), r.stock.ticker], [pct(p.index), "index"]]));
      f.root.append(hit);
    });
    $("bars-note").textContent = "Green: beat the index. Orange: trailed it." + (r.calendar.some((p) => !p.complete) ? " Paler bars are part years and do not count toward the calendar-year hit rate." : "");
  }

  function drawGrowth(r) {
    const { dates, index } = data, rows = [];
    for (let i = r.first; i <= r.end; i++) rows.push({ date: dates[i], stock: r.stock.prices[i] / r.stock.prices[r.first], index: index[i] / index[r.first] });
    const all = rows.flatMap((p) => [p.stock, p.index]), min = Math.min(...all), max = Math.max(...all);
    const log = max / min > 10; // otherwise a big winner flattens the index line
    const f = chartFrame($("growth"), 260, `Growth of one dollar in ${r.stock.ticker} and in the index`);
    let ticks;
    if (log) {
      const steps = max / min > 200 ? [1] : [1, 2, 5];
      ticks = [];
      for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) for (const m of steps) ticks.push(m * Math.pow(10, e));
      const below = ticks.filter((t) => t <= min).length - 1, above = ticks.findIndex((t) => t >= max);
      ticks = ticks.slice(Math.max(0, below), above + 1);
    } else ticks = niceTicks(min, max, 5);
    const scale = log ? Math.log : (v) => v;
    const lo = scale(ticks[0]), hi = scale(ticks[ticks.length - 1]);
    const y = (v) => f.bottom - ((scale(v) - lo) / (hi - lo)) * (f.bottom - f.top);
    const x = (i) => f.left + (i / (rows.length - 1)) * (f.right - f.left);
    for (const t of ticks) {
      f.root.append(svg("line", { x1: f.left, x2: f.right, y1: y(t), y2: y(t), class: "grid" }),
        svg("text", { x: f.left - 8, y: y(t) + 4, "text-anchor": "end" }, "$" + Number(t.toPrecision(3)).toLocaleString("en-US", { notation: t >= 10000 ? "compact" : "standard" })));
    }
    const marks = Math.min(rows.length, Math.floor((f.right - f.left) / 90));
    for (let k = 0; k < marks; k++) {
      const i = marks === 1 ? 0 : Math.round((k * (rows.length - 1)) / (marks - 1));
      f.root.append(svg("text", { x: x(i), y: f.height - 8, "text-anchor": k === 0 ? "start" : k === marks - 1 ? "end" : "middle" }, monthYear(rows[i].date)));
    }
    for (const key of ["index", "stock"]) f.root.append(svg("polyline", { points: rows.map((p, i) => `${x(i)},${y(p[key])}`).join(" "), class: `line ${key}` }));
    const cross = svg("line", { y1: f.top, y2: f.bottom, class: "cross", visibility: "hidden" });
    const hit = svg("rect", { x: f.left, y: f.top, width: f.right - f.left, height: f.bottom - f.top, class: "hit" });
    hit.addEventListener("pointermove", (e) => {
      const px = e.clientX - f.root.getBoundingClientRect().left;
      const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - f.left) / (f.right - f.left)) * (rows.length - 1))));
      cross.setAttribute("x1", x(i));
      cross.setAttribute("x2", x(i));
      cross.setAttribute("visibility", "visible");
      showTooltip(e, longDate(rows[i].date), [[dollars(rows[i].stock), r.stock.ticker, "stock"], [dollars(rows[i].index), "Index", "index"]]);
    });
    f.root.addEventListener("pointerleave", () => cross.setAttribute("visibility", "hidden"));
    f.root.append(cross, hit);
    const last = rows[rows.length - 1];
    $("growth-title").textContent = `Growth of $1${log ? " (log scale)" : ""}`;
    $("legend").replaceChildren(
      el("span", {}, el("i", { className: "key stock" }), `${r.stock.ticker} ${dollars(last.stock)}`),
      el("span", {}, el("i", { className: "key index" }), `${data.meta.benchmark.is_proxy ? "SPY (index proxy)" : "S&P 500 Total Return"} ${dollars(last.index)}`));
  }

  function openDetail(r) {
    openRow = r;
    $("detail-title").textContent = `${r.stock.ticker}: ${r.stock.name}`;
    const rate = r.hitRate == null ? "No full periods to count" : `Hit rate ${pct(r.hitRate, 0)} (${r.hits} of ${r.periods} ${$("mode").value === "rolling" ? "rolling windows" : "calendar years"})`;
    $("detail-sub").textContent = `${r.stock.sector}. ${longDate(data.dates[r.first])} to ${longDate(data.dates[r.end])}. ${rate}. Excess return ${signed(r.excess)}${r.moreRisk ? ", with more risk than the index" : ""}.`;
    const head = el("tr", {}, ...["Year", r.stock.ticker, "Index", "Excess"].map((t) => el("th", { scope: "col", textContent: t })));
    $("yearly").replaceChildren(el("thead", {}, head), el("tbody", {}, ...r.calendar.map((p) => el("tr", {},
      el("th", { scope: "row", textContent: p.label + (p.complete ? "" : " (part)") }),
      ...[pct(p.stock), pct(p.index), signed(p.excess)].map((t) => el("td", { textContent: t }))))));
    if (!$("detail").open) $("detail").showModal();
    $("detail").scrollTop = 0;
    drawBars(r);
    drawGrowth(r);
  }

  // ---------- start ----------
  function applyPreset(name) {
    preset = name;
    const end = data.dates.length - 1;
    $("start").value = data.dates[C.presetStart(data.dates, end, name)];
    $("end").value = data.dates[end];
    update();
  }

  function start() {
    const { meta, dates } = data;
    const age = Math.floor((Date.now() - Date.parse(meta.data_as_of)) / 86400000);
    $("asof").textContent = `Data as of ${longDate(meta.data_as_of)}. Benchmark: ${meta.benchmark.label}. Member list as of ${longDate(meta.constituents_as_of)}.` +
      (age > STALE_DAYS ? ` This data is ${age} days old; the daily update may have stopped.` : "");
    for (const id of ["start", "end"]) { $(id).min = dates[0]; $(id).max = dates[dates.length - 1]; }
    $("sector").append(...[...new Set(data.stocks.map((s) => s.sector))].sort().map((s) => el("option", { value: s, textContent: s })));

    $("controls").addEventListener("submit", (e) => e.preventDefault());
    $("controls").addEventListener("click", (e) => { if (e.target.dataset.preset) applyPreset(e.target.dataset.preset); });
    for (const id of ["start", "end"]) $(id).addEventListener("change", () => { preset = null; update(); });
    for (const id of ["mode", "threshold", "history", "sector", "passing", "risk"]) $(id).addEventListener("change", update);
    $("sort").addEventListener("change", (e) => { sort.key = null; setSort(e.target.value); });
    $("export").addEventListener("click", exportCsv);
    $("results").tHead.addEventListener("click", (e) => {
      const key = e.target.dataset.sort;
      if (!key) return;
      setSort(key);
      $("results").querySelector(`[data-sort="${key}"]`).focus();
    });
    $("results").tBodies[0].addEventListener("click", (e) => {
      const row = e.target.closest("tr");
      if (row) openDetail(shown[row.dataset.row]);
    });
    $("close").addEventListener("click", () => $("detail").close());
    $("detail").addEventListener("click", (e) => { if (e.target === $("detail")) $("detail").close(); });
    $("detail").addEventListener("close", () => { openRow = null; hideTooltip(); });
    window.addEventListener("resize", () => { if (openRow) { drawBars(openRow); drawGrowth(openRow); } });

    $("app").hidden = false;
    applyPreset(preset);
  }

  load();
})();
