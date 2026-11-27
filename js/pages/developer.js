// لوحة المطوّر: الموافقة على الحذف، الحسابات، التراجع، الاستيراد الأولي والنسخ الاحتياطي
import {
  state, esc, ROLES, isDev, getSections, getTeachers, getEmployees, getAssignments, getTimetables, commitChange,
  invalidate, invalidateStudents, toast, errorText, confirmBox, openModal, showCredentials, nowText, todayStr, clone
} from "../core.js";
import { db, doc, getDocs, collection, query, where, writeBatch, serverTimestamp } from "../firebase.js";
import { renderAudit } from "../audit-view.js";
import { createAccount, resetPassword, setAccountActive } from "../accounts.js";
import { downloadSheet } from "../excel.js";

const COL_LABEL = { students: "طالب", teachers: "معلم", employees: "موظف" };

export async function render(el) {
  if (!isDev()) { el.innerHTML = ""; return; }
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">🛠️ لوحة المطوّر</h2><p class="page-subtitle">صلاحيات كاملة: الموافقة على الحذف، التراجع عن أي عملية، الحسابات، والبيانات</p></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">🗑️ محذوفات بانتظار موافقتك</h3></div><div id="pending"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">↩️ سجل العمليات والتراجع</h3></div><div id="audit"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">👥 حسابات الدخول</h3><button class="btn btn-sm btn-secondary" id="add-principal">➕ حساب مدير المدرسة / مطوّر</button></div><div id="accounts"></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">💾 البيانات</h3></div>
      <div class="actions-row">
        <button class="btn btn-primary" id="backup-json">⬇️ نسخة احتياطية كاملة (JSON)</button>
        <button class="btn btn-outline" id="backup-xlsx">⬇️ نسخة كاملة (Excel)</button>
        <button class="btn btn-outline" id="import-json">⬆️ استيراد البيانات الأولية / استعادة نسخة</button>
      </div>
      <p class="muted">النسخة الاحتياطية تحفظ كل البيانات في ملف على جهازك. يُنصح بأخذ نسخة كل أسبوع.</p></div>`;
  drawPending(el);
  renderAudit(el.querySelector("#audit"));
  drawAccounts(el);
  el.querySelector("#add-principal").onclick = () => principalDialog(el);
  el.querySelector("#backup-json").onclick = backupJson;
  el.querySelector("#backup-xlsx").onclick = backupXlsx;
  el.querySelector("#import-json").onclick = () => importDialog(el);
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
      ${users.map((u) => `<tr><td>${esc(u.fullName)}</td><td>${ROLES[u.role] || u.role}</td><td dir="ltr"><code>${esc(u.username)}</code></td>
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
      <div id="imp-progress" class="muted"></div>`,
    onSubmit: async (f) => {
      const file = f.get("file");
      const data = JSON.parse(await file.text());
      const log = (t) => (m.querySelector("#imp-progress").innerHTML += `<div>${esc(t)}</div>`);
      await runImport(data, log);
      if (f.get("accounts") && data.version === 1) {
        const creds = await createImportedAccounts(data, log);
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
    await batch.commit();
  }
  if (label) log(`✓ ${label}: ${entries.length}`);
}
const strip = ({ id, ...rest }) => rest;

async function runImport(data, log) {
  if (data.format === "al-muntaser-backup-1") {        // استعادة نسخة احتياطية من هذا النظام
    for (const c of COLLECTIONS) await writeAll((data[c] || []).map((x) => [`${c}/${x.id}`, strip(x)]), log, c);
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
  } else throw new Error("الملف غير معروف.");
  const b = writeBatch(db);
  b.set(doc(collection(db, "audit")), { at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: state.profile.fullName, role: state.profile.role,
    action: "IMPORT_DATA", entity: "system", summary: "استيراد/استعادة بيانات المنظومة", changes: [], undone: false });
  await b.commit();
}

async function createImportedAccounts(data, log) {
  invalidate();
  const creds = [];
  const tryCreate = async (person, username, role) => {
    try { creds.push(await createAccount(person, username, role)); }
    catch (e) { log(`✗ ${person.name} (${username}): ${e.message}`); }
  };
  if (data.principalUsername) await tryCreate({ kind: "principal", name: "نور الدين العمري" }, data.principalUsername, "principal");
  for (const t of await getTeachers()) if (t.legacyUsername && !t.username) await tryCreate({ kind: "teacher", id: t.id, name: t.name }, t.legacyUsername);
  for (const e of await getEmployees()) if (e.legacyUsername && !e.username) await tryCreate({ kind: "employee", id: e.id, name: e.name }, e.legacyUsername);
  log(`✓ الحسابات: ${creds.length}`);
  return creds;
}
