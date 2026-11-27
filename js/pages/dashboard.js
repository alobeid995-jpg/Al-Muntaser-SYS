import { db, collection, query, where, getDocs, getCountFromServer } from "../firebase.js";
import { state, esc, SCHOOL, ROLES, canManage, isTeacher, todayStr, getSections, getSubjects, getTimetables, DAYS, periodTimes, loadAudit } from "../core.js";

export async function render(el) {
  const p = state.profile;
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">مرحباً، ${esc(p.fullName)}</h2>
      <p class="page-subtitle">${esc(p.roleLabel || ROLES[p.role])} — ${SCHOOL.name} — العام الدراسي ${SCHOOL.year}</p></div></div>
    <div class="stats-grid" id="stats"><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div></div>
    <div class="grid-2">
      <div class="card"><div class="card-header"><h3 class="card-title">حضور اليوم (${todayStr()})</h3></div><div id="att-today">...</div></div>
      <div class="card"><div class="card-header"><h3 class="card-title">${isTeacher() ? "حصصي اليوم" : "آخر العمليات"}</h3></div><div id="side-box">...</div></div>
    </div>`;

  const count = async (col, ...conds) => (await getCountFromServer(conds.length ? query(collection(db, col), ...conds) : collection(db, col))).data().count;
  const [students, teachers, employees, sections] = await Promise.all([
    count("students", where("deleted", "==", false)),
    count("teachers", where("deleted", "==", false)),
    count("employees", where("deleted", "==", false)),
    getSections()
  ]);
  el.querySelector("#stats").innerHTML = [
    ["الطلاب المسجّلون", students, "🎓", ""], ["المعلمون", teachers, "👨‍🏫", "teal"],
    ["الموظفون الإداريون", employees, "📋", "green"], ["الشعب الدراسية", sections.length, "🏫", "amber"]
  ].map(([l, v, i, c]) => `<div class="stat-card ${c}"><div class="stat-info"><span>${l}</span><div class="stat-value">${v}</div></div><div class="stat-icon">${i}</div></div>`).join("");

  // حضور اليوم
  const attSnap = await getDocs(query(collection(db, "attendance"), where("date", "==", todayStr())));
  const counts = { present: 0, absent: 0, late: 0, excused: 0 };
  attSnap.docs.forEach((d) => Object.values(d.data().records || {}).forEach((s) => (counts[s] = (counts[s] || 0) + 1)));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  el.querySelector("#att-today").innerHTML = total
    ? `<div class="att-summary">
        <div><b>${Math.round(((counts.present + counts.late) / total) * 1000) / 10}%</b><span>نسبة الحضور</span></div>
        <div class="ok"><b>${counts.present}</b><span>حاضر</span></div><div class="bad"><b>${counts.absent}</b><span>غائب</span></div>
        <div class="warn"><b>${counts.late}</b><span>متأخر</span></div><div class="info"><b>${counts.excused}</b><span>بعذر</span></div></div>
       <p class="muted">رُصد الحضور في ${attSnap.size} من ${sections.length} شعبة اليوم.</p>`
    : `<p class="muted">لم يُرصد حضور اليوم بعد.</p>`;

  const box = el.querySelector("#side-box");
  if (isTeacher()) {
    const dayIdx = new Date().getDay(); // الأحد = 0
    const day = DAYS[dayIdx];
    if (!day) { box.innerHTML = `<p class="muted">اليوم عطلة.</p>`; return; }
    const [tts, subs, secs] = await Promise.all([getTimetables(), getSubjects(), getSections()]);
    const times = periodTimes();
    const rows = [];
    tts.forEach((tt) => Object.entries(tt.slots || {}).forEach(([k, v]) => {
      const [d, per] = k.split("|");
      if (d === day && v.teacherId === p.teacherId) rows.push({ per: Number(per), sec: secs.find((s) => s.id === tt.id), sub: subs.find((s) => s.id === v.subjectId), room: v.room });
    }));
    rows.sort((a, b) => a.per - b.per);
    box.innerHTML = rows.length ? `<table class="table"><tbody>${rows.map((r) => `<tr><td>الحصة ${r.per}<br><small class="muted">${times[r.per - 1]?.start || ""}</small></td><td><b>${esc(r.sub?.name)}</b><br><small>${esc(r.sec?.name)}</small></td><td>${esc(r.room)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="muted">لا توجد حصص مسجلة لك اليوم.</p>`;
  } else if (canManage()) {
    const logs = await loadAudit(7);
    box.innerHTML = logs.length ? `<ul class="log-list">${logs.map((l) => `<li><b>${esc(l.userName)}</b>: ${esc(l.summary)}<br><small class="muted">${esc(l.atText)}</small></li>`).join("")}</ul>` : `<p class="muted">لا توجد عمليات بعد.</p>`;
  } else {
    box.innerHTML = `<p class="muted">استخدم القائمة الجانبية للانتقال بين أقسام المنظومة.</p>`;
  }
}
