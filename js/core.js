// الأدوات المشتركة: الحالة، الصلاحيات، قراءة البيانات، سجل التدقيق والتراجع، وعناصر الواجهة
import {
  db, auth, doc, getDoc, getDocs, setDoc, collection, query, where, orderBy, limit,
  writeBatch, serverTimestamp
} from "./firebase.js";

// ---------------------------------------------------------------- ثوابت
export const SCHOOL = {
  country: "المملكة الأردنية الهاشمية",
  ministry: "وزارة التربية والتعليم والموارد البشرية",
  directorate: "مديرية التربية والتعليم للواء بني عبيد، إربد",
  name: "مدرسة المعتصم الأساسية مسائي",
  year: "2026-2027"
};
export const ROLES = {
  developer: "المطوّر (مدير النظام)",
  principal: "مدير المدرسة",
  admin_staff: "موظف إداري",
  teacher: "معلم"
};
export const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس"];
export const GRADES = { 8: "الثامن", 9: "التاسع", 10: "العاشر" };
export const LETTERS = { A: "أ", B: "ب", C: "ج", D: "د", E: "هـ" };
export const EXAM_PARTS = [
  { key: "first_exam", label: "الامتحان الأول", max: 20 },
  { key: "second_exam", label: "الامتحان الثاني", max: 20 },
  { key: "activities", label: "المشاركة والأنشطة", max: 20 },
  { key: "final_exam", label: "الامتحان النهائي", max: 40 }
];
export const ATT_STATUS = {
  present: { label: "حاضر", cls: "badge-success" },
  absent: { label: "غائب", cls: "badge-danger" },
  late: { label: "متأخر", cls: "badge-warning" },
  excused: { label: "غياب بعذر", cls: "badge-info" }
};

// ---------------------------------------------------------------- الحالة والصلاحيات
export const state = { user: null, profile: null, settings: null };

export const role = () => state.profile?.role;
export const isDev = () => role() === "developer";
export const isPrincipal = () => role() === "principal";
export const canManage = () => isDev() || isPrincipal();            // المدير والمطوّر
export const isStaff = () => canManage() || role() === "admin_staff"; // الإدارة
export const isTeacher = () => role() === "teacher";
export const termLocked = () => !!state.settings?.locked;
export const canEditMarks = () => isDev() || !termLocked();

export function teacherHasSection(sectionId) {
  if (isStaff()) return true;
  return (state.profile?.sections || []).includes(sectionId);
}
export function teacherHasPair(sectionId, subjectId) {
  if (isStaff()) return true;
  return (state.profile?.pairs || []).includes(`${sectionId}__${subjectId}`);
}

// ---------------------------------------------------------------- أدوات عامة
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const nowText = () => new Date().toLocaleString("en-GB", { hour12: false }).replace(",", "");
export const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ar");
export const newId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const stable = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => ((a[x] = v[x]), a), {}) : v));

export function sectionLabel(sec) { return sec ? sec.name : "—"; }
export function appreciation(total) {
  return total >= 90 ? "ممتاز" : total >= 80 ? "جيد جداً" : total >= 70 ? "جيد" : total >= 50 ? "مقبول" : "راسب";
}

// ---------------------------------------------------------------- قراءة البيانات مع تخزين مؤقت للجلسة
const cache = new Map();
export function invalidate(...names) { names.length ? names.forEach((n) => cache.delete(n)) : cache.clear(); }

async function loadAll(name) {
  if (!cache.has(name)) {
    cache.set(name, getDocs(collection(db, name)).then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      .catch((e) => { cache.delete(name); throw e; }));
  }
  return cache.get(name);
}
export const getSections = async () => (await loadAll("sections")).slice().sort((a, b) => (a.grade - b.grade) || a.code.localeCompare(b.code));
export const getSubjects = async () => (await loadAll("subjects")).slice().sort((a, b) => (a.grade - b.grade) || a.name.localeCompare(b.name, "ar"));
export const getTeachers = async (includeDeleted = false) => (await loadAll("teachers")).filter((t) => includeDeleted || !t.deleted).sort(byName);
export const getEmployees = async (includeDeleted = false) => (await loadAll("employees")).filter((t) => includeDeleted || !t.deleted).sort(byName);
export const getAssignments = async () => loadAll("assignments");
export const getTimetables = async () => loadAll("timetables");

