(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), KEY = "triplog.v1";
  const TYPES = { Sight: "#6c5bd4", Food: "#c2481c", Nature: "#168a55", Lodging: "#0b76ad", Other: "#56625c" };
  const color = (s) => TYPES[s.type] || TYPES.Other;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const node = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };

  // Well-known places, with approximate coordinates and made-up times
  const SAMPLE = [
    [38.8899, -77.0091, "US Capitol", "Sight", "09:30", "Start at the east end of the Mall."],
    [38.8888, -77.0260, "Smithsonian Castle", "Sight", "11:00", "Pick up a museum map."],
    [38.8895, -77.0353, "Washington Monument", "Sight", "12:30", ""],
    [38.8893, -77.0502, "Lincoln Memorial", "Sight", "14:00", "Best view back across the Reflecting Pool."],
    [38.8814, -77.0365, "Jefferson Memorial", "Sight", "16:00", "Walk around the Tidal Basin to get here."],
  ];

  /* ---------- storage ---------- */
  let data = load(), editing = null, canSave = true;
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.trips) && d.trips.length) {
        d.trips.forEach((t) => { t.stops = (t.stops || []).filter((s) => Geo.valid(s.lat, s.lng)); });
        return d;
      }
    } catch (e) { /* nothing saved, or storage is blocked */ }
    const t = { id: uid(), name: "My trip", stops: [] };
    return { trips: [t], current: t.id };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); canSave = true; }
    catch (e) {
      if (canSave) $("storage").textContent = "This browser is not letting TripLog save. Export your stops before you close this page.";
      canSave = false;
    }
  }
  const trip = () => data.trips.find((t) => t.id === data.current) || data.trips[0];

  /* ---------- map ---------- */
  const map = L.map("map", { worldCopyJump: true }).setView([39.5, -96], 4);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  const layer = L.layerGroup().addTo(map);
  let draft = null, markers = {};
  const pin = (label, c, cls) => {
    // A round push pin. The tip of the needle sits exactly on the coordinates.
    const e = node("div", null, "pin " + (cls || "")); e.style.setProperty("--c", c);
    e.innerHTML = '<svg viewBox="0 0 40 60" aria-hidden="true">'
      + '<ellipse class="shade" cx="24" cy="57" rx="8" ry="2.4"/><path class="needle" d="M18 32H22L20.6 57L20 58.5L19.4 57Z"/>'
      + '<circle class="head" cx="20" cy="19" r="17"/><path class="rim" d="M6.5 25A15 15 0 0 0 33.5 25A17 17 0 0 1 6.5 25Z"/>'
      + '<ellipse class="shine" cx="13.5" cy="9.5" rx="5" ry="2.8" transform="rotate(-35 13.5 9.5)"/></svg>';
    e.append(node("b", label));
    return L.divIcon({ html: e.outerHTML, className: "", iconSize: [40, 60], iconAnchor: [20, 58] });
  };
  function place(lat, lng, zoom) {
    const at = [lat, lng];
    if (draft) draft.setLatLng(at);
    else {
      draft = L.marker(at, { icon: pin("+", "#0c1512", "draft"), draggable: true, zIndexOffset: 1000, title: "New stop. Drag to adjust." }).addTo(map);
      draft.on("dragend", () => { const p = draft.getLatLng().wrap(); $("coords").value = Geo.show(p.lat, p.lng); fail(""); });
    }
    if (zoom) map.setView(at, Math.max(map.getZoom(), zoom));
    $("tip").hidden = true;
  }
  function clearDraft() { if (draft) draft.remove(); draft = null; }
  map.on("click", (e) => {
    const p = e.latlng.wrap();
    $("coords").value = Geo.show(p.lat, p.lng); fail(""); place(p.lat, p.lng);
    if (matchMedia("(min-width:941px)").matches) $("name").focus({ preventScroll: true });
    else say("Stop placed. Add the details below.");
  });
  function fit() {
    const s = trip().stops;
    if (s.length === 1) map.setView([s[0].lat, s[0].lng], 14);
    else if (s.length) map.fitBounds(s.map((p) => [p.lat, p.lng]), { paddingTopLeft: [50, 80], paddingBottomRight: [50, 40], maxZoom: 16 });
  }

  /* ---------- drawing ---------- */
  const when = (s) => (s.when ? new Date(s.when).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  const far = (km) => { const m = Geo.miles(km); return (m < 0.1 ? Math.round(m * 5280) + " ft" : m.toLocaleString(undefined, { maximumFractionDigits: m < 100 ? 1 : 0 }) + " mi"); };
  function draw() {
    const t = trip(), stops = Geo.inOrder(t.stops), list = $("stops");
    $("trip").replaceChildren(...data.trips.map((x) => { const o = node("option", x.name); o.value = x.id; o.selected = x.id === t.id; return o; }));
    layer.clearLayers(); markers = {}; list.replaceChildren();
    if (stops.length > 1) L.polyline(stops.map((s) => [s.lat, s.lng]), { color: "#0c1512", weight: 3, opacity: 0.65, dashArray: "2 8", lineCap: "round" }).addTo(layer);
    stops.forEach((s, i) => {
      const pop = node("div"); pop.append(node("strong", s.name), node("div", when(s)), node("div", Geo.show(s.lat, s.lng)));
      markers[s.id] = L.marker([s.lat, s.lng], { icon: pin(i + 1, color(s)), title: s.name, alt: `Stop ${i + 1}: ${s.name}` }).bindPopup(pop).addTo(layer);
      const li = node("li"), num = node("span", i + 1, "num"), body = node("div"), acts = node("div", null, "acts");
      num.style.setProperty("--c", color(s));
      const act = (label, fn) => { const b = node("button", label); b.type = "button"; b.setAttribute("aria-label", `${label}: ${s.name}`); b.addEventListener("click", fn); acts.append(b); };
      act("Show", () => { map.setView([s.lat, s.lng], Math.max(map.getZoom(), 15)); markers[s.id].openPopup(); $("map").scrollIntoView({ block: "center", behavior: "smooth" }); });
      act("Edit", () => edit(s)); act("Delete", () => remove(s));
      const go = node("a", "Directions"); go.href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`; go.target = "_blank"; go.rel = "noopener"; acts.append(go);
      body.append(node("h3", s.name), node("p", [s.type, when(s)].filter(Boolean).join(" · ")), node("p", Geo.show(s.lat, s.lng)));
      if (s.note) body.append(node("p", s.note));
      body.append(acts); li.append(num, body);
      if (stops[i + 1]) li.append(node("p", "↓ " + far(Geo.distanceKm(s, stops[i + 1])) + " to the next stop", "leg"));
      list.append(li);
    });
    const n = stops.length;
    $("count").textContent = n ? `${n} ${n === 1 ? "stop" : "stops"}` : "No stops yet";
    $("sum").textContent = n > 1 ? `${far(Geo.totalKm(stops))} in total, measured in straight lines between stops.` : n ? "Add another stop to see the distance." : "Add your first stop, or look around with a sample trip.";
    $("sample").hidden = n > 0; $("tip").hidden = n > 0 || !!draft;
    $("csv").disabled = $("gpx").disabled = !n;
  }

  /* ---------- form ---------- */
  function fail(text) { $("coords-error").textContent = text; $("coords-error").hidden = !text; $("coords").setAttribute("aria-invalid", String(!!text)); }
  const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  function reset() {
    editing = null; clearDraft(); fail("");
    $("coords").value = $("name").value = $("note").value = ""; $("type").value = "Sight"; $("when").value = nowLocal();
    $("form-title").textContent = "Add a stop"; $("save").textContent = "Save stop"; $("cancel").hidden = true;
  }
  function edit(s) {
    editing = s.id; fail("");
    $("coords").value = Geo.show(s.lat, s.lng); $("name").value = s.name; $("note").value = s.note || ""; $("type").value = TYPES[s.type] ? s.type : "Other"; $("when").value = s.when || "";
    $("form-title").textContent = "Edit stop"; $("save").textContent = "Save changes"; $("cancel").hidden = false;
    place(s.lat, s.lng); $("form").scrollIntoView({ block: "center", behavior: "smooth" }); $("name").focus({ preventScroll: true });
  }
  $("coords").addEventListener("change", () => { const p = Geo.parseCoords($("coords").value); if (p) { fail(""); place(p.lat, p.lng, 13); } });
  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const p = Geo.parseCoords($("coords").value);
    if (!p) { fail($("coords").value.trim() ? "Those coordinates can't be read. Try 38.8893, -77.0502." : "Add coordinates, tap the map, or use your location."); $("coords").focus(); return; }
    const t = trip(), stop = { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), name: $("name").value.trim() || "Unnamed stop", type: $("type").value, when: $("when").value, note: $("note").value.trim() };
    const old = t.stops.find((s) => s.id === editing);
    if (old) Object.assign(old, stop); else t.stops.push(Object.assign({ id: uid() }, stop));
    save(); reset(); draw(); map.setView([stop.lat, stop.lng], Math.max(map.getZoom(), 12));
    say(old ? "Changes saved" : `${stop.name} saved`);
  });
  $("cancel").addEventListener("click", () => { reset(); draw(); });
  $("locate").addEventListener("click", () => {
    if (!navigator.geolocation) { fail("This browser can't share its location."); return; }
    const b = $("locate"); b.disabled = true; b.textContent = "Finding you…"; fail("");
    const done = () => { b.disabled = false; b.textContent = "Use my location"; };
    navigator.geolocation.getCurrentPosition((r) => {
      done(); const c = r.coords; $("coords").value = Geo.show(c.latitude, c.longitude); place(c.latitude, c.longitude, 16);
      say(`Found you to within ${Math.round(c.accuracy * 3.28084).toLocaleString()} ft`);
    }, (err) => { done(); fail(err.code === 1 ? "Location is turned off for this site. Allow it in your browser settings, or tap the map." : "Your location couldn't be found. Try again, or tap the map."); },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  });

  /* ---------- trips, undo ---------- */
  let timer, undo = null;
  function say(text, back) {
    clearTimeout(timer); undo = back || null;
    $("toast-text").textContent = text; $("undo").hidden = !back; $("toast").hidden = false;
    timer = setTimeout(() => { $("toast").hidden = true; }, back ? 8000 : 3000);
  }
  $("undo").addEventListener("click", () => { if (undo) undo(); $("toast").hidden = true; save(); draw(); });
  function remove(s) {
    const t = trip(), i = t.stops.indexOf(s);
    t.stops.splice(i, 1); if (editing === s.id) reset();
    save(); draw(); say(`${s.name} deleted`, () => { t.stops.splice(i, 0, s); });
  }
  function open(t) { data.current = t.id; save(); reset(); draw(); fit(); }
  $("trip").addEventListener("change", (e) => open(data.trips.find((t) => t.id === e.target.value)));
  $("trip-new").addEventListener("click", () => {
    const name = (prompt("Name this trip", "New trip") || "").trim().slice(0, 80);
    if (name) { const t = { id: uid(), name, stops: [] }; data.trips.push(t); open(t); }
  });
  $("trip-name").addEventListener("click", () => {
    const name = (prompt("Rename this trip", trip().name) || "").trim().slice(0, 80);
    if (name) { trip().name = name; save(); draw(); }
  });
  $("trip-delete").addEventListener("click", () => {
    const t = trip(), i = data.trips.indexOf(t);
    data.trips.splice(i, 1);
    if (!data.trips.length) data.trips.push({ id: uid(), name: "My trip", stops: [] });
    open(data.trips[Math.max(0, i - 1)]);
    say(`${t.name} deleted`, () => { data.trips.splice(i, 0, t); data.current = t.id; });
  });
  $("sample").addEventListener("click", () => {
    const day = nowLocal().slice(0, 10), t = { id: uid(), name: "Sample: Washington, DC", stops: SAMPLE.map(([lat, lng, name, type, time, note]) => ({ id: uid(), lat, lng, name, type, when: day + "T" + time, note })) };
    if (data.trips.length === 1 && !trip().stops.length) data.trips = [];
    data.trips.push(t); open(t);
  });

  /* ---------- files ---------- */
  function download(text, ext, type) {
    const a = node("a"); a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = (trip().name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "trip") + ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $("csv").addEventListener("click", () => download("\uFEFF" + Geo.toCsv(Geo.inOrder(trip().stops)), ".csv", "text/csv"));
  $("gpx").addEventListener("click", () => download(Geo.toGpx(trip().name, Geo.inOrder(trip().stops)), ".gpx", "application/gpx+xml"));
  $("import").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try {
      const r = Geo.fromCsv(await f.text()), t = trip();
      if (!r.stops.length) throw new Error("No usable stops were found in that file.");
      const added = r.stops.map((s) => Object.assign({ id: uid() }, s));
      t.stops.push(...added); save(); draw(); fit();
      say(`${added.length} added${r.skipped ? `, ${r.skipped} skipped` : ""}`, () => { t.stops = t.stops.filter((s) => !added.includes(s)); });
    } catch (err) { say(err.message); }
  });

  $("type").replaceChildren(...Object.keys(TYPES).map((t) => node("option", t)));
  reset(); draw(); fit();
})();
