// لوحة المطوّر: الموافقة على الحذف، الحسابات، التراجع، الاستيراد الأولي والنسخ الاحتياطي
import {
  state, esc, ROLES, isDev, getSections, getTeachers, getEmployees, getAssignments, getTimetables, commitChange,
  invalidate, invalidateStudents, toast, errorText, confirmBox, openModal, showCredentials, nowText, todayStr, clone
} from "../core.js";
import { db, doc, getDocs, collection, query, where, writeBatch, serverTimestamp } from "../firebase.js";
import { renderAudit } from "../audit-view.js";
import { createAccount, resetPassword, setAccountActive } from "../accounts.js";
import { downloadSheet } from "../excel.js";
import { scanData } from "../health.js";
import { openDocEditor, openSlotFix, renderBrowser } from "../editor.js";
import { updateDoc, deleteDoc, orderBy, limit } from "../firebase.js";

const COL_LABEL = { students: "طالب", teachers: "معلم", employees: "موظف" };

export async function render(el) {
  if (!isDev()) { el.innerHTML = ""; return; }
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">🛠️ لوحة المطوّر</h2><p class="page-subtitle">صلاحيات كاملة: الموافقة على الحذف، التراجع عن أي عملية، الحسابات، والبيانات</p></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">🩺 فحص البيانات: الأخطاء والتعارضات</h3><button class="btn btn-sm btn-primary" id="scan-btn">🔄 إعادة الفحص</button></div><div id="health"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">🐞 سجل الأعطال</h3><span class="muted">أي عطل يواجه أي مستخدم يُسجَّل هنا تلقائياً</span></div><div id="errors"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">🗑️ محذوفات بانتظار موافقتك</h3></div><div id="pending"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">↩️ سجل العمليات والتراجع</h3></div><div id="audit"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">✏️ محرر البيانات (تعديل أي سجل)</h3></div><div id="browser"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">👥 حسابات الدخول</h3><button class="btn btn-sm btn-secondary" id="add-principal">➕ حساب مدير المدرسة / مطوّر</button></div><div id="accounts"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">💾 البيانات</h3></div>
      <div class="actions-row">
        <button class="btn btn-primary" id="backup-json">⬇️ نسخة احتياطية كاملة (JSON)</button>
        <button class="btn btn-outline" id="backup-xlsx">⬇️ نسخة كاملة (Excel)</button>
        <button class="btn btn-outline" id="import-json">⬆️ استيراد البيانات الأولية / استعادة نسخة</button>
      </div>
      <p class="muted">النسخة الاحتياطية تحفظ كل البيانات في ملف على جهازك. يُنصح بأخذ نسخة كل أسبوع.</p></div>`;
  drawHealth(el);
  drawErrors(el);
  drawPending(el);
  renderAudit(el.querySelector("#audit"));
  renderBrowser(el.querySelector("#browser"));
  el.querySelector("#scan-btn").onclick = () => drawHealth(el);
  drawAccounts(el);
  el.querySelector("#add-principal").onclick = () => principalDialog(el);
  el.querySelector("#backup-json").onclick = backupJson;
  el.querySelector("#backup-xlsx").onclick = backupXlsx;
  el.querySelector("#import-json").onclick = () => importDialog(el);
}

// ---------------------------------------------------------------- فحص البيانات
async function drawHealth(el) {
  const box = el.querySelector("#health");
  box.innerHTML = `<div class="skeleton skeleton-text"></div><p class="muted">⏳ جاري فحص كل البيانات...</p>`;
  try {
    const issues = await scanData();
    const errs = issues.filter((i) => i.level === "error"), warns = issues.filter((i) => i.level === "warn");
    if (!issues.length) { box.innerHTML = `<div class="health-ok">✅ لا توجد أي أخطاء أو تعارضات في البيانات.</div>`; return; }
    const cats = [...new Set(issues.map((i) => i.cat))];
    box.innerHTML = `
      <div class="import-summary"><span class="badge badge-danger">أخطاء: ${errs.length}</span><span class="badge badge-warning">تنبيهات: ${warns.length}</span></div>
      <div class="filters"><select class="form-select" id="h-cat"><option value="">كل الأقسام</option>${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
        <select class="form-select" id="h-level"><option value="">الأخطاء والتنبيهات</option><option value="error">الأخطاء فقط</option><option value="warn">التنبيهات فقط</option></select></div>
      <div class="table-responsive" style="max-height:480px"><table class="table"><tbody id="h-body"></tbody></table></div>`;
    const draw = () => {
      const c = box.querySelector("#h-cat").value, l = box.querySelector("#h-level").value;
      const list = issues.map((x, i) => ({ ...x, i })).filter((x) => (!c || x.cat === c) && (!l || x.level === l))
        .sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
      box.querySelector("#h-body").innerHTML = list.map((x) => `<tr class="${x.level === "error" ? "row-error" : "row-warn"}">
        <td>${x.level === "error" ? "❌" : "⚠️"}</td><td><span class="badge badge-secondary">${esc(x.cat)}</span></td><td>${esc(x.text)}</td>
        <td>${x.fix ? `<button class="btn btn-sm btn-secondary" data-fix="${x.i}">🔧 إصلاح</button>` : ""}</td></tr>`).join("");
      box.querySelectorAll("[data-fix]").forEach((b) => (b.onclick = () => {
        const f = issues[b.dataset.fix].fix, done = () => drawHealth(el);
        if (f.kind === "slot") openSlotFix(f.sectionId, f.key, done); else openDocEditor(f.path, done);
      }));
    };
    box.querySelector("#h-cat").onchange = draw; box.querySelector("#h-level").onchange = draw;
    draw();
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

// ---------------------------------------------------------------- سجل الأعطال
async function drawErrors(el) {
  const box = el.querySelector("#errors");
  try {
    const snap = await getDocs(query(collection(db, "errors"), orderBy("at", "desc"), limit(100)));
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const open = rows.filter((r) => !r.resolved);
    if (!rows.length) { box.innerHTML = `<div class="health-ok">✅ لم يُسجَّل أي عطل.</div>`; return; }
    box.innerHTML = `<p class="muted">مفتوحة: <b>${open.length}</b> — المجموع: ${rows.length}</p>
      <div class="table-responsive" style="max-height:420px"><table class="table"><thead><tr><th>الوقت</th><th>المستخدم</th><th>المكان</th><th>الخطأ</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.resolved ? "row-undone" : "row-error"}"><td class="nowrap">${esc(r.atText)}</td><td>${esc(r.userName)}<br><small class="muted">${ROLES[r.role] || ""}</small></td>
        <td>${esc(r.context)}<br><small class="muted" dir="ltr">${esc(r.page)}</small></td>
        <td><details><summary>${esc(r.message.slice(0, 120))}</summary><pre class="err-stack" dir="ltr">${esc(r.message)}
${esc(r.stack)}
${esc(r.browser)}</pre></details></td>
        <td class="nowrap">${r.resolved ? `<small class="muted">تم الحل</small>` : `<button class="btn btn-sm btn-secondary" data-res="${r.id}">✅ تم الحل</button>`}
          <button class="btn btn-sm btn-outline" data-rm="${r.id}" title="حذف">🗑️</button></td></tr>`).join("")}</tbody></table></div>`;
    box.querySelectorAll("[data-res]").forEach((b) => (b.onclick = async () => { await updateDoc(doc(db, "errors", b.dataset.res), { resolved: true, resolvedAt: nowText() }); drawErrors(el); }));
    box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => { await deleteDoc(doc(db, "errors", b.dataset.rm)); drawErrors(el); }));
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

