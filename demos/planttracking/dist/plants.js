/** The rules for planting records: checking, totals and the CSV format shared with main.py. */
/** The column names main.py uses, so files work in both versions. */
export const COLUMNS = ["plant_type", "planting_date", "amount_planted"];
const MAX_NAME = 80;
const MAX_ACRES = 10_000_000;
const tidy = (acres) => Math.round(acres * 1e4) / 1e4;
/** Reads 2026-05-03, 2026-5-3 or 5/3/2026 (what Excel tends to save). Returns null for dates that do not exist. */
export function parseDate(text) {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
    const parts = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3], us[1], us[2]] : null;
    if (!parts)
        return null;
    const [year = 0, month = 0, day = 0] = parts.map(Number);
    const real = new Date(Date.UTC(year, month - 1, day));
    if (year < 1900 || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day)
        return null;
    return real.toISOString().slice(0, 10);
}
/** Reads 12, 12.5 or 1,200. Returns null unless it is a number above zero. */
export function parseAcres(text) {
    const clean = text.trim();
    if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?$/.test(clean) || clean === "")
        return null;
    const acres = tidy(Number(clean.replaceAll(",", "")));
    return acres > 0 && acres <= MAX_ACRES ? acres : null;
}
export function check(input) {
    const plantType = input.plantType.trim().replace(/\s+/g, " ");
    const date = parseDate(input.date);
    const acres = parseAcres(input.acres);
    const errors = {};
    if (!plantType)
        errors.plantType = "Enter what you planted.";
    else if (plantType.length > MAX_NAME)
        errors.plantType = `Keep the name under ${MAX_NAME} characters.`;
    if (!date)
        errors.date = "Enter a real date.";
    if (acres === null)
        errors.acres = "Enter a number above zero, such as 12.5.";
    if (date && acres !== null && !errors.plantType)
        return { ok: true, value: { plantType, date, acres } };
    return { ok: false, errors };
}
export const newestFirst = (list) => [...list].sort((a, b) => b.date.localeCompare(a.date) || a.plantType.localeCompare(b.plantType));
export const yearsIn = (list) => [...new Set(list.map((p) => p.date.slice(0, 4)))].sort().reverse();
export const totalAcres = (list) => tidy(list.reduce((sum, p) => sum + p.acres, 0));
/** Acres for each crop, largest first. "corn" and "Corn" count as one crop. */
export function byCrop(list) {
    const totals = new Map();
    for (const p of list) {
        const key = p.plantType.toLowerCase();
        const entry = totals.get(key) ?? { label: p.plantType, acres: 0 };
        entry.acres = tidy(entry.acres + p.acres);
        totals.set(key, entry);
    }
    return [...totals.values()].sort((a, b) => b.acres - a.acres || a.label.localeCompare(b.label));
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Acres planted in each of the 12 months. */
export const byMonth = (list) => MONTHS.map((label, i) => ({ label, acres: totalAcres(list.filter((p) => Number(p.date.slice(5, 7)) === i + 1)) }));
/* ---------- CSV ---------- */
const quote = (text) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
export function toCsv(list) {
    const rows = list.map((p) => [p.plantType, p.date, String(p.acres)]);
    return [[...COLUMNS], ...rows].map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
function splitCsv(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text.charAt(i);
        if (quoted) {
            if (c !== '"')
                cell += c;
            else if (text.charAt(i + 1) === '"') {
                cell += '"';
                i++;
            }
            else
                quoted = false;
        }
        else if (c === '"')
            quoted = true;
        else if (c === ",") {
            row.push(cell);
            cell = "";
        }
        else if (c === "\n") {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        }
        else if (c !== "\r")
            cell += c;
    }
    if (cell || row.length) {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}
/** Reads a plants.csv file. Rows that fail the checks are listed by row number, not dropped silently. */
export function fromCsv(text) {
    const [header, ...rows] = splitCsv(text.replace(/^\uFEFF/, ""));
    const names = (header ?? []).map((name) => name.trim().toLowerCase());
    const [type, date, acres] = COLUMNS.map((name) => names.indexOf(name));
    if (type === undefined || date === undefined || acres === undefined || Math.min(type, date, acres) < 0) {
        throw new Error(`The first row needs these columns: ${COLUMNS.join(", ")}.`);
    }
    const plantings = [], badRows = [];
    rows.forEach((row, i) => {
        if (row.every((cell) => !cell.trim()))
            return;
        const result = check({ plantType: row[type] ?? "", date: row[date] ?? "", acres: row[acres] ?? "" });
        if (result.ok)
            plantings.push(result.value);
        else
            badRows.push(i + 2);
    });
    return { plantings, badRows };
}
/** Rows from a file that are not saved yet, so importing the same file twice adds nothing. */
export function notYetSaved(incoming, saved) {
    const key = (p) => JSON.stringify([p.plantType, p.date, p.acres]);
    const have = new Map();
    for (const p of saved)
        have.set(key(p), (have.get(key(p)) ?? 0) + 1);
    return incoming.filter((p) => {
        const left = have.get(key(p)) ?? 0;
        if (left > 0)
            have.set(key(p), left - 1);
        return left === 0;
    });
}
