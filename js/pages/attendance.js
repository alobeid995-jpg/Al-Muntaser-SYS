import {
  state, esc, isStaff, isDev, termLocked, teacherHasSection, ATT_STATUS, getSections, getStudents, commitChange,
  openModal, toast, errorText, todayStr, nowText, emptyHtml, sectionOptions
} from "../core.js";
import { db, doc, getDoc, getDocs, collection, query, where } from "../firebase.js";
import { downloadSheet } from "../excel.js";

let sel = { sectionId: "", date: todayStr() };

export async function render(el) {
  const sections = await getSections();
  const allowed = isStaff() ? sections.map((s) => s.id) : (state.profile.sections || []);
  if (!allowed.includes(sel.sectionId)) sel.sectionId = allowed[0] || "";
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">رصد الحضور والغياب اليومي</h2>
      <p class="page-subtitle">${isStaff() ? "جميع الشعب" : "الشعب المكلف بها فقط"}</p></div>
      <div class="actions-row"><button class="btn btn-outline" id="report-btn">⬇️ تقرير حضور لفترة (Excel)</button></div></div>
    <div class="card filters">
      <select class="form-select" id="sec">${sectionOptions(sections, sel.sectionId, { onlyIds: allowed })}</select>
      <input class="form-control" type="date" id="date" value="${sel.date}" max="${todayStr()}">
    </div>
    <div class="card" id="sheet"></div>`;
  el.querySelector("#sec").onchange = (e) => { sel.sectionId = e.target.value; drawSheet(el, sections); };
  el.querySelector("#date").onchange = (e) => { sel.date = e.target.value || todayStr(); drawSheet(el, sections); };
  el.querySelector("#report-btn").onclick = () => reportDialog(sections, allowed);
  if (!allowed.length) { el.querySelector("#sheet").innerHTML = emptyHtml("لا توجد شعب مكلف بها", "تواصل مع الإدارة لإسناد التكليفات."); return; }
  drawSheet(el, sections);
}

async function drawSheet(el, sections) {
  const box = el.querySelector("#sheet");
  if (!sel.sectionId) { box.innerHTML = emptyHtml("اختر الشعبة"); return; }
  box.innerHTML = `<div class="skeleton skeleton-text"></div>`;
  try {
    const sec = sections.find((s) => s.id === sel.sectionId);
    const [students, snap] = await Promise.all([getStudents({ sectionId: sel.sectionId }), getDoc(doc(db, "attendance", `${sel.date}__${sel.sectionId}`))]);
    const existing = snap.exists() ? snap.data() : null;
    const records = { ...(existing?.records || {}) }, excuses = { ...(existing?.excuses || {}) };
    const readOnly = (termLocked() && !isDev()) || !teacherHasSection(sel.sectionId);
    if (!students.length) { box.innerHTML = emptyHtml("لا يوجد طلاب في هذه الشعبة"); return; }
    box.innerHTML = `
      <div class="card-header"><h3 class="card-title">${esc(sec.name)} — ${sel.date}</h3>
        <div>${existing ? `<span class="badge badge-success">مرصود${existing.recordedBy ? ` — ${esc(existing.recordedBy)}` : ""}</span>` : `<span class="badge badge-warning">لم يُرصد بعد</span>`}
        ${readOnly ? `<span class="badge badge-danger">للقراءة فقط</span>` : ""}</div></div>
      ${readOnly ? "" : `<div class="actions-row" style="margin-bottom:.8rem"><button class="btn btn-sm btn-outline" id="all-present">✅ الكل حاضر</button></div>`}
      <div class="table-responsive"><table class="table"><thead><tr><th>#</th><th>اسم الطالب</th><th>الحالة</th><th>العذر</th></tr></thead><tbody>
      ${students.map((s, i) => {
        const st = records[s.id] || "present";
        return `<tr data-id="${s.id}"><td>${i + 1}</td><td><b>${esc(s.name)}</b></td>
          <td class="status-group">${Object.entries(ATT_STATUS).map(([k, v]) => `<label class="status-pill ${k}"><input type="radio" name="st_${s.id}" value="${k}" ${st === k ? "checked" : ""} ${readOnly ? "disabled" : ""}><span>${v.label}</span></label>`).join("")}</td>
          <td><input class="form-control excuse" value="${esc(excuses[s.id] || "")}" placeholder="سبب الغياب أو العذر" ${readOnly ? "disabled" : ""}></td></tr>`;
      }).join("")}</tbody></table></div>
      ${readOnly ? "" : `<button class="btn btn-primary" id="save-att">💾 حفظ الحضور</button>`}`;
    box.querySelector("#all-present")?.addEventListener("click", () => box.querySelectorAll('input[value="present"]').forEach((r) => (r.checked = true)));
    box.querySelector("#save-att")?.addEventListener("click", async (e) => {
      const btn = e.target; btn.disabled = true;
      try {
        const newRec = {}, newEx = {};
        box.querySelectorAll("tr[data-id]").forEach((tr) => {
          newRec[tr.dataset.id] = tr.querySelector("input[type=radio]:checked")?.value || "present";
          const ex = tr.querySelector(".excuse").value.trim();
          if (ex) newEx[tr.dataset.id] = ex;
        });
        const counts = Object.values(newRec).reduce((a, s) => ((a[s] = (a[s] || 0) + 1), a), {});
        await commitChange({ action: "SAVE_ATTENDANCE", entity: "attendance",
          summary: `رصد حضور ${sec.name} بتاريخ ${sel.date} (غياب ${counts.absent || 0}، تأخر ${counts.late || 0})`,
          writes: [{ path: `attendance/${sel.date}__${sel.sectionId}`, before: existing, data: {
            date: sel.date, sectionId: sel.sectionId, records: newRec, excuses: newEx, recordedBy: state.profile.fullName, updatedAt: nowText() } }] });
        toast("تم حفظ الحضور بنجاح."); drawSheet(el, sections);
      } catch (err) { toast(errorText(err), "error"); btn.disabled = false; }
    });
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

function reportDialog(sections, allowed) {
  openModal({
    title: "تقرير الحضور لفترة", submitText: "⬇️ تنزيل Excel",
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">الشعبة</label><select class="form-select" name="sec">${isStaff() ? `<option value="">كل الشعب</option>` : ""}${sections.filter((s) => allowed.includes(s.id)).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">من تاريخ</label><input class="form-control" type="date" name="from" required value="${todayStr().slice(0, 8)}01"></div>
      <div class="form-group"><label class="form-label">إلى تاريخ</label><input class="form-control" type="date" name="to" required value="${todayStr()}"></div></div>`,
    onSubmit: async (f) => {
      const secId = f.get("sec"), from = f.get("from"), to = f.get("to");
      const q = secId ? query(collection(db, "attendance"), where("sectionId", "==", secId)) : query(collection(db, "attendance"), where("date", ">=", from), where("date", "<=", to));
      const docs = (await getDocs(q)).docs.map((d) => d.data()).filter((d) => d.date >= from && d.date <= to);
      const secs = secId ? sections.filter((s) => s.id === secId) : sections.filter((s) => allowed.includes(s.id));
      const sheets = [];
      const summary = [["الشعبة", "اسم الطالب", "أيام مرصودة", "حاضر", "غائب", "متأخر", "بعذر", "نسبة الحضور %"]];
      for (const sec of secs) {
        const students = await getStudents({ sectionId: sec.id });
        const days = docs.filter((d) => d.sectionId === sec.id).sort((a, b) => a.date.localeCompare(b.date));
        const rows = [["اسم الطالب", ...days.map((d) => d.date), "غائب", "متأخر", "بعذر"]];
        for (const s of students) {
          const c = { present: 0, absent: 0, late: 0, excused: 0 };
          const line = days.map((d) => { const st = d.records?.[s.id]; if (st) c[st]++; return st ? ATT_STATUS[st].label : ""; });
          rows.push([s.name, ...line, c.absent, c.late, c.excused]);
          const n = c.present + c.absent + c.late + c.excused;
          summary.push([sec.name, s.name, n, c.present, c.absent, c.late, c.excused, n ? Math.round(((c.present + c.late) / n) * 1000) / 10 : ""]);
        }
        sheets.push({ name: sec.name, rows });
      }
      await downloadSheet(`الحضور_${from}_إلى_${to}.xlsx`, [{ name: "الملخص", rows: summary }, ...sheets]);
    }
  });
}
