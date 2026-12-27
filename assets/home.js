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

  // The floating email button steps aside for the contact section
  new IntersectionObserver(([s]) => document.querySelector(".float").classList.toggle("off", s.isIntersecting)).observe($("contact"));

  // Roles
  const roles = [...document.querySelectorAll(".roles button")];
  roles.forEach((b) => b.addEventListener("click", () => { press(roles, b); $("line").innerHTML = b.dataset.line; }));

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

  // Hero histogram and project figure, from the file the weekday data job writes
  fetch("/demos/sp500/data/summary.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
    const top = Math.max(...d.bins), last = d.bins.length - 1, bars = $("bars"), cap = $("cap");
    const rest = `<span>Only <b>${d.beat} of ${d.stocks}</b> S&amp;P 500 stocks beat the index over ${d.years} years. <a href="/demos/sp500/">See which ones</a></span>`;
    cap.innerHTML = rest;
    bars.innerHTML = d.bins.map((n, i) =>
      `<i class="${d.low + i >= 0 ? "up" : ""}" style="--n:${i};--h:${n ? Math.max(2, n / top * 100) : 0}%"></i>`).join("");
    let on = null;
    function pick(x) {
      const box = bars.getBoundingClientRect();
      const i = Math.min(last, Math.max(0, Math.floor((x - box.left) / box.width * d.bins.length)));
      if (on) on.classList.remove("on");
      on = bars.children[i]; on.classList.add("on");
      const low = d.low + i, up = low >= 0, a = up ? low : -low - 1, b = a + 1;
      const range = i === 0 ? `${a} points or more` : i === last ? `${a} points or more` : `${a} to ${b} points`;
      const n = d.bins[i];
      cap.innerHTML = `<span><b>${n}</b> ${n === 1 ? "stock" : "stocks"} ${up ? "beat" : "trailed"} the index by <b>${range}</b> a year</span>`;
    }
    bars.addEventListener("pointermove", (e) => pick(e.clientX));
    bars.addEventListener("pointerdown", (e) => pick(e.clientX));
    bars.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      if (on) on.classList.remove("on");
      on = null; cap.innerHTML = rest;
    });
    $("chart").hidden = false;
    $("stat-n").textContent = `${d.beat} of ${d.stocks}`;
    $("stat-t").textContent = `stocks beat the index over ${d.years} years, as of ${new Date(d.to + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`;
    $("meter").style.width = d.beat / d.stocks * 100 + "%";
    $("stat").hidden = false;
  }).catch(() => {});
})();
