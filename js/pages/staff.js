import {
  state, esc, canManage, isDev, getTeachers, getEmployees, getSections, getSubjects, getAssignments, getTimetables,
  commitChange, patchDoc, openModal, confirmBox, toast, errorText, invalidate, newId, nowText, todayStr, emptyHtml,
  syncTeacherAccess, showCredentials, sectionOptions, clone
} from "../core.js";
import { db, doc, getDoc } from "../firebase.js";
import { createAccount, resetPassword, setAccountActive, validUsername } from "../accounts.js";
import { downloadSheet } from "../excel.js";
import { staffUsername, isAssistantPrincipal } from "./developer.js";

let tab = "teachers";

export async function render(el) {
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">الكادر التعليمي والإداري</h2>
      <p class="page-subtitle">المعلمون والموظفون، حسابات الدخول، والتكليفات الأكاديمية</p></div>
      <div class="actions-row">
        ${canManage() ? `<button class="btn btn-primary" id="add-btn">➕ إضافة</button>` : ""}
        <button class="btn btn-outline" id="export-btn">⬇️ تنزيل Excel</button>
      </div></div>
    <div class="tabs"><button class="tab ${tab === "teachers" ? "active" : ""}" data-tab="teachers">👨‍🏫 المعلمون</button>
      <button class="tab ${tab === "employees" ? "active" : ""}" data-tab="employees">📋 الموظفون الإداريون</button></div>
    <div class="card"><div id="list"></div></div>`;
  el.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(el); }));
  el.querySelector("#add-btn")?.addEventListener("click", () => editPerson(el, tab, null));
  el.querySelector("#export-btn").onclick = exportStaff;
  draw(el);
}

async function draw(el) {
  const list = el.querySelector("#list");
  try {
    if (tab === "teachers") {
      const [teachers, assignments] = await Promise.all([getTeachers(), getAssignments()]);
      if (!teachers.length) { list.innerHTML = emptyHtml("لا يوجد معلمون بعد"); return; }
      list.innerHTML = `<div class="table-responsive"><table class="table"><thead><tr><th>#</th><th>الاسم</th><th>التخصص</th><th>الهاتف</th><th>التكليفات</th><th>حساب الدخول</th>${canManage() ? "<th></th>" : ""}</tr></thead><tbody>
        ${teachers.map((t, i) => `<tr><td>${i + 1}</td><td><b>${esc(t.name)}</b><br><small class="muted">${esc(t.rank || "")}</small></td><td>${esc(t.specialization)}</td>
          <td dir="ltr">${esc(t.phone)}</td><td><span class="badge badge-info">${assignments.filter((a) => a.teacherId === t.id).length}</span></td>
          <td>${t.username ? `<code dir="ltr">${esc(t.username)}</code>` : `<span class="muted">بدون حساب</span>`}</td>
          ${canManage() ? `<td class="nowrap">
            <button class="btn btn-sm btn-secondary" data-act="edit" data-id="${t.id}" title="تعديل">✏️</button>
            <button class="btn btn-sm btn-primary" data-act="assign" data-id="${t.id}" title="التكليفات">📚 تكليفات</button>
            <button class="btn btn-sm btn-outline" data-act="account" data-id="${t.id}" title="حساب الدخول">🔑</button>
            <button class="btn btn-sm btn-outline" data-act="transfer" data-id="${t.id}" title="نقل التكليفات لمعلم آخر">🔄</button>
            <button class="btn btn-sm btn-danger" data-act="delete" data-id="${t.id}" title="حذف">🗑️</button></td>` : ""}</tr>`).join("")}
        </tbody></table></div>`;
      bind(el, list, teachers, "teachers");
    } else {
      const emps = await getEmployees();
      if (!emps.length) { list.innerHTML = emptyHtml("لا يوجد موظفون بعد"); return; }
      list.innerHTML = `<div class="table-responsive"><table class="table"><thead><tr><th>#</th><th>الاسم</th><th>المسمى الوظيفي</th><th>الهاتف</th><th>حساب الدخول</th>${canManage() ? "<th></th>" : ""}</tr></thead><tbody>
        ${emps.map((t, i) => `<tr><td>${i + 1}</td><td><b>${esc(t.name)}</b></td><td>${esc(t.title)}</td><td dir="ltr">${esc(t.phone)}</td>
          <td>${t.username ? `<code dir="ltr">${esc(t.username)}</code>` : `<span class="muted">بدون حساب</span>`}</td>
          ${canManage() ? `<td class="nowrap"><button class="btn btn-sm btn-secondary" data-act="edit" data-id="${t.id}">✏️</button>
            <button class="btn btn-sm btn-outline" data-act="account" data-id="${t.id}">🔑</button>
            <button class="btn btn-sm btn-danger" data-act="delete" data-id="${t.id}">🗑️</button></td>` : ""}</tr>`).join("")}
        </tbody></table></div>`;
      bind(el, list, emps, "employees");
    }
  } catch (e) { list.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

function bind(el, list, people, col) {
  list.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => {
    const p = people.find((x) => x.id === b.dataset.id);
    ({ edit: () => editPerson(el, col, p), assign: () => assignmentsDialog(el, p), account: () => accountDialog(el, col, p),
      transfer: () => transferDialog(el, p), delete: () => deletePerson(el, col, p) })[b.dataset.act]();
  }));
}

function editPerson(el, col, p) {
  const isNew = !p, teacher = col === "teachers";
  p = p || { status: "نشط" };
  openModal({
    title: isNew ? (teacher ? "إضافة معلم" : "إضافة موظف إداري") : `تعديل: ${p.name}`,
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">الاسم الكامل *</label><input class="form-control" name="name" required value="${esc(p.name)}"></div>
      ${teacher ? `<div class="form-group"><label class="form-label">التخصص *</label><input class="form-control" name="specialization" required value="${esc(p.specialization)}"></div>
        <div class="form-group"><label class="form-label">الرتبة</label><input class="form-control" name="rank" value="${esc(p.rank || "معلم ممارس")}"></div>`
        : `<div class="form-group"><label class="form-label">المسمى الوظيفي *</label><input class="form-control" name="title" required value="${esc(p.title)}"></div>`}
      <div class="form-group"><label class="form-label">الهاتف</label><input class="form-control" name="phone" dir="ltr" value="${esc(p.phone)}"></div>
      <div class="form-group"><label class="form-label">الرقم الوزاري</label><input class="form-control" name="ministryId" dir="ltr" value="${esc(p.ministryId)}"></div>
      <div class="form-group"><label class="form-label">الرقم الوطني</label><input class="form-control" name="nationalId" dir="ltr" value="${esc(p.nationalId)}"></div>
      ${isNew ? `<label class="check-line"><input type="checkbox" name="makeAccount" checked> إنشاء حساب دخول (اسم المستخدم = الرقم الوزاري، أو الرقم الوطني إن لم يوجد)</label>` : ""}
    </div>`,
    onSubmit: async (f) => {
      const data = { name: String(f.get("name")).trim(), phone: String(f.get("phone") || "").trim(), ministryId: String(f.get("ministryId") || "").trim(), nationalId: String(f.get("nationalId") || "").trim() };
      if (teacher) { data.specialization = String(f.get("specialization")).trim(); data.rank = String(f.get("rank") || "").trim(); }
      else data.title = String(f.get("title")).trim();
      const label = teacher ? "المعلم" : "الموظف";
      if (isNew) {
        const username = f.get("makeAccount") ? staffUsername(data) : "";
        if (f.get("makeAccount") && !validUsername(username)) throw new Error("لإنشاء حساب دخول اكتب الرقم الوزاري أو الرقم الوطني (أرقام فقط).");
        const id = newId(teacher ? "t" : "e");
        await commitChange({ action: teacher ? "CREATE_TEACHER" : "CREATE_EMPLOYEE", entity: col, summary: `إضافة ${label} ${data.name}`,
          writes: [{ path: `${col}/${id}`, before: null, data: { ...data, status: "نشط", deleted: false, createdAt: nowText() } }] });
        invalidate(col);
        if (username) {
          const vp = !teacher && isAssistantPrincipal(data);
          const cred = await createAccount({ kind: teacher ? "teacher" : "employee", id, name: data.name, roleLabel: vp ? data.title : undefined }, username, vp ? "principal" : null);
          showCredentials("تم إنشاء حساب الدخول", [cred]);
        }
      } else {
        await patchDoc(`${col}/${p.id}`, data, teacher ? "UPDATE_TEACHER" : "UPDATE_EMPLOYEE", `تعديل بيانات ${label} ${data.name}`, col);
      }
      invalidate(col); toast("تم الحفظ."); draw(el);
    }
  });
}