export async function getStudents({ sectionId = null, includeDeleted = false } = {}) {
  const key = sectionId ? `students:${sectionId}` : "students";
  if (!cache.has(key)) {
    const q = sectionId ? query(collection(db, "students"), where("sectionId", "==", sectionId)) : collection(db, "students");
    cache.set(key, getDocs(q).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }))).catch((e) => { cache.delete(key); throw e; }));
  }
  return (await cache.get(key)).filter((s) => includeDeleted || !s.deleted).sort(byName);
}
export function invalidateStudents() { [...cache.keys()].filter((k) => k.startsWith("students")).forEach((k) => cache.delete(k)); }

export async function mapById(listPromise) { const m = {}; (await listPromise).forEach((x) => (m[x.id] = x)); return m; }

export async function loadSettings() {
  const snap = await getDoc(doc(db, "settings", "school"));
  state.settings = snap.exists() ? snap.data() : { locked: false, dayStart: "12:30", periodMinutes: 40, breakMinutes: 20, breakAfter: 3, transition: 5, periods: 7 };
  return state.settings;
}

export function periodTimes(s = state.settings) {
  const [h, m] = String(s.dayStart || "12:30").split(":").map(Number);
  let t = h * 60 + m;
  const out = [];
  const fmt = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  for (let i = 1; i <= (s.periods || 7); i++) {
    const start = t, end = t + Number(s.periodMinutes || 40);
    out.push({ num: i, start: fmt(start), end: fmt(end), breakAfter: i === Number(s.breakAfter) });
    t = end + (i === Number(s.breakAfter) ? Number(s.breakMinutes || 20) : Number(s.transition || 5));
  }
  return out;
}

// ---------------------------------------------------------------- الكتابة مع سجل التدقيق (وقابلية التراجع)
/**
 * writes: [{ path: "students/s1", data: {...} | null (حذف), before?: {...}|null }]
 * يُحفظ في سجل التدقيق كل سجل قبل وبعد التعديل حتى يستطيع المطوّر التراجع عنه.
 */
export async function commitChange({ action, summary, writes, entity = "" }) {
  const resolved = [];
  for (const w of writes) {
    let before = w.before;
    if (before === undefined) {
      const snap = await getDoc(doc(db, ...w.path.split("/")));
      before = snap.exists() ? snap.data() : null;
    }
    resolved.push({ path: w.path, before: clone(before), after: clone(w.data) });
  }
  const CHUNK = 400;
  for (let i = 0; i < resolved.length || i === 0; i += CHUNK) {
    const part = resolved.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const w of part) {
      const ref = doc(db, ...w.path.split("/"));
      if (w.after === null) batch.delete(ref); else batch.set(ref, w.after);
    }
    batch.set(doc(collection(db, "audit")), {
      at: serverTimestamp(), atText: nowText(), uid: state.user.uid,
      userName: state.profile.fullName, role: state.profile.role,
      action, entity, summary: summary + (resolved.length > CHUNK ? ` (جزء ${i / CHUNK + 1})` : ""),
      changes: part, undone: false
    });
    await batch.commit();
    if (!resolved.length) break;
  }
}

/** تعديل حقول في مستند موجود مع حفظ نسخته السابقة */
export async function patchDoc(path, fields, action, summary, entity = "") {
  const snap = await getDoc(doc(db, ...path.split("/")));
  const before = snap.exists() ? snap.data() : null;
  const data = { ...(before || {}), ...fields };
  Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);
  await commitChange({ action, summary, entity, writes: [{ path, data, before }] });
  return data;
}

