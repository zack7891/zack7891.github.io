/* Coordinate, distance and file helpers. No page access, so they can be tested in Node. */
(function (root) {
  "use strict";
  const EARTH_KM = 6371.0088, MILES_PER_KM = 0.621371;

  /** Read "38.8893, -77.0502", "38.8893 N 77.0502 W" or 38°53'21"N 77°3'1"W. Returns {lat, lng} or null. */
  function parseCoords(text) {
    let s = String(text).trim().toUpperCase().replace(/[−–]/g, "-").replace(/LATITUDE|LAT|LONGITUDE|LONG|LNG|LON|[:=()]/g, " ");
    if (/[A-Z]/.test(s.replace(/[NSEW]/g, ""))) return null;
    const part = /([NSEW])?\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*['’′]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:["”″]|''))?\s*([NSEW])?/g;
    // A letter may lead or follow its number, but not both ways in one entry
    const leads = /^\s*[NSEW]/.test(s), found = [];
    if (!leads) s = s.replace(/([NSEW])/g, "$1;"); else s = s.replace(/([NSEW])/g, ";$1");
    const pieces = /[NSEW]/.test(s) ? s.split(";") : s.split(/[,;\s]+/);
    for (const piece of pieces) {
      const p = piece.replace(/^[\s,]+|[\s,]+$/g, "");
      if (!p) continue;
      part.lastIndex = 0;
      const m = part.exec(p);
      if (!m || m[0].trim() !== p) return null;
      const min = Number(m[3] || 0), sec = Number(m[4] || 0), side = m[1] || m[5] || "";
      if (min >= 60 || sec >= 60) return null;
      let v = Math.abs(Number(m[2])) + min / 60 + sec / 3600;
      if (m[2].startsWith("-") || side === "S" || side === "W") v = -v;
      found.push({ v, side });
    }
    if (found.length !== 2) return null;
    if (/[EW]/.test(found[0].side) || /[NS]/.test(found[1].side)) found.reverse();
    if (/[EW]/.test(found[0].side) || /[NS]/.test(found[1].side)) return null;
    const lat = found[0].v, lng = found[1].v;
    return valid(lat, lng) ? { lat, lng } : null;
  }

  function valid(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }

  const show = (lat, lng) => lat.toFixed(5) + ", " + lng.toFixed(5);

  /** Straight-line distance over the Earth's surface, in kilometers. */
  function distanceKm(a, b) {
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const totalKm = (stops) => stops.slice(1).reduce((sum, s, i) => sum + distanceKm(stops[i], s), 0);
  const miles = (km) => km * MILES_PER_KM;

  /** Stops in time order. Stops without a time keep their place at the end. */
  const inOrder = (stops) => stops.slice().sort((a, b) => (a.when || "9999").localeCompare(b.when || "9999"));

  const FIELDS = ["name", "type", "latitude", "longitude", "when", "note"];
  function toCsv(stops) {
    const cell = (v) => {
      let s = String(v == null ? "" : v);
      if (/^[=+\-@\t]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // stop spreadsheets running it as a formula
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [FIELDS.join(",")].concat(stops.map((s) => [s.name, s.type, s.lat, s.lng, s.when, s.note].map(cell).join(","))).join("\r\n") + "\r\n";
  }

  function csvRows(text) {
    const rows = [[]];
    let cell = "", quoted = false;
    const s = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; }
      else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
      else if (c !== "\r") cell += c;
    }
    rows[rows.length - 1].push(cell);
    return rows.filter((r) => r.some((v) => v.trim()));
  }

  /** Returns {stops, skipped}. Needs latitude and longitude columns; the others are optional. */
  function fromCsv(text) {
    const rows = csvRows(text), head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const at = { name: col("name", "title", "place"), type: col("type", "category"), lat: col("latitude", "lat"), lng: col("longitude", "long", "lng", "lon"), when: col("when", "date", "time"), note: col("note", "notes", "description") };
    if (at.lat < 0 || at.lng < 0) throw new Error("This CSV needs latitude and longitude columns.");
    const get = (r, i) => (i < 0 ? "" : (r[i] || "").trim().replace(/^'(?=[=+\-@])/, ""));
    const stops = [];
    let skipped = 0;
    rows.forEach((r) => {
      const a = get(r, at.lat), b = get(r, at.lng), lat = Number(a), lng = Number(b);
      if (!a || !b || !valid(lat, lng)) { skipped++; return; }
      const when = get(r, at.when);
      stops.push({ lat, lng, name: get(r, at.name) || "Unnamed stop", type: get(r, at.type), when: /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?/.test(when) ? (when + "T00:00").slice(0, 16) : "", note: get(r, at.note) });
    });
    return { stops, skipped };
  }

  const xml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  function toGpx(name, stops) {
    const time = (s) => (s.when ? `<time>${new Date(s.when).toISOString()}</time>` : "");
    const point = (tag, s) => `<${tag} lat="${s.lat}" lon="${s.lng}">${time(s)}<name>${xml(s.name)}</name>${s.note ? `<desc>${xml(s.note)}</desc>` : ""}${s.type ? `<type>${xml(s.type)}</type>` : ""}</${tag}>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="TripLog" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${xml(name)}</name></metadata>\n${stops.map((s) => point("wpt", s)).join("\n")}\n<rte><name>${xml(name)}</name>${stops.map((s) => point("rtept", s)).join("")}</rte>\n</gpx>\n`;
  }

  const api = { parseCoords, valid, show, distanceKm, totalKm, miles, inOrder, toCsv, fromCsv, toGpx };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Geo = api;
})(typeof self !== "undefined" ? self : this);