async function deletePerson(el, col, p) {
  if (!(await confirmBox(`هل أنت متأكد من حذف <b>${esc(p.name)}</b>؟ سيتم إيقاف حساب دخوله أيضاً.`, "حذف"))) return;
  try {
    const { id, ...before } = p;
    const writes = [{ path: `${col}/${p.id}`, before, data: { ...before, deleted: true, deletedAt: nowText(), deletedBy: state.profile.fullName, deletedByRole: state.profile.role } }];
    if (p.uid) {
      const u = await getDoc(doc(db, "users", p.uid));
      if (u.exists()) writes.push({ path: `users/${p.uid}`, before: u.data(), data: { ...u.data(), active: false } });
    }
    await commitChange({ action: col === "teachers" ? "DELETE_TEACHER" : "DELETE_EMPLOYEE", entity: col, summary: `حذف ${col === "teachers" ? "المعلم" : "الموظف"} ${p.name}`, writes });
    invalidate(col); toast("تم الحذف."); draw(el);
  } catch (e) { toast(errorText(e), "error"); }
}

// ---------------------------------------------------------------- حساب الدخول
async function accountDialog(el, col, p) {
  const kind = col === "teachers" ? "teacher" : "employee";
  if (!p.username) {
    openModal({
      title: `إنشاء حساب دخول: ${p.name}`,
      body: `<div class="form-group"><label class="form-label">اسم المستخدم</label><input class="form-control" name="username" dir="ltr" required value="${esc(staffUsername(p))}"></div>
        <p class="muted">الافتراضي هو الرقم الوزاري. ستُولَّد كلمة مرور عشوائية قوية وتظهر لك مرة واحدة.</p>
        ${kind === "employee" && isAssistantPrincipal(p) ? `<div class="alert-warn">هذا الحساب سيأخذ صلاحيات مدير المدرسة كاملة (${esc(p.title)}).</div>` : ""}`,
      submitText: "إنشاء الحساب",
      onSubmit: async (f) => {
        const vp = kind === "employee" && isAssistantPrincipal(p);
        const cred = await createAccount({ kind, id: p.id, name: p.name, roleLabel: vp ? p.title : undefined }, String(f.get("username")), vp ? "principal" : null);
        invalidate(col); draw(el); showCredentials("تم إنشاء الحساب", [cred]);
      }
    });
    return;
  }
  const u = p.uid ? await getDoc(doc(db, "users", p.uid)) : null;
  const active = u?.exists() && u.data().active;
  const m = openModal({
    title: `حساب الدخول: ${p.name}`, cancelText: "إغلاق",
    body: `<p>اسم المستخدم: <code dir="ltr">${esc(p.username)}</code> — الحالة: ${active ? `<span class="badge badge-success">مفعّل</span>` : `<span class="badge badge-danger">موقوف</span>`}</p>
      <div class="actions-row"><button type="button" class="btn btn-primary" id="reset">🔁 إعادة تعيين كلمة المرور</button>
      <button type="button" class="btn ${active ? "btn-danger" : "btn-secondary"}" id="toggle">${active ? "⛔ إيقاف الحساب" : "✅ تفعيل الحساب"}</button></div>`
  });
  m.querySelector("#reset").onclick = async () => {
    try { const cred = await resetPassword(p.username); m.close(); invalidate(col); draw(el); showCredentials("كلمة المرور الجديدة", [cred]); }
    catch (e) { toast(errorText(e), "error"); }
  };
  m.querySelector("#toggle").onclick = async () => {
    try { await setAccountActive(p.username, !active); m.close(); toast("تم."); } catch (e) { toast(errorText(e), "error"); }
  };
}