// ---------------------------------------------------------------- المحذوفات
async function drawPending(el) {
  const box = el.querySelector("#pending");
  box.innerHTML = `<div class="skeleton skeleton-text"></div>`;
  try {
    const sections = await getSections();
    const items = [];
    for (const col of ["students", "teachers", "employees"]) {
      const snap = await getDocs(query(collection(db, col), where("deleted", "==", true)));
      snap.docs.forEach((d) => items.push({ col, id: d.id, ...d.data() }));
    }
    if (!items.length) { box.innerHTML = `<p class="muted">لا توجد محذوفات بانتظار الموافقة.</p>`; return; }
    box.innerHTML = `<div class="table-responsive"><table class="table"><thead><tr><th>النوع</th><th>الاسم</th><th>حذفه</th><th>التاريخ</th><th></th></tr></thead><tbody>
      ${items.map((x, i) => `<tr><td><span class="badge badge-secondary">${COL_LABEL[x.col]}</span></td>
        <td><b>${esc(x.name)}</b>${x.col === "students" ? `<br><small class="muted">${esc(sections.find((s) => s.id === x.sectionId)?.name)}</small>` : ""}</td>
        <td>${esc(x.deletedBy || "")}<br><small class="muted">${ROLES[x.deletedByRole] || ""}</small></td><td class="nowrap">${esc(x.deletedAt || "")}</td>
        <td class="nowrap"><button class="btn btn-sm btn-secondary" data-reject="${i}">↩️ إرجاع</button><button class="btn btn-sm btn-danger" data-approve="${i}">✅ حذف نهائي</button></td></tr>`).join("")}
      </tbody></table></div>`;
    box.querySelectorAll("[data-reject]").forEach((b) => (b.onclick = () => decide(el, items[b.dataset.reject], false)));
    box.querySelectorAll("[data-approve]").forEach((b) => (b.onclick = () => decide(el, items[b.dataset.approve], true)));
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

async function decide(el, item, approve) {
  const { col, id, ...before } = item;
  const label = `${COL_LABEL[col]} ${item.name}`;
  if (approve && !(await confirmBox(`حذف <b>${esc(label)}</b> نهائياً من النظام؟ (يمكن التراجع لاحقاً من السجل)`, "حذف نهائي"))) return;
  try {
    const writes = [];
    if (approve) {
      writes.push({ path: `${col}/${id}`, before, data: null });
      if (col === "teachers") {
        invalidate("assignments", "timetables");
        const [assignments, tts] = await Promise.all([getAssignments(), getTimetables()]);
        assignments.filter((a) => a.teacherId === id).forEach((a) => { const { id: aid, ...b } = a; writes.push({ path: `assignments/${aid}`, before: b, data: null }); });
        tts.forEach((tt) => {
          const slots = clone(tt.slots || {}); let changed = false;
          Object.keys(slots).forEach((k) => { if (slots[k].teacherId === id) { delete slots[k]; changed = true; } });
          if (changed) { const { id: tid, ...b } = tt; writes.push({ path: `timetables/${tid}`, before: b, data: { ...b, slots } }); }
        });
      }
    } else {
      const data = { ...before, deleted: false };
      ["deletedAt", "deletedBy", "deletedByRole"].forEach((k) => delete data[k]);
      writes.push({ path: `${col}/${id}`, before, data });
    }
    await commitChange({ action: approve ? "APPROVE_DELETE" : "REJECT_DELETE", entity: col, summary: approve ? `حذف نهائي: ${label}` : `إرجاع ${label} (رفض الحذف)`, writes });
    if (!approve && item.username) await setAccountActive(item.username, true).catch(() => {});
    invalidate(col, "assignments", "timetables"); invalidateStudents();
    toast(approve ? "تم الحذف النهائي." : "تم إرجاعه."); drawPending(el);
  } catch (e) { toast(errorText(e), "error"); }
}

// ---------------------------------------------------------------- الحسابات
async function drawAccounts(el) {
  const box = el.querySelector("#accounts");
  try {
    const snap = await getDocs(collection(db, "users"));
    const users = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((u) => u.active || !u.replacedBy)
      .sort((a, b) => Object.keys(ROLES).indexOf(a.role) - Object.keys(ROLES).indexOf(b.role) || String(a.fullName).localeCompare(b.fullName, "ar"));
    box.innerHTML = `<div class="table-responsive" style="max-height:420px"><table class="table"><thead><tr><th>الاسم</th><th>الدور</th><th>اسم المستخدم</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td>${esc(u.fullName)}</td><td>${esc(u.roleLabel || ROLES[u.role] || u.role)}</td><td dir="ltr"><code>${esc(u.username)}</code></td>
        <td>${u.active ? `<span class="badge badge-success">مفعّل</span>` : `<span class="badge badge-danger">موقوف</span>`}</td>
        <td class="nowrap">${u.uid === state.user.uid ? `<small class="muted">حسابك</small>` : `<button class="btn btn-sm btn-outline" data-reset="${esc(u.username)}">🔁 كلمة مرور</button>
          <button class="btn btn-sm ${u.active ? "btn-danger" : "btn-secondary"}" data-toggle="${esc(u.username)}" data-active="${u.active ? 1 : 0}">${u.active ? "إيقاف" : "تفعيل"}</button>`}</td></tr>`).join("")}
      </tbody></table></div>`;
    box.querySelectorAll("[data-reset]").forEach((b) => (b.onclick = async () => {
      try { const c = await resetPassword(b.dataset.reset); showCredentials("كلمة المرور الجديدة", [c]); drawAccounts(el); } catch (e) { toast(errorText(e), "error"); }
    }));
    box.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = async () => {
      try { await setAccountActive(b.dataset.toggle, b.dataset.active !== "1"); drawAccounts(el); } catch (e) { toast(errorText(e), "error"); }
    }));
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

function principalDialog(el) {
  openModal({
    title: "إنشاء حساب إداري عالي الصلاحية",
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">الاسم الكامل</label><input class="form-control" name="name" required></div>
      <div class="form-group"><label class="form-label">اسم المستخدم (إنجليزي)</label><input class="form-control" name="username" dir="ltr" required></div>
      <div class="form-group"><label class="form-label">الدور</label><select class="form-select" name="role"><option value="principal">مدير المدرسة</option><option value="developer">مطوّر (كل الصلاحيات)</option></select></div></div>`,
    submitText: "إنشاء",
    onSubmit: async (f) => {
      const cred = await createAccount({ kind: "principal", name: String(f.get("name")).trim() }, String(f.get("username")), f.get("role"));
      showCredentials("تم إنشاء الحساب", [cred]); drawAccounts(el);
    }
  });
}