export async function loadAudit(max = 60) {
  const snap = await getDocs(query(collection(db, "audit"), orderBy("at", "desc"), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** المطوّر فقط: التراجع عن عملية من السجل */
export async function undoAudit(entry) {
  const writes = [];
  let changedLater = false;
  for (const c of entry.changes || []) {
    const snap = await getDoc(doc(db, ...c.path.split("/")));
    const current = snap.exists() ? snap.data() : null;
    if (stable(current) !== stable(c.after ?? null)) changedLater = true;
    writes.push({ path: c.path, data: c.before ?? null, before: current });
  }
  return { changedLater, run: async () => {
    const batch = writeBatch(db);
    for (const w of writes) {
      const ref = doc(db, ...w.path.split("/"));
      if (w.data === null) batch.delete(ref); else batch.set(ref, w.data);
    }
    batch.update(doc(db, "audit", entry.id), { undone: true, undoneBy: state.profile.fullName, undoneAt: nowText() });
    batch.set(doc(collection(db, "audit")), {
      at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: state.profile.fullName,
      role: state.profile.role, action: "UNDO", entity: entry.entity || "",
      summary: `تراجع عن: ${entry.summary}`, changes: writes.map((w) => ({ path: w.path, before: clone(w.before), after: clone(w.data) })),
      undone: false
    });
    await batch.commit();
    invalidate();
  } };
}

/** تحديث صلاحيات المعلم (الشعب والمواد المكلف بها) في حسابه، تستخدمها قواعد الحماية */
export async function syncTeacherAccess(teacherIds) {
  invalidate("assignments", "teachers");
  const [assignments, teachers] = await Promise.all([getAssignments(), getTeachers(true)]);
  const batch = writeBatch(db);
  let n = 0;
  for (const tid of new Set(teacherIds)) {
    const t = teachers.find((x) => x.id === tid);
    if (!t?.uid) continue;
    const mine = assignments.filter((a) => a.teacherId === tid);
    batch.set(doc(db, "users", t.uid), {
      sections: [...new Set(mine.map((a) => a.sectionId))],
      pairs: [...new Set(mine.map((a) => `${a.sectionId}__${a.subjectId}`))]
    }, { merge: true });
    n++;
  }
  if (n) await batch.commit();
}

// ---------------------------------------------------------------- عناصر الواجهة
export function toast(message, type = "success") {
  let c = document.getElementById("toast-container");
  if (!c) { c = document.createElement("div"); c.id = "toast-container"; c.className = "toast-container"; document.body.appendChild(c); }
  const t = document.createElement("div");
  t.className = `toast toast-${type}`;
  t.innerHTML = `<span>${type === "success" ? "✓" : "⚠️"}</span><span>${esc(message)}</span>`;
  c.appendChild(t);
  setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity .3s"; setTimeout(() => t.remove(), 300); }, type === "success" ? 3500 : 6000);
}

// تسجيل أعطال النظام في "سجل الأخطاء" الذي يراه المطوّر
const reported = new Set();
export async function reportError(err, context = "") {
  try {
    if (!state.user || !state.profile) return;
    const message = String(err?.code ? `${err.code}: ${err.message}` : err?.message || err).slice(0, 500);
    const key = context + "|" + message;
    if (reported.has(key) || reported.size > 25) return;
    reported.add(key);
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "errors")), {
      at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: state.profile.fullName, role: state.profile.role,
      page: location.hash || "#/", context: String(context).slice(0, 200), message, stack: String(err?.stack || "").slice(0, 1500),
      browser: navigator.userAgent.slice(0, 200), resolved: false
    });
    await batch.commit();
  } catch (_) { /* لا نريد خطأً داخل تسجيل الخطأ */ }
}
const SYSTEM_ERROR = (e) => !!e?.code && !String(e.code).startsWith("auth/");

export function errorText(e) {
  const code = e?.code || "";
  if (code.includes("permission-denied")) return "ليس لديك صلاحية لهذه العملية.";
  if (code.includes("unavailable") || code.includes("network")) return "تعذر الاتصال بالإنترنت. تأكد من الاتصال وحاول مجدداً.";
  if (code.includes("resource-exhausted")) return "تم تجاوز الحد اليومي المجاني لقاعدة البيانات. حاول غداً.";
  return e?.message || "حدث خطأ غير متوقع.";
}