// ---------------------------------------------------------------- التكليفات (Rule-01: المادة من منهاج صف الشعبة)
async function assignmentsDialog(el, t) {
  const [sections, subjects] = await Promise.all([getSections(), getSubjects()]);
  const drawBody = async () => {
    invalidate("assignments");
    const mine = (await getAssignments()).filter((a) => a.teacherId === t.id)
      .map((a) => ({ ...a, sec: sections.find((s) => s.id === a.sectionId), sub: subjects.find((s) => s.id === a.subjectId) }))
      .sort((a, b) => (a.sec?.code || "").localeCompare(b.sec?.code || ""));
    return `<table class="table"><thead><tr><th>الشعبة</th><th>المادة</th><th></th></tr></thead><tbody>
      ${mine.length ? mine.map((a) => `<tr><td>${esc(a.sec?.name)}</td><td>${esc(a.sub?.name)}</td><td><button type="button" class="btn btn-sm btn-danger" data-rm="${a.id}">إلغاء</button></td></tr>`).join("") : `<tr><td colspan="3" class="muted">لا توجد تكليفات.</td></tr>`}
      </tbody></table>
      <h4 class="sub-title">إضافة تكليف</h4>
      <div class="form-grid"><select class="form-select" id="a-sec">${sectionOptions(sections)}</select><select class="form-select" id="a-sub"><option value="">اختر الشعبة أولاً</option></select>
      <button type="button" class="btn btn-secondary" id="a-add">➕ إضافة</button></div>`;
  };
  const m = openModal({ title: `تكليفات: ${t.name}`, wide: true, cancelText: "إغلاق", body: `<div id="a-body">⏳</div>` });
  const refresh = async () => {
    const box = m.querySelector("#a-body");
    box.innerHTML = await drawBody();
    const secSel = box.querySelector("#a-sec"), subSel = box.querySelector("#a-sub");
    secSel.onchange = () => {
      const sec = sections.find((s) => s.id === secSel.value);
      subSel.innerHTML = sec ? `<option value="">اختر المادة...</option>` + subjects.filter((s) => s.grade === sec.grade).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("") : `<option value="">اختر الشعبة أولاً</option>`;
    };
    box.querySelector("#a-add").onclick = async () => {
      const sec = sections.find((s) => s.id === secSel.value), sub = subjects.find((s) => s.id === subSel.value);
      if (!sec || !sub) return toast("اختر الشعبة والمادة.", "error");
      if (sub.grade !== sec.grade) return toast("المادة ليست من منهاج هذا الصف.", "error");
      const id = `${t.id}__${sub.id}__${sec.id}`;
      if ((await getAssignments()).some((a) => a.id === id)) return toast("التكليف موجود مسبقاً.", "error");
      try {
        await commitChange({ action: "CREATE_ASSIGNMENT", entity: "assignments", summary: `تكليف ${t.name} بمادة ${sub.name} في ${sec.name}`,
          writes: [{ path: `assignments/${id}`, before: null, data: { teacherId: t.id, subjectId: sub.id, sectionId: sec.id } }] });
        await syncTeacherAccess([t.id]); toast("تمت الإضافة."); refresh(); draw(el);
      } catch (e) { toast(errorText(e), "error"); }
    };
    box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => {
      const a = (await getAssignments()).find((x) => x.id === b.dataset.rm);
      try {
        const { id, ...before } = a;
        await commitChange({ action: "DELETE_ASSIGNMENT", entity: "assignments", summary: `إلغاء تكليف ${t.name} (${subjects.find((s) => s.id === a.subjectId)?.name} — ${sections.find((s) => s.id === a.sectionId)?.name})`,
          writes: [{ path: `assignments/${a.id}`, before, data: null }] });
        await syncTeacherAccess([t.id]); toast("تم الإلغاء."); refresh(); draw(el);
      } catch (e) { toast(errorText(e), "error"); }
    }));
  };
  refresh();
}