// ---------------------------------------------------------------- النسخ الاحتياطي
const COLLECTIONS = ["settings", "sections", "subjects", "students", "teachers", "employees", "assignments", "timetables", "attendance", "grades"];
async function readEverything() {
  const out = { exportedAt: nowText(), format: "al-muntaser-backup-1" };
  for (const c of COLLECTIONS) out[c] = (await getDocs(collection(db, c))).docs.map((d) => ({ id: d.id, ...d.data() }));
  return out;
}
async function backupJson() {
  try {
    const data = await readEverything();
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `نسخة_احتياطية_${todayStr()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { toast(errorText(e), "error"); }
}
async function backupXlsx() {
  try {
    const d = await readEverything();
    const sec = Object.fromEntries(d.sections.map((s) => [s.id, s.name]));
    const subj = Object.fromEntries(d.subjects.map((s) => [s.id, s.name]));
    const tch = Object.fromEntries(d.teachers.map((s) => [s.id, s.name]));
    await downloadSheet(`نسخة_كاملة_${todayStr()}.xlsx`, [
      { name: "الطلاب", rows: [["الرقم الوطني", "اسم الطالب", "الشعبة", "هاتف ولي الأمر", "الحالة", "محذوف"], ...d.students.map((s) => [s.nationalId, s.name, sec[s.sectionId], s.guardianPhone, s.status, s.deleted ? "نعم" : ""])] },
      { name: "المعلمون", rows: [["الاسم", "التخصص", "الهاتف", "الرقم الوزاري", "الرقم الوطني"], ...d.teachers.map((t) => [t.name, t.specialization, t.phone, t.ministryId, t.nationalId])] },
      { name: "الموظفون", rows: [["الاسم", "المسمى", "الهاتف", "الرقم الوزاري", "الرقم الوطني"], ...d.employees.map((t) => [t.name, t.title, t.phone, t.ministryId, t.nationalId])] },
      { name: "التكليفات", rows: [["المعلم", "المادة", "الشعبة"], ...d.assignments.map((a) => [tch[a.teacherId], subj[a.subjectId], sec[a.sectionId]])] },
      { name: "الجدول", rows: [["الشعبة", "اليوم", "الحصة", "المادة", "المعلم", "القاعة"], ...d.timetables.flatMap((tt) => Object.entries(tt.slots || {}).map(([k, v]) => [sec[tt.id], ...k.split("|"), subj[v.subjectId], tch[v.teacherId], v.room]))] }
    ]);
  } catch (e) { toast(errorText(e), "error"); }
}

// ---------------------------------------------------------------- الاستيراد الأولي / الاستعادة
function importDialog(el) {
  const m = openModal({
    title: "استيراد البيانات الأولية أو استعادة نسخة احتياطية", wide: true, submitText: "بدء الاستيراد",
    body: `<p>اختر ملف <b>school_data.json</b> (بيانات المنظومة القديمة) أو ملف نسخة احتياطية سابقة.</p>
      <div class="alert-warn">⚠️ السجلات الموجودة بنفس الرقم ستُستبدل بما في الملف. خذ نسخة احتياطية أولاً إن كان النظام يحتوي بيانات.</div>
      <input type="file" class="form-control" name="file" accept=".json" required>
      <label class="check-line"><input type="checkbox" name="accounts" checked> إنشاء حسابات دخول للمعلمين والموظفين ومدير المدرسة (بكلمات مرور جديدة)</label>
      <div class="form-group"><label class="form-label">الرقم الوزاري لمدير المدرسة (اختياري — اتركه فارغاً إن لم يكن متوفراً)</label>
        <input class="form-control" name="principalId" dir="ltr" inputmode="numeric" placeholder="يمكن إضافته لاحقاً من صفحة الكادر"></div>
      <p class="muted">اسم المستخدم لكل معلم وموظف = <b>رقمه الوزاري</b>. من ليس له رقم وزاري (مثل «إضافي» أو «جديد») يكون اسم المستخدم <b>رقمه الوطني</b>.</p>
      <div id="imp-progress" class="muted"></div>`,
    onSubmit: async (f) => {
      const file = f.get("file");
      const principalId = String(f.get("principalId") || "").replace(/\s/g, "");
      if (principalId && !/^\d{3,}$/.test(principalId)) throw new Error("الرقم الوزاري لمدير المدرسة يجب أن يكون أرقاماً فقط (أو اتركه فارغاً).");
      const data = JSON.parse(await file.text());
      const log = (t) => (m.querySelector("#imp-progress").innerHTML += `<div>${esc(t)}</div>`);
      await runImport(data, log);
      if (f.get("accounts") && data.version === 1) {
        const creds = await createImportedAccounts(principalId, log);
        if (creds.length) showCredentials(`تم إنشاء ${creds.length} حساب دخول`, creds);
      }
      invalidate(); toast("تم الاستيراد بنجاح."); render(el);
      return true;
    }
  });
}

async function writeAll(entries, log, label) {
  for (let i = 0; i < entries.length; i += 450) {
    const batch = writeBatch(db);
    entries.slice(i, i + 450).forEach(([path, data]) => batch.set(doc(db, ...path.split("/")), data));
    try { await batch.commit(); }
    catch (e) { log(`✗ ${label || ""}: ${errorText(e)}`); e.message = `${label || ""}: ${e.message}`; throw e; }
  }
  if (label) log(`✓ ${label}: ${entries.length}`);
}
const strip = ({ id, ...rest }) => rest;

async function runImport(data, log) {
  if (data.format === "al-muntaser-backup-1") {        // استعادة نسخة احتياطية من هذا النظام
    for (const c of COLLECTIONS) await writeAll((data[c] || []).filter((x) => !(c === "settings" && x.id === "bootstrap")).map((x) => [`${c}/${x.id}`, strip(x)]), log, c);
  } else if (data.version === 1) {                      // بيانات المنظومة القديمة (school.db)
    const secGrade = Object.fromEntries(data.sections.map((s) => [s.id, s.grade]));
    await writeAll([["settings/school", { ...data.settings, locked: false }]], log, "الإعدادات");
    await writeAll(data.sections.map((s) => [`sections/${s.id}`, strip(s)]), log, "الشعب");
    await writeAll(data.subjects.map((s) => [`subjects/${s.id}`, strip(s)]), log, "المواد");
    await writeAll(data.students.map((s) => [`students/${s.id}`, { ...strip(s), grade: secGrade[s.sectionId] || null, deleted: !!s.deleted, createdAt: nowText() }]), log, "الطلاب");
    await writeAll(data.teachers.map((t) => { const { username, ...r } = strip(t); return [`teachers/${t.id}`, { ...r, legacyUsername: username || null, deleted: false }]; }), log, "المعلمون");
    await writeAll(data.employees.map((t) => { const { username, ...r } = strip(t); return [`employees/${t.id}`, { ...r, legacyUsername: username || null, deleted: false }]; }), log, "الموظفون");
    await writeAll(data.assignments.map((a) => [`assignments/${a.teacherId}__${a.subjectId}__${a.sectionId}`, a]), log, "التكليفات");
    const tts = {};
    data.schedules.forEach((s) => ((tts[s.sectionId] = tts[s.sectionId] || { slots: {} }).slots[`${s.day}|${s.period}`] = { subjectId: s.subjectId, teacherId: s.teacherId, room: s.room || "" }));
    await writeAll(Object.entries(tts).map(([k, v]) => [`timetables/${k}`, v]), log, "جداول الشعب");
    await writeAll(data.grades.map((g) => { const [sectionId, subjectId] = g.id.split("__"); return [`grades/${g.id}`, { sectionId, subjectId, scores: g.scores }]; }), log, "كشوف العلامات");
    await writeAll(data.attendance.map((a) => [`attendance/${a.id}`, strip(a)]), log, "سجلات الحضور");
    // مدير المدرسة كسجل موظف (رقمه الوزاري يضاف لاحقاً من صفحة الكادر)
    await writeAll([["employees/e_principal", { name: "نور الدين العمري", title: "مدير المدرسة", phone: "", ministryId: "", nationalId: "", status: "نشط", deleted: false, createdAt: nowText() }]], log, "سجل مدير المدرسة");
  } else throw new Error("الملف غير معروف.");
  const b = writeBatch(db);
  b.set(doc(collection(db, "audit")), { at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: state.profile.fullName, role: state.profile.role,
    action: "IMPORT_DATA", entity: "system", summary: "استيراد/استعادة بيانات المنظومة", changes: [], undone: false });
  await b.commit();
}

// اسم المستخدم = الرقم الوزاري، وإن لم يوجد رقم وزاري صحيح فالرقم الوطني
export const isAssistantPrincipal = (e) => /مدير/.test(String(e.title || ""));
export function staffUsername(p) {
  const clean = (v) => String(v || "").replace(/\s/g, "").replace(/\.0+$/, "");
  const m = clean(p.ministryId), n = clean(p.nationalId);
  return /^\d{3,}$/.test(m) ? m : /^\d{3,}$/.test(n) ? n : (p.legacyUsername || "");
}

async function createImportedAccounts(principalId, log) {
  invalidate();
  const creds = [];
  const tryCreate = async (person, username, role) => {
    try { creds.push(await createAccount(person, username, role)); }
    catch (e) { log(`✗ ${person.name} (${username}): ${e.message}`); }
  };
  if (principalId) {
    const ref = doc(db, "employees", "e_principal");
    const b = writeBatch(db); b.set(ref, { name: "نور الدين العمري", title: "مدير المدرسة", phone: "", ministryId: principalId, nationalId: "", status: "نشط", deleted: false }, { merge: true }); await b.commit();
    invalidate("employees");
    await tryCreate({ kind: "employee", id: "e_principal", name: "نور الدين العمري", roleLabel: "مدير المدرسة" }, principalId, "principal");
  } else log("• مدير المدرسة: بدون رقم وزاري — أضِفه لاحقاً من «الكادر» ثم أنشئ له حساب الدخول (🔑)");
  // من عليه تكليفات أولاً، حتى يأخذ الحساب السجلُّ الصحيح عند تكرار الشخص بنفس الرقم
  const assignments = await getAssignments();
  const load = (id) => assignments.filter((a) => a.teacherId === id).length;
  const teachers = (await getTeachers()).filter((t) => !t.username).sort((a, b) => load(b.id) - load(a.id));
  const seen = new Set(principalId ? [principalId] : []);
  const skip = (u, name) => { if (seen.has(u)) { log(`• ${name}: نفس الرقم (${u}) مستخدم لسجل آخر لنفس الشخص — حساب واحد يكفي`); return true; } seen.add(u); return false; };
  for (const t of teachers) { const u = staffUsername(t); if (u && !skip(u, t.name)) await tryCreate({ kind: "teacher", id: t.id, name: t.name }, u); }
  for (const e of (await getEmployees()).filter((e) => !e.username && e.id !== "e_principal")) {
    const u = staffUsername(e); if (!u || skip(u, e.name)) continue;
    // المدير المساعد يأخذ صلاحيات مدير المدرسة نفسها
    if (isAssistantPrincipal(e)) await tryCreate({ kind: "employee", id: e.id, name: e.name, roleLabel: e.title }, u, "principal");
    else await tryCreate({ kind: "employee", id: e.id, name: e.name }, u);
  }
  log(`✓ الحسابات: ${creds.length}`);
  return creds;
}
