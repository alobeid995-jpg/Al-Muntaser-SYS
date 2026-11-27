// قراءة وكتابة ملفات Excel (مكتبة SheetJS تُحمّل فقط عند الحاجة)
let XLSXPromise = null;
function lib() {
  if (!XLSXPromise) XLSXPromise = import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
  return XLSXPromise;
}

/** sheets: [{ name, rows: [[...], ...], widths?: [..] }] */
export async function downloadSheet(filename, sheets) {
  const XLSX = await lib();
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    const cols = (s.rows[0] || []).map((_, i) => ({ wch: s.widths?.[i] || Math.min(45, Math.max(10, ...s.rows.map((r) => String(r[i] ?? "").length + 2))) }));
    ws["!cols"] = cols;
    XLSX.utils.book_append_sheet(wb, ws, String(s.name).slice(0, 31));
  }
  XLSX.writeFile(wb, filename);
}

/** يرجع صفوف أول ورقة كمصفوفة نصوص */
export async function readSheet(file) {
  const XLSX = await lib();
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" })
    .map((r) => r.map((c) => String(c ?? "").trim()))
    .filter((r) => r.some((c) => c !== ""));
}

// ---------------------------------------------------------------- تفسير قيم ملف الطلاب
const AR_DIGITS = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };
export const westernDigits = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => AR_DIGITS[d]);

export function parseGrade(v) {
  const s = westernDigits(v).replace(/\s|ال|الصف/g, "");
  const num = s.match(/\d+/);
  if (num) return Number(num[0]);
  if (/ثامن/.test(s)) return 8;
  if (/تاسع/.test(s)) return 9;
  if (/عاشر/.test(s)) return 10;
  return null;
}

export function parseLetter(v) {
  const s = westernDigits(v).replace(/\s|الشعبة|شعبة/g, "").replace(/^\d+[\/\-]?/, "");
  const map = { "أ": "A", "ا": "A", "إ": "A", "آ": "A", "a": "A", "ب": "B", "b": "B", "ج": "C", "c": "C", "د": "D", "d": "D", "ه": "E", "هـ": "E", "ة": "E", "e": "E" };
  const k = s.toLowerCase();
  return map[k] || map[k.charAt(0)] || (/^[A-E]$/i.test(k) ? k.toUpperCase() : null);
}

export function parsePhone(v) {
  let s = westernDigits(v).replace(/[^\d+]/g, "");
  if (s.startsWith("+962")) s = "0" + s.slice(4);
  else if (s.startsWith("00962")) s = "0" + s.slice(5);
  else if (s.startsWith("962") && s.length === 12) s = "0" + s.slice(3);
  if (/^7\d{8}$/.test(s)) s = "0" + s;
  return s;
}

export function parseNationalId(v) {
  let s = westernDigits(v).replace(/\s/g, "");
  if (/^\d+(\.0+)?$/.test(s)) s = s.replace(/\.0+$/, "");
  if (/^\d\.\d+e\+\d+$/i.test(s)) s = Number(s).toFixed(0); // رقم كبير بصيغة علمية من Excel
  return s;
}