// ---------------------------------------------------------------- نقل التكليفات والحصص لمعلم آخر
async function transferDialog(el, t) {
  const teachers = (await getTeachers()).filter((x) => x.id !== t.id);
  openModal({
    title: `نقل تكليفات وحصص: ${t.name}`,
    body: `<div class="form-group"><label class="form-label">المعلم الذي سيستلم التكليفات</label><select class="form-select" name="target" required>
      <option value="">اختر...</option>${teachers.map((x) => `<option value="${x.id}">${esc(x.name)} — ${esc(x.specialization)}</option>`).join("")}</select></div>`,
    submitText: "نقل",
    onSubmit: async (f) => {
      const target = teachers.find((x) => x.id === f.get("target"));
      if (!target) throw new Error("اختر المعلم.");
      invalidate("assignments", "timetables");
      const [assignments, tts] = await Promise.all([getAssignments(), getTimetables()]);
      const mine = assignments.filter((a) => a.teacherId === t.id);
      // التحقق من عدم التعارض في الجدول
      const busy = new Set(); tts.forEach((tt) => Object.entries(tt.slots || {}).forEach(([k, v]) => v.teacherId === target.id && busy.add(k)));
      const writes = [];
      for (const tt of tts) {
        let changed = false; const slots = clone(tt.slots || {});
        for (const [k, v] of Object.entries(slots)) if (v.teacherId === t.id) {
          if (busy.has(k)) throw new Error(`لا يمكن النقل: ${target.name} لديه حصة في نفس الوقت (${k.replace("|", " الحصة ")}).`);
          busy.add(k); v.teacherId = target.id; changed = true;
        }
        if (changed) { const { id, ...before } = tt; writes.push({ path: `timetables/${tt.id}`, before, data: { ...before, slots } }); }
      }
      for (const a of mine) {
        const { id, ...before } = a;
        writes.push({ path: `assignments/${a.id}`, before, data: null });
        const nid = `${target.id}__${a.subjectId}__${a.sectionId}`;
        if (!assignments.some((x) => x.id === nid)) writes.push({ path: `assignments/${nid}`, before: null, data: { ...before, teacherId: target.id } });
      }
      if (!writes.length) throw new Error("لا توجد تكليفات أو حصص لنقلها.");
      await commitChange({ action: "TRANSFER_TEACHER", entity: "assignments", summary: `نقل تكليفات وحصص ${t.name} إلى ${target.name}`, writes });
      await syncTeacherAccess([t.id, target.id]);
      invalidate("assignments", "timetables"); toast("تم النقل بنجاح."); draw(el);
    }
  });
}

async function exportStaff() {
  const [teachers, emps, assignments] = await Promise.all([getTeachers(), getEmployees(), getAssignments()]);
  await downloadSheet(`الكادر_${todayStr()}.xlsx`, [
    { name: "المعلمون", rows: [["الاسم", "التخصص", "الرتبة", "الهاتف", "الرقم الوزاري", "الرقم الوطني", "عدد التكليفات", "اسم المستخدم"],
      ...teachers.map((t) => [t.name, t.specialization, t.rank, t.phone, t.ministryId, t.nationalId, assignments.filter((a) => a.teacherId === t.id).length, t.username || ""])] },
    { name: "الموظفون", rows: [["الاسم", "المسمى الوظيفي", "الهاتف", "الرقم الوزاري", "الرقم الوطني", "اسم المستخدم"],
      ...emps.map((t) => [t.name, t.title, t.phone, t.ministryId, t.nationalId, t.username || ""])] }
  ]);
}
