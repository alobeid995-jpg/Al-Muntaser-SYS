import {
  state, esc, isStaff, canManage, isTeacher, DAYS, periodTimes, getSections, getSubjects, getTeachers, getTimetables,
  commitChange, patchDoc, openModal, toast, invalidate, loadSettings, todayStr, sectionOptions, clone
} from "../core.js";
import { downloadSheet } from "../excel.js";

let view = { mode: "section", id: "" };
let mobileDay = DAYS[Math.min(Math.max(new Date().getDay(), 0), 4)] || DAYS[0];

export async function render(el, args = []) {
  if (args[0]) { view = { mode: "section", id: args[0] }; history.replaceState(null, "", "#/timetable"); }
  invalidate("timetables");
  const [sections, subjects, teachers, tts] = await Promise.all([getSections(), getSubjects(), getTeachers(), getTimetables()]);
  if (!view.id) view = isTeacher() && state.profile.teacherId ? { mode: "teacher", id: state.profile.teacherId } : { mode: "section", id: sections[0]?.id || "" };
  const times = periodTimes();

  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">الجدول المدرسي الأسبوعي</h2>
      <p class="page-subtitle">الفترة المسائية — بداية الدوام ${esc(state.settings.dayStart)}، مدة الحصة ${state.settings.periodMinutes} دقيقة</p></div>
      <div class="actions-row">${canManage() ? `<button class="btn btn-outline" id="settings-btn">⏰ مواعيد الحصص</button>` : ""}
        <button class="btn btn-outline" id="export-btn">⬇️ تنزيل Excel</button><button class="btn btn-outline" onclick="window.print()">🖨️ طباعة</button></div></div>
    <div class="card filters">
      <select class="form-select" id="mode"><option value="section">عرض حسب الشعبة</option><option value="teacher">عرض حسب المعلم</option></select>
      <select class="form-select" id="target"></select>
    </div>
    <div class="card"><div class="table-responsive"><table class="timetable-grid" id="grid"></table></div>
      ${isStaff() && view.mode === "section" ? `<p class="muted">اضغط على أي خانة لإضافة حصة أو تعديلها.</p>` : ""}</div>`;

  const modeSel = el.querySelector("#mode"), target = el.querySelector("#target");
  modeSel.value = view.mode;
  const fillTarget = () => {
    target.innerHTML = view.mode === "section" ? sectionOptions(sections, view.id)
      : `<option value="">اختر المعلم...</option>` + teachers.map((t) => `<option value="${t.id}" ${t.id === view.id ? "selected" : ""}>${esc(t.name)}</option>`).join("");
  };
  fillTarget();
  modeSel.onchange = () => { view = { mode: modeSel.value, id: modeSel.value === "section" ? sections[0]?.id : teachers[0]?.id }; render(el); };
  target.onchange = () => { view.id = target.value; render(el); };

  // بناء الشبكة
  const cells = {}; // "day|period" -> [{...slot, sectionId}]
  tts.forEach((tt) => Object.entries(tt.slots || {}).forEach(([k, v]) => {
    if ((view.mode === "section" && tt.id === view.id) || (view.mode === "teacher" && v.teacherId === view.id)) (cells[k] = cells[k] || []).push({ ...v, sectionId: tt.id });
  }));
  const subName = (id) => subjects.find((s) => s.id === id)?.name || "؟";
  const tName = (id) => teachers.find((t) => t.id === id)?.name || "معلم غير موجود";
  const secName = (id) => sections.find((s) => s.id === id)?.name || "";
  el.querySelector("#grid").innerHTML = `<thead><tr><th>اليوم</th>${times.map((p) => `<th>الحصة ${p.num}<br><small>${p.start} - ${p.end}</small></th>`).join("")}</tr></thead>
    <tbody>${DAYS.map((d) => `<tr><th>${d}</th>${times.map((p) => {
      const list = cells[`${d}|${p.num}`] || [];
      return `<td class="timetable-cell ${list.length ? "has-lesson" : ""} ${isStaff() && view.mode === "section" ? "clickable" : ""}" data-key="${d}|${p.num}">
        ${list.map((c) => `<div class="timetable-subject">${esc(subName(c.subjectId))}</div><div class="timetable-teacher">${esc(view.mode === "section" ? tName(c.teacherId) : secName(c.sectionId))}</div><div class="timetable-room">${esc(c.room)}</div>`).join("<hr>")}</td>`;
    }).join("")}</tr>`).join("")}</tbody>`;

  // على الهاتف: عرض يوم واحد كقائمة بدل الجدول العريض
  if (window.matchMedia("(max-width: 760px)").matches) {
    const card = el.querySelector("#grid").closest(".card");
    const drawDay = () => {
      card.innerHTML = `<div class="day-chips">${DAYS.map((d) => `<button type="button" class="day-chip ${d === mobileDay ? "active" : ""}" data-day="${d}">${d}</button>`).join("")}</div>
        <div class="day-list">${times.map((p) => {
          const k = `${mobileDay}|${p.num}`, list = cells[k] || [];
          return `<div class="period-row ${list.length ? "has" : ""} ${isStaff() && view.mode === "section" ? "clickable" : ""}" data-key="${k}">
            <div class="period-time"><b>${p.num}</b><small>${p.start}</small></div>
            <div class="period-body">${list.length ? list.map((c) => `<div class="timetable-subject">${esc(subName(c.subjectId))}</div><div class="timetable-teacher">${esc(view.mode === "section" ? tName(c.teacherId) : secName(c.sectionId))} · ${esc(c.room)}</div>`).join("<hr>") : `<span class="muted">—</span>`}</div></div>`
            + (p.breakAfter ? `<div class="break-row">☕ استراحة</div>` : "");
        }).join("")}</div>`;
      card.querySelectorAll("[data-day]").forEach((b) => (b.onclick = () => { mobileDay = b.dataset.day; drawDay(); }));
      if (isStaff() && view.mode === "section") card.querySelectorAll(".period-row[data-key]").forEach((r) => (r.onclick = () => slotDialog(el, r.dataset.key, sections, subjects, teachers, tts)));
    };
    drawDay();
  }
  if (isStaff() && view.mode === "section") el.querySelectorAll("td[data-key]").forEach((td) => (td.onclick = () => slotDialog(el, td.dataset.key, sections, subjects, teachers, tts)));
  el.querySelector("#settings-btn")?.addEventListener("click", () => settingsDialog(el));
  el.querySelector("#export-btn").onclick = () => downloadSheet(`الجدول_${todayStr()}.xlsx`, [{ name: "الجدول", rows: [
    ["اليوم", ...times.map((p) => `الحصة ${p.num} (${p.start})`)],
    ...DAYS.map((d) => [d, ...times.map((p) => (cells[`${d}|${p.num}`] || []).map((c) => `${subName(c.subjectId)} - ${view.mode === "section" ? tName(c.teacherId) : secName(c.sectionId)}`).join(" / "))])
  ] }]);
}

function slotDialog(el, key, sections, subjects, teachers, tts) {
  const sec = sections.find((s) => s.id === view.id);
  const tt = tts.find((x) => x.id === sec.id) || { id: sec.id, slots: {} };
  const cur = tt.slots?.[key];
  const [day, per] = key.split("|");
  const m = openModal({
    title: `${sec.name} — ${day} الحصة ${per}`,
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">المادة (من منهاج ${esc(sec.name)})</label><select class="form-select" name="subjectId" required><option value="">اختر...</option>
        ${subjects.filter((s) => s.grade === sec.grade).map((s) => `<option value="${s.id}" ${cur?.subjectId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">المعلم</label><select class="form-select" name="teacherId" required><option value="">اختر...</option>
        ${teachers.map((t) => `<option value="${t.id}" ${cur?.teacherId === t.id ? "selected" : ""}>${esc(t.name)} — ${esc(t.specialization)}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">القاعة</label><input class="form-control" name="room" value="${esc(cur?.room || sec.room)}"></div></div>
      ${cur ? `<button type="button" class="btn btn-danger" id="del-slot">🗑️ حذف هذه الحصة</button>` : ""}`,
    onSubmit: async (f) => {
      const slot = { subjectId: f.get("subjectId"), teacherId: f.get("teacherId"), room: String(f.get("room") || "").trim() };
      const sub = subjects.find((s) => s.id === slot.subjectId);
      if (!sub || sub.grade !== sec.grade) throw new Error("المادة ليست من منهاج هذا الصف.");
      invalidate("timetables");
      const fresh = await getTimetables();
      for (const other of fresh) {
        if (other.id === sec.id) continue;
        const s = other.slots?.[key];
        if (s?.teacherId === slot.teacherId) throw new Error(`تعارض: المعلم لديه حصة في نفس الوقت في ${sections.find((x) => x.id === other.id)?.name}.`);
        if (slot.room && s?.room === slot.room) throw new Error(`تعارض: القاعة ${slot.room} مشغولة في نفس الوقت (${sections.find((x) => x.id === other.id)?.name}).`);
      }
      const mineNow = fresh.find((x) => x.id === sec.id);
      const before = mineNow ? (({ id, ...r }) => r)(mineNow) : null;
      const data = { slots: { ...clone(before?.slots || {}), [key]: slot } };
      await commitChange({ action: cur ? "UPDATE_SCHEDULE" : "CREATE_SCHEDULE", entity: "timetables",
        summary: `${cur ? "تعديل" : "إضافة"} حصة ${sub.name} — ${sec.name} — ${day} الحصة ${per}`, writes: [{ path: `timetables/${sec.id}`, before, data }] });
      invalidate("timetables"); toast("تم الحفظ."); render(el);
    }
  });
  m.querySelector("#del-slot")?.addEventListener("click", async () => {
    invalidate("timetables");
    const mineNow = (await getTimetables()).find((x) => x.id === sec.id);
    const { id, ...before } = mineNow;
    const slots = clone(before.slots); delete slots[key];
    await commitChange({ action: "DELETE_SCHEDULE", entity: "timetables", summary: `حذف حصة — ${sec.name} — ${day} الحصة ${per}`, writes: [{ path: `timetables/${sec.id}`, before, data: { ...before, slots } }] });
    m.close(); invalidate("timetables"); toast("تم حذف الحصة."); render(el);
  });
}

function settingsDialog(el) {
  const s = state.settings;
  openModal({
    title: "مواعيد الدوام والحصص",
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">بداية الدوام</label><input class="form-control" type="time" name="dayStart" value="${esc(s.dayStart)}" required></div>
      <div class="form-group"><label class="form-label">مدة الحصة (دقيقة)</label><input class="form-control" type="number" name="periodMinutes" min="20" max="90" value="${s.periodMinutes}" required></div>
      <div class="form-group"><label class="form-label">مدة الاستراحة (دقيقة)</label><input class="form-control" type="number" name="breakMinutes" min="0" max="60" value="${s.breakMinutes}" required></div>
      <div class="form-group"><label class="form-label">الاستراحة بعد الحصة رقم</label><input class="form-control" type="number" name="breakAfter" min="1" max="7" value="${s.breakAfter}" required></div>
      <div class="form-group"><label class="form-label">وقت التنقل بين الحصص (دقيقة)</label><input class="form-control" type="number" name="transition" min="0" max="30" value="${s.transition}" required></div>
      <div class="form-group"><label class="form-label">عدد الحصص</label><input class="form-control" type="number" name="periods" min="1" max="9" value="${s.periods}" required></div></div>`,
    onSubmit: async (f) => {
      const fields = {}; ["periodMinutes", "breakMinutes", "breakAfter", "transition", "periods"].forEach((k) => (fields[k] = Number(f.get(k))));
      fields.dayStart = f.get("dayStart");
      await patchDoc("settings/school", fields, "UPDATE_TIMINGS", `تعديل مواعيد الحصص (البداية ${fields.dayStart}، الحصة ${fields.periodMinutes} دقيقة)`, "settings");
      await loadSettings(); toast("تم حفظ المواعيد."); render(el);
    }
  });
}
