// محرر البيانات العام للمطوّر: تعديل أي سجل في المنظومة (كل تعديل يُسجَّل ويمكن التراجع عنه)
import { db, doc, getDoc, getDocs, collection } from "./firebase.js";
import { esc, commitChange, openModal, confirmBox, toast, errorText, invalidate, invalidateStudents, clone, getSections, getSubjects, getTeachers } from "./core.js";

export const EDITABLE = {
  students: "الطلاب", teachers: "المعلمون", employees: "الموظفون", sections: "الشعب", subjects: "المواد",
  assignments: "التكليفات", timetables: "جداول الشعب", grades: "كشوف العلامات", attendance: "سجلات الحضور",
  users: "حسابات المستخدمين", settings: "الإعدادات"
};

const typeOf = (v) => (v === null || v === undefined ? "null" : Array.isArray(v) ? "json" : typeof v === "object" ? "json" : typeof v);

/** فتح سجل للتعديل. onDone تُستدعى بعد الحفظ أو الحذف */
export async function openDocEditor(path, onDone = () => {}) {
  const snap = await getDoc(doc(db, ...path.split("/")));
  const before = snap.exists() ? snap.data() : null;
  const data = before || {};
  const row = (k, v) => {
    const t = typeOf(v);
    const input = t === "boolean" ? `<select class="form-select" data-type="boolean"><option value="true" ${v ? "selected" : ""}>true</option><option value="false" ${!v ? "selected" : ""}>false</option></select>`
      : t === "number" ? `<input class="form-control" data-type="number" dir="ltr" value="${esc(v)}">`
      : t === "json" ? `<textarea class="form-control json-field" data-type="json" dir="ltr" rows="${Math.min(14, 2 + JSON.stringify(v, null, 1).split("\n").length)}">${esc(JSON.stringify(v, null, 1))}</textarea>`
      : t === "null" ? `<input class="form-control" data-type="null" dir="ltr" value="" placeholder="(فارغ)">`
      : `<input class="form-control" data-type="string" value="${esc(v)}">`;
    return `<div class="editor-row" data-key="${esc(k)}"><label class="form-label"><code>${esc(k)}</code> <small class="muted">${t}</small></label>
      <div class="editor-input">${input}<button type="button" class="btn btn-sm btn-outline rm-field" title="حذف الحقل">✕</button></div></div>`;
  };
  const m = openModal({
    title: `تعديل: ${path}`, wide: true, submitText: "💾 حفظ التعديل",
    body: `${before ? "" : `<div class="alert-warn">هذا السجل غير موجود — الحفظ سينشئه.</div>`}
      <div id="ed-fields">${Object.keys(data).sort().map((k) => row(k, data[k])).join("")}</div>
      <div class="form-grid" style="margin-top:.6rem"><input class="form-control" id="new-key" dir="ltr" placeholder="اسم حقل جديد">
        <select class="form-select" id="new-type"><option value="string">نص</option><option value="number">رقم</option><option value="boolean">true/false</option><option value="json">قائمة/كائن (JSON)</option></select>
        <button type="button" class="btn btn-outline" id="add-field">➕ إضافة حقل</button></div>
      ${before ? `<hr style="margin:1rem 0"><button type="button" class="btn btn-danger" id="del-doc">🗑️ حذف هذا السجل نهائياً</button>` : ""}`,
    onSubmit: async () => {
      const out = {};
      for (const r of m.querySelectorAll(".editor-row")) {
        const el = r.querySelector("[data-type]"), k = r.dataset.key, t = el.dataset.type, raw = el.value;
        if (t === "number") { const n = Number(raw); if (!isFinite(n) || raw.trim() === "") throw new Error(`الحقل ${k} يجب أن يكون رقماً.`); out[k] = n; }
        else if (t === "boolean") out[k] = raw === "true";
        else if (t === "json") { try { out[k] = JSON.parse(raw); } catch { throw new Error(`صيغة JSON غير صحيحة في الحقل ${k}.`); } }
        else if (t === "null") out[k] = raw === "" ? null : raw;
        else out[k] = raw;
      }
      await commitChange({ action: "DEV_EDIT", entity: path.split("/")[0], summary: `تعديل مباشر للسجل ${path}`, writes: [{ path, before, data: out }] });
      invalidate(); invalidateStudents(); toast("تم حفظ التعديل."); onDone();
    }
  });
  m.querySelector("#ed-fields").addEventListener("click", (e) => { if (e.target.classList.contains("rm-field")) e.target.closest(".editor-row").remove(); });
  m.querySelector("#add-field").onclick = () => {
    const k = m.querySelector("#new-key").value.trim();
    if (!k || m.querySelector(`.editor-row[data-key="${CSS.escape(k)}"]`)) return toast("اكتب اسم حقل جديد غير مكرر.", "error");
    const t = m.querySelector("#new-type").value;
    m.querySelector("#ed-fields").insertAdjacentHTML("beforeend", row(k, t === "number" ? 0 : t === "boolean" ? false : t === "json" ? {} : ""));
    m.querySelector("#new-key").value = "";
  };
  m.querySelector("#del-doc")?.addEventListener("click", async () => {
    if (!(await confirmBox(`حذف السجل <code>${esc(path)}</code> نهائياً؟ (يمكن التراجع من السجل)`, "حذف"))) return;
    try {
      await commitChange({ action: "DEV_DELETE", entity: path.split("/")[0], summary: `حذف مباشر للسجل ${path}`, writes: [{ path, before, data: null }] });
      m.close(); invalidate(); invalidateStudents(); toast("تم الحذف."); onDone();
    } catch (e) { toast(errorText(e), "error"); }
  });
}

