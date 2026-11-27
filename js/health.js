// فحص سلامة البيانات: يكشف الأخطاء والتعارضات في كل المنظومة (للمطوّر)
import { db, getDocs, collection } from "./firebase.js";
import { EXAM_PARTS, DAYS, getSections, getSubjects, getTeachers, getEmployees, getAssignments, getTimetables, getStudents, invalidate, invalidateStudents, state } from "./core.js";

/**
 * يرجع قائمة مشاكل: { level: "error"|"warn", cat, text, fix }
 * fix: { kind: "slot", sectionId, key } | { kind: "doc", path } | { kind: "dupStudent", ids } | ...
 */
export async function scanData() {
  invalidate(); invalidateStudents();
  const [sections, subjects, teachers, employees, assignments, tts, students, gradesSnap] = await Promise.all([
    getSections(), getSubjects(), getTeachers(true), getEmployees(true), getAssignments(), getTimetables(),
    getStudents({ includeDeleted: true }), getDocs(collection(db, "grades"))
  ]);
  const sec = Object.fromEntries(sections.map((s) => [s.id, s]));
  const sub = Object.fromEntries(subjects.map((s) => [s.id, s]));
  const tch = Object.fromEntries(teachers.map((t) => [t.id, t]));
  const issues = [];
  const add = (level, cat, text, fix = null) => issues.push({ level, cat, text, fix });
  const maxPer = Number(state.settings?.periods || 7);

  // ---------------- الجدول المدرسي
  const byTeacher = {}, byRoom = {};
  for (const tt of tts) {
    const s = sec[tt.id];
    if (!s) { add("error", "الجدول", `جدول لشعبة غير موجودة (${tt.id})`, { kind: "doc", path: `timetables/${tt.id}` }); continue; }
    for (const [key, v] of Object.entries(tt.slots || {})) {
      const [day, per] = key.split("|");
      const where = `${s.name} — ${day} الحصة ${per}`;
      const fix = { kind: "slot", sectionId: tt.id, key };
      if (!DAYS.includes(day) || !(Number(per) >= 1 && Number(per) <= maxPer)) add("error", "الجدول", `حصة في وقت غير موجود: ${where}`, fix);
      const su = sub[v.subjectId], t = tch[v.teacherId];
      if (!su) add("error", "الجدول", `${where}: المادة غير موجودة`, fix);
      else if (su.grade !== s.grade) add("error", "الجدول", `${where}: مادة «${su.name}» من منهاج الصف ${su.grade} وليست من منهاج ${s.name}`, fix);
      if (!t) add("error", "الجدول", `${where}: المعلم غير موجود`, fix);
      else if (t.deleted) add("error", "الجدول", `${where}: المعلم ${t.name} محذوف`, fix);
      else if (su && !assignments.some((a) => a.teacherId === t.id && a.subjectId === su.id && a.sectionId === tt.id))
        add("warn", "الجدول", `${where}: ${t.name} غير مكلَّف رسمياً بمادة «${su.name}» في هذه الشعبة`, fix);
      if (v.teacherId) (byTeacher[`${v.teacherId}|${key}`] = byTeacher[`${v.teacherId}|${key}`] || []).push({ tt: tt.id, key });
      if (v.room) (byRoom[`${v.room}|${key}`] = byRoom[`${v.room}|${key}`] || []).push({ tt: tt.id, key });
    }
  }
  for (const [k, list] of Object.entries(byTeacher)) if (list.length > 1) {
    const [tid, day, per] = k.split("|");
    add("error", "تعارض", `المعلم ${tch[tid]?.name || tid} لديه ${list.length} حصص في نفس الوقت (${day} الحصة ${per}): ${list.map((x) => sec[x.tt]?.name).join("، ")}`,
      { kind: "slot", sectionId: list[1].tt, key: list[1].key });
  }
  for (const [k, list] of Object.entries(byRoom)) if (list.length > 1) {
    const [room, day, per] = k.split("|");
    add("error", "تعارض", `القاعة ${room} محجوزة لأكثر من شعبة في نفس الوقت (${day} الحصة ${per}): ${list.map((x) => sec[x.tt]?.name).join("، ")}`,
      { kind: "slot", sectionId: list[1].tt, key: list[1].key });
  }

  // ---------------- التكليفات
  for (const a of assignments) {
    const fix = { kind: "doc", path: `assignments/${a.id}` };
    const label = `${tch[a.teacherId]?.name || "؟"} — ${sub[a.subjectId]?.name || "؟"} — ${sec[a.sectionId]?.name || "؟"}`;
    if (!tch[a.teacherId] || !sub[a.subjectId] || !sec[a.sectionId]) add("error", "التكليفات", `تكليف ناقص (معلم أو مادة أو شعبة غير موجودة): ${label}`, fix);
    else if (tch[a.teacherId].deleted) add("warn", "التكليفات", `تكليف لمعلم محذوف: ${label}`, fix);
    else if (sub[a.subjectId].grade !== sec[a.sectionId].grade) add("error", "التكليفات", `المادة ليست من منهاج الشعبة: ${label}`, fix);
  }

  // ---------------- الطلاب
  const active = students.filter((s) => !s.deleted);
  const byNid = {};
  for (const s of active) {
    const fix = { kind: "doc", path: `students/${s.id}` };
    if (!sec[s.sectionId]) add("error", "الطلاب", `الطالب ${s.name || s.id} في شعبة غير موجودة`, fix);
    if (!String(s.name || "").trim()) add("error", "الطلاب", `طالب بدون اسم (${s.id})`, fix);
    if (s.nationalId) (byNid[s.nationalId] = byNid[s.nationalId] || []).push(s);
    else add("error", "بيانات ناقصة", `الطالب ${s.name} (${sec[s.sectionId]?.name || ""}) بدون رقم وطني`, fix);
    if (!String(s.guardianPhone || "").trim()) add("warn", "بيانات ناقصة", `الطالب ${s.name} (${sec[s.sectionId]?.name || ""}) بدون هاتف ولي أمر`, fix);
    if (s.nationalId && !/^\d{10}$/.test(s.nationalId)) add("warn", "الطلاب", `الرقم الوطني للطالب ${s.name} ليس 10 أرقام (${s.nationalId})`, fix);
    if (s.guardianPhone && !/^07\d{8}$/.test(s.guardianPhone)) add("warn", "الطلاب", `رقم هاتف ولي أمر ${s.name} غير صحيح (${s.guardianPhone})`, fix);
    if (sec[s.sectionId] && s.grade && s.grade !== sec[s.sectionId].grade) add("warn", "الطلاب", `صف الطالب ${s.name} لا يطابق صف شعبته`, fix);
  }
  for (const [nid, list] of Object.entries(byNid)) if (list.length > 1)
    add("error", "الطلاب", `الرقم الوطني ${nid} مكرر لـ ${list.length} طلاب: ${list.map((s) => `${s.name} (${sec[s.sectionId]?.name})`).join("، ")}`, { kind: "doc", path: `students/${list[1].id}` });

  // ---------------- الكادر
  const byMin = {};
  for (const p of [...teachers.filter((t) => !t.deleted).map((t) => ({ ...t, col: "teachers" })), ...employees.filter((e) => !e.deleted).map((e) => ({ ...e, col: "employees" }))]) {
    const m = String(p.ministryId || "").trim();
    if (/^\d+$/.test(m)) (byMin[m] = byMin[m] || []).push(p);
  }
  for (const p of [...teachers.filter((t) => !t.deleted).map((t) => ({ ...t, col: "teachers", kind: "المعلم" })), ...employees.filter((e) => !e.deleted).map((e) => ({ ...e, col: "employees", kind: "الموظف" }))]) {
    const fix = { kind: "doc", path: `${p.col}/${p.id}` }, who = `${p.kind} ${p.name}${p.title ? ` (${p.title})` : ""}`;
    const m = String(p.ministryId || "").trim(), n = String(p.nationalId || "").trim();
    if (!/^\d+$/.test(m)) add("error", "بيانات ناقصة", `${who}: لا يوجد رقم وزاري${m ? ` (مكتوب «${m}»)` : ""}`, fix);
    if (!/^\d+$/.test(n)) add("error", "بيانات ناقصة", `${who}: لا يوجد رقم وطني`, fix);
    if (!String(p.phone || "").trim()) add("warn", "بيانات ناقصة", `${who}: لا يوجد رقم هاتف`, fix);
    if (!p.username) add("error", "بيانات ناقصة", `${who}: ليس له حساب دخول — من صفحة «الكادر» اضغط 🔑`, fix);
  }
  for (const [m, list] of Object.entries(byMin)) if (list.length > 1)
    add("warn", "الكادر", `الرقم الوزاري ${m} مكرر: ${list.map((p) => `${p.name} (${p.col === "teachers" ? "معلم" : "موظف"})`).join("، ")} — قد يكون نفس الشخص مسجلاً مرتين`, { kind: "doc", path: `${list[1].col}/${list[1].id}` });
  for (const t of teachers.filter((t) => !t.deleted)) {
    if (!assignments.some((a) => a.teacherId === t.id)) add("warn", "الكادر", `المعلم ${t.name} ليس لديه أي تكليف`, { kind: "doc", path: `teachers/${t.id}` });
  }

  // ---------------- العلامات
  const studentById = Object.fromEntries(students.map((s) => [s.id, s]));
  for (const d of gradesSnap.docs) {
    const g = d.data();
    for (const [sid, sc] of Object.entries(g.scores || {})) for (const p of EXAM_PARTS) {
      const v = sc?.[p.key];
      if (v != null && (typeof v !== "number" || v < 0 || v > p.max))
        add("error", "العلامات", `علامة خارج المدى: ${studentById[sid]?.name || sid} — ${sub[g.subjectId]?.name} — ${p.label} = ${v} (الحد ${p.max})`, { kind: "doc", path: `grades/${d.id}` });
    }
  }
  return issues;
}