/** نافذة منبثقة. ترجع العنصر؛ onSubmit تستقبل FormData. */
export function openModal({ title, body, submitText = "حفظ", onSubmit, wide = false, cancelText = "إلغاء", noFooter = false }) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay active";
  overlay.innerHTML = `
    <div class="modal-content" style="${wide ? "max-width:900px" : ""}">
      <div class="modal-header"><h3 class="modal-title">${esc(title)}</h3><button type="button" class="modal-close">&times;</button></div>
      <form class="modal-form">
        <div class="modal-body">${body}</div>
        ${noFooter ? "" : `<div class="modal-footer">
          <button type="button" class="btn btn-outline modal-cancel">${esc(cancelText)}</button>
          ${onSubmit ? `<button type="submit" class="btn btn-primary modal-submit">${esc(submitText)}</button>` : ""}
        </div>`}
      </form>
    </div>`;
  const close = () => { overlay.remove(); document.body.style.overflow = ""; };
  overlay.querySelector(".modal-close").onclick = close;
  overlay.querySelector(".modal-cancel")?.addEventListener("click", close);
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
  overlay.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!onSubmit) return close();
    const btn = overlay.querySelector(".modal-submit");
    btn.disabled = true; const old = btn.textContent; btn.textContent = "⏳ جاري الحفظ...";
    try {
      const keep = await onSubmit(new FormData(e.target), overlay);
      if (keep !== false) close();
    } catch (err) {
      console.warn(err); toast(errorText(err), "error");
      if (SYSTEM_ERROR(err)) reportError(err, `حفظ: ${title}`);
    } finally { btn.disabled = false; btn.textContent = old; }
  });
  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";
  overlay.close = close;
  return overlay;
}

export function confirmBox(message, okText = "تأكيد", danger = true) {
  return new Promise((resolve) => {
    const m = openModal({
      title: "تأكيد", body: `<p style="line-height:1.8">${message}</p>`, submitText: okText,
      onSubmit: async () => { resolve(true); }
    });
    if (danger) m.querySelector(".modal-submit").className = "btn btn-danger modal-submit";
    const cancel = () => resolve(false);
    m.querySelector(".modal-cancel").addEventListener("click", cancel);
    m.querySelector(".modal-close").addEventListener("click", cancel);
  });
}

export function showCredentials(title, rows) {
  openModal({
    title, wide: true, cancelText: "إغلاق",
    body: `<div class="alert-warn">⚠️ احفظ هذه البيانات الآن أو نزّلها كملف Excel — كلمات المرور لا تُحفظ في النظام ولن تظهر مرة أخرى.</div>
      <div class="table-responsive"><table class="table"><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>كلمة المرور</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td dir="ltr"><code>${esc(r.username)}</code></td><td dir="ltr"><code>${esc(r.password)}</code></td></tr>`).join("")}</tbody></table></div>
      <button type="button" class="btn btn-secondary" id="dl-creds">⬇️ تنزيل Excel</button>`
  }).querySelector("#dl-creds").onclick = async () => {
    const { downloadSheet } = await import("./excel.js");
    downloadSheet(`بيانات_الدخول_${todayStr()}.xlsx`, [{ name: "الحسابات", rows: [["الاسم", "اسم المستخدم", "كلمة المرور"], ...rows.map((r) => [r.name, r.username, r.password])] }]);
  };
}

export function generatePassword(len = 10) {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const arr = new Uint32Array(len); crypto.getRandomValues(arr);
  let p = Array.from(arr, (x) => chars[x % chars.length]).join("");
  if (!/\d/.test(p)) p = p.slice(1) + "7";
  return p;
}

export const loadingHtml = `<div class="card"><div class="skeleton skeleton-text" style="width:40%"></div><div class="skeleton skeleton-text"></div><div class="skeleton skeleton-text" style="width:70%"></div></div>`;
export const emptyHtml = (title, desc = "") => `<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">${esc(title)}</div><div class="empty-desc">${esc(desc)}</div></div>`;

export function sectionOptions(sections, selected = "", { onlyIds = null, placeholder = "اختر الشعبة..." } = {}) {
  return `<option value="">${placeholder}</option>` + sections.filter((s) => !onlyIds || onlyIds.includes(s.id))
    .map((s) => `<option value="${s.id}" ${s.id === selected ? "selected" : ""}>${esc(s.name)}</option>`).join("");
}