/** إصلاح حصة في الجدول: عرضها مع خيارات التعديل أو الحذف */
export async function openSlotFix(sectionId, key, onDone = () => {}) {
  const [sections, subjects, teachers] = await Promise.all([getSections(), getSubjects(), getTeachers(true)]);
  const snap = await getDoc(doc(db, "timetables", sectionId));
  const before = snap.exists() ? snap.data() : { slots: {} };
  const slot = before.slots?.[key];
  const sec = sections.find((s) => s.id === sectionId);
  const [day, per] = key.split("|");
  if (!slot) { toast("الحصة لم تعد موجودة (ربما تم إصلاحها).", "error"); return onDone(); }
  const m = openModal({
    title: `${sec?.name || sectionId} — ${day} الحصة ${per}`, cancelText: "إغلاق",
    body: `<p>المادة: <b>${esc(subjects.find((s) => s.id === slot.subjectId)?.name || "غير موجودة")}</b><br>المعلم: <b>${esc(teachers.find((t) => t.id === slot.teacherId)?.name || "غير موجود")}</b><br>القاعة: <b>${esc(slot.room)}</b></p>
      <div class="actions-row"><a class="btn btn-primary" href="#/timetable/${encodeURIComponent(sectionId)}" id="go-tt">🗓️ فتح جدول الشعبة لتعديل الحصة</a>
      <button type="button" class="btn btn-danger" id="del-slot">🗑️ حذف هذه الحصة</button></div>`
  });
  m.querySelector("#go-tt").onclick = () => m.close();
  m.querySelector("#del-slot").onclick = async () => {
    try {
      const slots = clone(before.slots); delete slots[key];
      await commitChange({ action: "DELETE_SCHEDULE", entity: "timetables", summary: `حذف حصة — ${sec?.name} — ${day} الحصة ${per} (إصلاح من فحص البيانات)`,
        writes: [{ path: `timetables/${sectionId}`, before, data: { ...before, slots } }] });
      invalidate("timetables"); m.close(); toast("تم حذف الحصة."); onDone();
    } catch (e) { toast(errorText(e), "error"); }
  };
}

/** متصفح البيانات: اختيار مجموعة ثم سجل */
export async function renderBrowser(box) {
  box.innerHTML = `<div class="filters">
      <select class="form-select" id="br-col">${Object.entries(EDITABLE).map(([k, v]) => `<option value="${k}">${v} (${k})</option>`).join("")}</select>
      <input class="form-control" id="br-q" placeholder="🔍 بحث بالاسم أو الرقم...">
      <button class="btn btn-outline btn-sm" id="br-load">عرض</button></div><div id="br-list" class="muted">اختر المجموعة واضغط «عرض».</div>`;
  let rows = [];
  const draw = () => {
    const q = box.querySelector("#br-q").value.trim();
    const list = rows.filter((r) => !q || r.label.includes(q) || r.id.includes(q)).slice(0, 200);
    box.querySelector("#br-list").innerHTML = list.length ? `<div class="table-responsive" style="max-height:420px"><table class="table"><tbody>
      ${list.map((r) => `<tr><td dir="ltr"><code>${esc(r.id)}</code></td><td>${esc(r.label)}</td><td><button class="btn btn-sm btn-secondary" data-path="${esc(r.path)}">✏️ تعديل</button></td></tr>`).join("")}
      </tbody></table></div><p class="muted">${rows.length} سجل${rows.length > 200 ? " (يظهر أول 200 — استخدم البحث)" : ""}</p>` : `<p class="muted">لا نتائج.</p>`;
    box.querySelectorAll("[data-path]").forEach((b) => (b.onclick = () => openDocEditor(b.dataset.path, load)));
  };
  const load = async () => {
    const col = box.querySelector("#br-col").value;
    box.querySelector("#br-list").innerHTML = "⏳";
    try {
      const snap = await getDocs(collection(db, col));
      rows = snap.docs.map((d) => { const x = d.data(); return { id: d.id, path: `${col}/${d.id}`, label: [x.name, x.fullName, x.username, x.nationalId, x.date, x.code].filter(Boolean).join(" — ") }; });
      draw();
    } catch (e) { box.querySelector("#br-list").innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
  };
  box.querySelector("#br-load").onclick = load;
  box.querySelector("#br-col").onchange = load;
  box.querySelector("#br-q").oninput = draw;
}
