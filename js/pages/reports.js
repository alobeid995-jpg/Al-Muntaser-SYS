import { state, esc, canManage, getSections, getStudents, getTeachers, getAssignments, getTimetables, patchDoc, loadSettings, confirmBox, toast, errorText, todayStr } from "../core.js";
import { renderAudit } from "../audit-view.js";
import { updateLockBadge } from "../app.js";
import { downloadSheet } from "../excel.js";

export async function render(el) {
  const [sections, students, teachers, assignments, tts] = await Promise.all([getSections(), getStudents(), getTeachers(), getAssignments(), getTimetables()]);
  const periodsOf = (tid) => tts.reduce((n, tt) => n + Object.values(tt.slots || {}).filter((v) => v.teacherId === tid).length, 0);
  const locked = !!state.settings.locked;
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">التقارير والرقابة الإدارية</h2><p class="page-subtitle">إحصائيات الشعب، أنصبة المعلمين، إقفال الفصل، وسجل العمليات</p></div>
      <div class="actions-row"><button class="btn btn-outline" id="export">⬇️ تنزيل التقرير (Excel)</button></div></div>
    ${canManage() ? `<div class="card lock-card ${locked ? "locked" : ""}"><div><h3 class="card-title">${locked ? "🔒 الفصل الدراسي مقفل" : "🔓 الفصل الدراسي مفتوح"}</h3>
      <p class="muted">عند الإقفال تصبح العلامات والحضور للقراءة فقط لجميع المستخدمين.</p></div>
      <button class="btn ${locked ? "btn-secondary" : "btn-danger"}" id="lock-btn">${locked ? "فتح الفصل للتعديل" : "إقفال واعتماد الفصل"}</button></div>` : ""}
    <div class="grid-2">
      <div class="card"><div class="card-header"><h3 class="card-title">الطلاب حسب الشعبة</h3><span class="badge badge-primary">${students.length} طالب</span></div>
        <table class="table"><thead><tr><th>الشعبة</th><th>القاعة</th><th>عدد الطلاب</th></tr></thead><tbody>
        ${sections.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.room)}</td><td>${students.filter((x) => x.sectionId === s.id).length}</td></tr>`).join("")}</tbody></table></div>
      <div class="card"><div class="card-header"><h3 class="card-title">أنصبة المعلمين</h3></div>
        <div class="table-responsive" style="max-height:520px"><table class="table"><thead><tr><th>المعلم</th><th>التخصص</th><th>الشعب</th><th>الحصص الأسبوعية</th></tr></thead><tbody>
        ${teachers.map((t) => ({ t, p: periodsOf(t.id), s: new Set(assignments.filter((a) => a.teacherId === t.id).map((a) => a.sectionId)).size })).sort((a, b) => b.p - a.p)
          .map(({ t, p, s }) => `<tr><td>${esc(t.name)}</td><td>${esc(t.specialization)}</td><td>${s}</td><td>${p}</td></tr>`).join("")}</tbody></table></div></div>
    </div>
    ${canManage() ? `<div class="card"><div class="card-header"><h3 class="card-title">سجل العمليات</h3></div><div id="audit"></div></div>` : ""}`;

  el.querySelector("#lock-btn")?.addEventListener("click", async () => {
    if (!(await confirmBox(locked ? "فتح الفصل الدراسي للسماح بتعديل العلامات والحضور؟" : "إقفال الفصل الدراسي؟ ستصبح العلامات والحضور للقراءة فقط.", "تأكيد", !locked))) return;
    try {
      await patchDoc("settings/school", { locked: !locked }, locked ? "UNLOCK_TERM" : "LOCK_TERM", locked ? "فتح الفصل الدراسي للتعديل" : "إقفال واعتماد الفصل الدراسي", "settings");
      await loadSettings(); updateLockBadge(); toast("تم."); render(el);
    } catch (e) { toast(errorText(e), "error"); }
  });
  el.querySelector("#export").onclick = () => downloadSheet(`تقرير_المدرسة_${todayStr()}.xlsx`, [
    { name: "الشعب", rows: [["الشعبة", "القاعة", "عدد الطلاب"], ...sections.map((s) => [s.name, s.room, students.filter((x) => x.sectionId === s.id).length])] },
    { name: "أنصبة المعلمين", rows: [["المعلم", "التخصص", "عدد الشعب", "الحصص الأسبوعية"], ...teachers.map((t) => [t.name, t.specialization, new Set(assignments.filter((a) => a.teacherId === t.id).map((a) => a.sectionId)).size, periodsOf(t.id)])] }
  ]);
  if (canManage()) renderAudit(el.querySelector("#audit"));
}
