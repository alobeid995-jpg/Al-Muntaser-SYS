import { esc, canManage, GRADES, LETTERS, getSections, getSubjects, getStudents, commitChange, patchDoc, openModal, toast, invalidate, newId } from "../core.js";

export async function render(el) {
  const [sections, subjects, students] = await Promise.all([getSections(), getSubjects(), getStudents()]);
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">الهيكل الأكاديمي والخطة الدراسية</h2>
      <p class="page-subtitle">الصفوف والشعب والمواد المعتمدة لكل صف</p></div>
      ${canManage() ? `<div class="actions-row"><button class="btn btn-secondary" id="add-sub">➕ إضافة مادة</button><button class="btn btn-outline" id="add-sec">➕ إضافة شعبة</button></div>` : ""}
    </div>
    ${Object.entries(GRADES).map(([g, gname]) => {
      const secs = sections.filter((s) => s.grade == g), subs = subjects.filter((s) => s.grade == g);
      return `<div class="card"><div class="card-header"><h3 class="card-title">الصف ${gname}</h3>
        <span class="badge badge-primary">${students.filter((st) => secs.some((s) => s.id === st.sectionId)).length} طالب</span></div>
        <div class="grid-2">
          <div><h4 class="sub-title">الشعب (${secs.length})</h4><table class="table"><thead><tr><th>الشعبة</th><th>القاعة</th><th>الطلاب</th>${canManage() ? "<th></th>" : ""}</tr></thead><tbody>
            ${secs.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.room)}</td><td>${students.filter((st) => st.sectionId === s.id).length}</td>
              ${canManage() ? `<td><button class="btn btn-sm btn-outline" data-room="${s.id}">✏️</button></td>` : ""}</tr>`).join("")}</tbody></table></div>
          <div><h4 class="sub-title">المواد المعتمدة (${subs.length})</h4><table class="table"><thead><tr><th>المادة</th><th>الحصص</th><th>النجاح</th></tr></thead><tbody>
            ${subs.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.hours ?? "-"}</td><td>${s.min ?? 50}</td></tr>`).join("")}</tbody></table></div>
        </div></div>`;
    }).join("")}`;

  el.querySelectorAll("[data-room]").forEach((b) => b.onclick = () => {
    const s = sections.find((x) => x.id === b.dataset.room);
    openModal({ title: `تعديل ${s.name}`, body: `<div class="form-group"><label class="form-label">القاعة</label><input class="form-control" name="room" value="${esc(s.room)}"></div>`,
      onSubmit: async (f) => { await patchDoc(`sections/${s.id}`, { room: String(f.get("room")).trim() }, "UPDATE_SECTION", `تعديل قاعة ${s.name}`, "sections"); invalidate("sections"); toast("تم الحفظ."); render(el); } });
  });
  el.querySelector("#add-sub")?.addEventListener("click", () => openModal({
    title: "إضافة مادة إلى الخطة الدراسية",
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">الصف</label><select class="form-select" name="grade">${Object.entries(GRADES).map(([g, n]) => `<option value="${g}">${n}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">اسم المادة</label><input class="form-control" name="name" required></div>
      <div class="form-group"><label class="form-label">عدد الحصص الأسبوعية</label><input class="form-control" type="number" name="hours" value="3" min="1" max="10"></div>
      <div class="form-group"><label class="form-label">علامة النجاح</label><input class="form-control" type="number" name="min" value="50" min="0" max="100"></div></div>`,
    onSubmit: async (f) => {
      const grade = Number(f.get("grade")), name = String(f.get("name")).trim();
      if (subjects.some((s) => s.grade === grade && s.name === name)) throw new Error("المادة موجودة مسبقاً لهذا الصف.");
      await commitChange({ action: "CREATE_SUBJECT", entity: "subjects", summary: `إضافة مادة ${name} للصف ${GRADES[grade]}`,
        writes: [{ path: `subjects/${newId("sub")}`, before: null, data: { grade, name, code: "", hours: Number(f.get("hours")), min: Number(f.get("min")), max: 100 } }] });
      invalidate("subjects"); toast("تمت إضافة المادة."); render(el);
    }
  }));
  el.querySelector("#add-sec")?.addEventListener("click", () => openModal({
    title: "إضافة شعبة",
    body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">الصف</label><select class="form-select" name="grade">${Object.entries(GRADES).map(([g, n]) => `<option value="${g}">${n}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">الشعبة</label><select class="form-select" name="letter">${Object.entries(LETTERS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
      <div class="form-group"><label class="form-label">القاعة</label><input class="form-control" name="room"></div></div>`,
    onSubmit: async (f) => {
      const grade = Number(f.get("grade")), letter = f.get("letter"), code = `${grade}/${letter}`;
      if (sections.some((s) => s.code === code)) throw new Error("هذه الشعبة موجودة.");
      const id = `sec_${grade}${letter}`;
      await commitChange({ action: "CREATE_SECTION", entity: "sections", summary: `إضافة شعبة ${GRADES[grade]} ${LETTERS[letter]}`,
        writes: [{ path: `sections/${id}`, before: null, data: { grade, code, name: `${GRADES[grade]} ${LETTERS[letter]}`, room: String(f.get("room")).trim() } }] });
      invalidate("sections"); toast("تمت إضافة الشعبة."); render(el);
    }
  }));
}
