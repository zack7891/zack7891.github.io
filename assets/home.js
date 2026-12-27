(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const press = (all, one) => all.forEach((b) => b.setAttribute("aria-pressed", String(b === one)));

  // Menu
  const menu = document.querySelector(".menu"), nav = $("nav");
  const setMenu = (open) => { nav.classList.toggle("open", open); menu.setAttribute("aria-expanded", String(open)); };
  menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
  nav.addEventListener("click", () => setMenu(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  const links = [...nav.children];
  const spy = new IntersectionObserver((seen) => seen.forEach((s) => {
    const link = links.find((a) => a.hash === "#" + s.target.id);
    if (link) link.classList.toggle("on", s.isIntersecting);
  }), { rootMargin: "-45% 0px -54% 0px" });
  document.querySelectorAll("main section, footer").forEach((s) => spy.observe(s));

  // The floating email button steps aside for the stock picker and the contact section
  const covered = new Set();
  const aside = new IntersectionObserver((seen) => {
    seen.forEach((s) => covered[s.isIntersecting ? "add" : "delete"](s.target));
    document.querySelector(".float").classList.toggle("off", covered.size > 0);
  });
  [$("contact"), $("deck"), document.querySelector(".pick")].forEach((el) => aside.observe(el));

  // Project picker: tap a tile, swipe, or use the arrows. It moves by itself until someone takes over.
  const deck = $("deck"), stage = $("tiles"), tiles = [...stage.children], size = tiles.length;
  let at = 0, dragged = false, timer = null;
  function turn(to) {
    at = (to + size) % size;
    tiles.forEach((t, i) => {
      let off = (i - at + size) % size;
      if (off > size / 2) off -= size;
      const away = Math.abs(off);
      t.style.setProperty("--o", off); t.style.setProperty("--a", Math.min(away, 4)); t.style.setProperty("--v", away > 2 ? 0 : 1);
      t.style.pointerEvents = away > 2 ? "none" : ""; t.tabIndex = off ? -1 : 0;
      t.setAttribute("aria-hidden", String(off !== 0));
      if (away < 4) t.firstElementChild.loading = "eager";
    });
    const now = tiles[at], open = $("deck-open");
    $("deck-t").textContent = now.dataset.t; $("deck-tag").textContent = now.dataset.tag;
    open.textContent = now.dataset.go; open.href = now.href; open.target = now.target; open.rel = now.rel;
  }
  function take(to) {
    clearInterval(timer);
    document.querySelector(".deck-name").setAttribute("aria-live", "polite");
    turn(to);
  }
  $("deck-prev").addEventListener("click", () => take(at - 1));
  $("deck-next").addEventListener("click", () => take(at + 1));
  deck.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") take(at - 1); else if (e.key === "ArrowRight") take(at + 1);
  });
  stage.addEventListener("dragstart", (e) => e.preventDefault());
  stage.addEventListener("pointerdown", (e) => {
    const x = e.clientX;
    dragged = false; clearInterval(timer);
    const end = (up) => {
      removeEventListener("pointerup", end); removeEventListener("pointercancel", end); stage.classList.remove("drag");
      const by = up.clientX - x;
      if (up.type === "pointerup" && Math.abs(by) > 30) { dragged = true; take(at + (by < 0 ? 1 : -1)); }
    };
    stage.classList.add("drag"); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
  stage.addEventListener("click", (e) => {
    const t = e.target.closest(".tile");
    if (dragged) { dragged = false; e.preventDefault(); return; }
    if (t && t !== tiles[at]) { e.preventDefault(); take(tiles.indexOf(t)); }
  });
  ["pointerenter", "focusin"].forEach((n) => deck.addEventListener(n, () => clearInterval(timer)));
  turn(0);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    timer = setInterval(() => { if (!document.hidden && scrollY < innerHeight / 2) turn(at + 1); }, 3500);
  }

  // Roles: change the line and bring up a matching project
  const roles = [...document.querySelectorAll(".roles button")];
  roles.forEach((b) => b.addEventListener("click", () => {
    press(roles, b); $("line").innerHTML = b.dataset.line; take(Number(b.dataset.tile));
  }));

  // Projects: the first seven until asked for more, or everything matching a filter
  const cards = [...$("grid").children], filters = [...document.querySelectorAll(".filters button")], more = $("more");
  let kind = "all", expanded = false;
  function show() {
    cards.forEach((c, i) => { c.hidden = kind === "all" ? !expanded && i > 6 : !c.dataset.f.split(" ").includes(kind); });
    more.hidden = kind !== "all" || expanded;
  }
  filters.forEach((b) => b.addEventListener("click", () => { kind = b.dataset.k; press(filters, b); show(); }));
  more.addEventListener("click", () => { expanded = true; show(); cards[7].querySelector("a").focus({ preventScroll: true }); });
  show();

  // Copy email
  $("copy").addEventListener("click", async () => {
    const email = "zchrybkr@gmail.com";
    try { await navigator.clipboard.writeText(email); $("copy").textContent = "Copied"; }
    catch (e) { $("copy").textContent = email; }
    setTimeout(() => { $("copy").textContent = "Copy email"; }, 2500);
  });

  // Figure on the stock project card, from the file the weekday data job writes
  fetch("/demos/sp500/data/summary.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
    $("stat-n").textContent = `${d.beat} of ${d.stocks}`;
    $("stat-t").textContent = `stocks beat the index over ${d.years} years, as of ${new Date(d.to + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`;
    $("meter").style.width = d.beat / d.stocks * 100 + "%";
    $("stat").hidden = false;
  }).catch(() => {});

  // Stock picker: loads the price file only when the section is close to the screen
  const picker = $("picker");
  new IntersectionObserver((seen, io) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    io.disconnect();
    const text = (u) => fetch(u).then((r) => (r.ok ? r.text() : Promise.reject()));
    Promise.all([text("/demos/sp500/data/prices_monthly.csv"), text("/demos/sp500/data/constituents.csv")])
      .then(startPicker).catch(() => { $("pick-name").textContent = "Prices could not be loaded. Please try again later."; });
  }, { rootMargin: "600px" }).observe(picker);

  function csvRow(line) { // names can hold quoted commas
    return [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"'));
  }

  function startPicker([prices, members]) {
    const head = prices.slice(0, prices.indexOf("\n")).split(",");
    const rows = prices.trim().split("\n").slice(1).map((l) => l.split(","));
    const stocks = members.trim().split("\n").slice(1).map(csvRow).filter((m) => head.includes(m[0])).map((m) => ({ t: m[0], n: m[1] }));
    const q = $("pick-q"), plot = $("pick-plot"), last = rows.length - 1;
    const money = (v) => "$" + Math.round(v).toLocaleString("en-US");
    const month = (d) => new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });
    let now = stocks.find((s) => s.t === "AAPL") || stocks[0], years = 10;

    $("pick-list").innerHTML = stocks.map((s) => `<option value="${s.t.replace("-", ".")}">${esc(s.n)}</option>`).join("");
    function esc(s) { return s.replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";"); }
    const button = (box, label, fn) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.addEventListener("click", fn); $(box).appendChild(b);
      return b;
    };
    const chips = ["AAPL", "NVDA", "AMZN", "KO", "DIS", "JPM"].filter((t) => stocks.some((s) => s.t === t))
      .map((t) => ({ t, b: button("pick-chips", t, () => choose(stocks.find((s) => s.t === t))) }));
    const spans = [1, 5, 10, 20].map((y) => ({ y, b: button("pick-years", y + "Y", () => { years = y; draw(); }) }));
    $("pick-any").addEventListener("click", () => choose(stocks[Math.floor(Math.random() * stocks.length)]));
    function choose(s) { now = s; q.value = ""; q.setCustomValidity(""); draw(); }
    function find(v, exact) {
      v = v.trim().toLowerCase().replace(".", "-");
      if (!v) return null;
      return stocks.find((s) => s.t.toLowerCase() === v) || (exact ? null :
        stocks.find((s) => s.n.toLowerCase().startsWith(v)) || stocks.find((s) => s.n.toLowerCase().includes(v)));
    }
    // A choice from the list applies at once; typed text waits for Enter
    q.addEventListener("input", (e) => {
      q.setCustomValidity("");
      const s = find(q.value, true);
      if (s && (!e.inputType || e.inputType === "insertReplacementText")) choose(s);
    });
    $("pick-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const s = find(q.value);
      if (s) { choose(s); q.blur(); return; }
      q.setCustomValidity("No S&P 500 company matches that."); q.reportValidity();
    });

    function draw() {
      const col = head.indexOf(now.t), want = Math.max(0, last - years * 12);
      let from = last;
      while (from > want && rows[from - 1][col]) from--;
      const pts = [];
      for (let i = from; i <= last; i++) pts.push({ d: rows[i][0], s: 1000 * rows[i][col] / rows[from][col], m: 1000 * rows[i][1] / rows[from][1] });
      const end = pts[pts.length - 1], won = end.s > end.m;
      chips.forEach((c) => c.b.setAttribute("aria-pressed", String(c.t === now.t)));
      spans.forEach((c) => c.b.setAttribute("aria-pressed", String(c.y === years)));
      $("pick-name").textContent = `${now.n} (${now.t.replace("-", ".")})`;
      $("pick-big").textContent = money(end.s);
      $("pick-text").innerHTML = `${won ? "<b>Yes, it beat the market.</b>" : "<b>No, the market did better.</b>"} The S&amp;P 500 turned $1,000 into <b>${money(end.m)}</b> since ${month(pts[0].d)}${from > want ? `, when this stock's prices begin` : ""}.`;

      const W = Math.max(280, plot.clientWidth), H = W < 480 ? 230 : 300, R = 62, T = 14, B = 26;
      const hi = Math.max(...pts.map((p) => Math.max(p.s, p.m))), lo = Math.min(...pts.map((p) => Math.min(p.s, p.m)));
      const X = (i) => i / Math.max(1, pts.length - 1) * (W - R), Y = (v) => T + (hi - v) / (hi - lo || 1) * (H - T - B);
      const path = (k) => pts.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p[k]).toFixed(1)).join("");
      let ys = Y(end.s), ym = Y(end.m);
      if (Math.abs(ys - ym) < 18) { const mid = (ys + ym) / 2, s = ys <= ym ? -9 : 9; ys = mid + s; ym = mid - s; }
      const color = won ? "#5fd394" : "#ff9d78";
      plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(now.n)} grew $1,000 to ${money(end.s)}; the S&amp;P 500 grew it to ${money(end.m)}">
        <line x1="0" x2="${W - R}" y1="${Y(1000)}" y2="${Y(1000)}" stroke="#3a4a42" stroke-dasharray="3 5"/>
        <path d="${path("m")}" fill="none" stroke="#a3b0a9" stroke-width="2"/>
        <path class="draw" pathLength="1" d="${path("s")}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
        <text class="end" x="${W - R + 8}" y="${ys + 5}">${esc(now.t.replace("-", "."))}</text><text x="${W - R + 8}" y="${ym + 5}">S&amp;P 500</text>
        <text x="0" y="${H - 4}">${month(pts[0].d)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${month(end.d)}</text>
        <g id="pick-hover" visibility="hidden"><line y1="${T}" y2="${H - B}" stroke="#6d7c74"/><circle r="5" fill="${color}"/><circle r="4" fill="#a3b0a9"/></g></svg>`;
      const hover = $("pick-hover"), [rule, a, b] = hover.children;
      const name = $("pick-name").textContent;
      const svg = plot.firstElementChild;
      svg.addEventListener("pointermove", at); svg.addEventListener("pointerdown", at);
      svg.addEventListener("pointerleave", () => { hover.setAttribute("visibility", "hidden"); $("pick-name").textContent = name; $("pick-big").textContent = money(end.s); });
      function at(e) {
        const box = svg.getBoundingClientRect();
        const i = Math.max(0, Math.min(pts.length - 1, Math.round((e.clientX - box.left) / box.width * W / (W - R) * (pts.length - 1)))), p = pts[i];
        hover.setAttribute("visibility", "visible");
        rule.setAttribute("x1", X(i)); rule.setAttribute("x2", X(i));
        a.setAttribute("cx", X(i)); a.setAttribute("cy", Y(p.s)); b.setAttribute("cx", X(i)); b.setAttribute("cy", Y(p.m));
        $("pick-name").textContent = `${month(p.d)} (S&P 500: ${money(p.m)})`; $("pick-big").textContent = money(p.s);
      }
    }
    let width = plot.clientWidth;
    addEventListener("resize", () => { if (plot.clientWidth !== width) { width = plot.clientWidth; draw(); } });
    draw();
  }
})();
