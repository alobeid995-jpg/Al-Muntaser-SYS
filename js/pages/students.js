import {
  esc, isStaff, canManage, GRADES, LETTERS, getSections, getStudents, invalidateStudents, commitChange, patchDoc,
  openModal, confirmBox, toast, errorText, newId, nowText, todayStr, emptyHtml, sectionOptions, state
} from "../core.js";
import { downloadSheet, readSheet, parseGrade, parseLetter, parsePhone, parseNationalId } from "../excel.js";

const HEADERS = ["الرقم الوطني", "اسم الطالب", "الصف", "الشعبة", "رقم هاتف ولي الأمر"];
let sections = [], filters = { grade: "", section: "", q: "" };

export async function render(el) {
  sections = await getSections();
  el.innerHTML = `
    <div class="page-header">
      <div><h2 class="page-title">إدارة شؤون الطلاب</h2><p class="page-subtitle">البحث، الإضافة، التعديل، النقل بين الشعب، والاستيراد والتصدير من Excel</p></div>
      <div class="actions-row">
        ${isStaff() ? `<button class="btn btn-primary" id="add-btn">➕ تسجيل طالب</button>` : ""}
        ${canManage() ? `<button class="btn btn-secondary" id="import-btn">⬆️ استيراد من Excel</button>` : ""}
        <button class="btn btn-outline" id="export-btn">⬇️ تنزيل Excel</button>
        ${canManage() ? `<button class="btn btn-outline" id="template-btn">📄 نموذج Excel فارغ</button>` : ""}
      </div>
    </div>
    <div class="card filters">
      <select class="form-select" id="f-grade"><option value="">كل الصفوف</option>${Object.entries(GRADES).map(([g, n]) => `<option value="${g}">${n}</option>`).join("")}</select>
      <select class="form-select" id="f-section">${sectionOptions(sections, "", { placeholder: "كل الشعب" })}</select>
      <input class="form-control" id="f-q" placeholder="🔍 بحث بالاسم أو الرقم الوطني أو الهاتف...">
    </div>
    <div class="card"><div id="list"></div></div>`;

  const fg = el.querySelector("#f-grade"), fs = el.querySelector("#f-section"), fq = el.querySelector("#f-q");
  fg.value = filters.grade; fs.value = filters.section; fq.value = filters.q;
  fg.onchange = () => { filters.grade = fg.value; filters.section = ""; fs.innerHTML = sectionOptions(sections.filter((s) => !fg.value || s.grade == fg.value), "", { placeholder: "كل الشعب" }); draw(el); };
  fs.onchange = () => { filters.section = fs.value; draw(el); };
  fq.oninput = () => { filters.q = fq.value; draw(el); };
  el.querySelector("#add-btn")?.addEventListener("click", () => editStudent(el, null));
  el.querySelector("#import-btn")?.addEventListener("click", () => importDialog(el));
  el.querySelector("#export-btn").onclick = () => exportStudents();
  el.querySelector("#template-btn")?.addEventListener("click", () => downloadSheet("نموذج_الطلاب.xlsx", [{ name: "الطلاب", rows: [HEADERS, ["2011000001", "محمد أحمد علي", "الثامن", "أ", "0790000000"]] }]));
  draw(el);
}

const secById = (id) => sections.find((s) => s.id === id);

async function draw(el) {
  const list = el.querySelector("#list");
  list.innerHTML = `<div class="skeleton skeleton-text"></div><div class="skeleton skeleton-text"></div>`;
  try {
    let rows = await getStudents();
    if (filters.grade) rows = rows.filter((s) => secById(s.sectionId)?.grade == filters.grade);
    if (filters.section) rows = rows.filter((s) => s.sectionId === filters.section);
    const q = filters.q.trim();
    if (q) rows = rows.filter((s) => [s.name, s.nationalId, s.guardianPhone].some((v) => String(v || "").includes(q)));
    if (!rows.length) { list.innerHTML = emptyHtml("لا يوجد طلاب مطابقون", "غيّر عوامل البحث أو أضف طلاباً جدداً."); return; }
    list.innerHTML = `<p class="muted">عدد النتائج: ${rows.length}</p>
      <div class="table-responsive"><table class="table"><thead><tr><th>#</th><th>الرقم الوطني</th><th>اسم الطالب</th><th>الشعبة</th><th>هاتف ولي الأمر</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${rows.map((s, i) => `<tr><td>${i + 1}</td><td dir="ltr">${esc(s.nationalId)}</td><td><b>${esc(s.name)}</b></td><td>${esc(secById(s.sectionId)?.name)}</td>
        <td dir="ltr">${esc(s.guardianPhone)}</td><td><span class="badge ${s.status === "منتظم" ? "badge-success" : "badge-warning"}">${esc(s.status || "منتظم")}</span></td>
        <td class="nowrap">
          <a class="btn btn-sm btn-outline" href="#/grades/certificate/${s.id}" title="الشهادة">📜</a>
          ${isStaff() ? `<button class="btn btn-sm btn-secondary" data-edit="${s.id}">✏️ تعديل</button><button class="btn btn-sm btn-danger" data-del="${s.id}">🗑️</button>` : ""}
        </td></tr>`).join("")}
      </tbody></table></div>`;
    list.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => editStudent(el, rows.find((s) => s.id === b.dataset.edit))));
    list.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => deleteStudent(el, rows.find((s) => s.id === b.dataset.del))));
  } catch (e) { list.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

function editStudent(el, s) {
  const isNew = !s;
  s = s || { status: "منتظم", gender: "ذكر" };
  openModal({
    title: isNew ? "تسجيل طالب جديد" : `تعديل بيانات: ${s.name}`,
    body: `
      <div class="form-grid">
        <div class="form-group"><label class="form-label">اسم الطالب *</label><input class="form-control" name="name" required value="${esc(s.name)}"></div>
        <div class="form-group"><label class="form-label">الرقم الوطني</label><input class="form-control" name="nationalId" dir="ltr" value="${esc(s.nationalId)}"></div>
        <div class="form-group"><label class="form-label">الشعبة *</label><select class="form-select" name="sectionId" required>${sectionOptions(sections, s.sectionId)}</select></div>
        <div class="form-group"><label class="form-label">هاتف ولي الأمر</label><input class="form-control" name="guardianPhone" dir="ltr" value="${esc(s.guardianPhone)}"></div>
        <div class="form-group"><label class="form-label">اسم ولي الأمر</label><input class="form-control" name="guardianName" value="${esc(s.guardianName)}"></div>
        <div class="form-group"><label class="form-label">الحالة</label><select class="form-select" name="status">
          ${["منتظم", "منقطع", "منقول", "متسرب"].map((x) => `<option ${x === s.status ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      </div>
      ${!isNew ? `<div class="form-group"><label class="form-label">سبب النقل (عند تغيير الشعبة)</label><input class="form-control" name="reason" placeholder="اختياري"></div>` : ""}`,
    onSubmit: async (f) => {
      const data = {
        name: String(f.get("name")).trim(), nationalId: parseNationalId(f.get("nationalId")), sectionId: f.get("sectionId"),
        guardianPhone: parsePhone(f.get("guardianPhone")), guardianName: String(f.get("guardianName") || "").trim(), status: f.get("status")
      };
      if (!data.name || !data.sectionId) throw new Error("الاسم والشعبة مطلوبان.");
      if (data.nationalId) {
        const dup = (await getStudents({ includeDeleted: false })).find((x) => x.nationalId === data.nationalId && x.id !== s.id);
        if (dup) throw new Error(`الرقم الوطني مسجل مسبقاً للطالب (${dup.name}).`);
      }
      const sec = secById(data.sectionId);
      if (isNew) {
        const id = newId("s");
        await commitChange({ action: "CREATE_STUDENT", entity: "students", summary: `تسجيل الطالب ${data.name} في ${sec.name}`,
          writes: [{ path: `students/${id}`, before: null, data: { ...data, grade: sec.grade, deleted: false, createdAt: nowText() } }] });
      } else {
        const moved = data.sectionId !== s.sectionId;
        const reason = String(f.get("reason") || "").trim();
        await patchDoc(`students/${s.id}`, { ...data, grade: sec.grade }, moved ? "TRANSFER_STUDENT" : "UPDATE_STUDENT",
          moved ? `نقل الطالب ${data.name} من ${secById(s.sectionId)?.name} إلى ${sec.name}${reason ? ` (${reason})` : ""}` : `تعديل بيانات الطالب ${data.name}`, "students");
      }
      invalidateStudents(); toast("تم الحفظ بنجاح."); draw(el);
    }
  });
}

async function deleteStudent(el, s) {
  if (!(await confirmBox(`هل أنت متأكد من حذف الطالب <b>${esc(s.name)}</b>؟`, "حذف"))) return;
  try {
    await patchDoc(`students/${s.id}`, { deleted: true, deletedAt: nowText(), deletedBy: state.profile.fullName, deletedByRole: state.profile.role },
      "DELETE_STUDENT", `حذف الطالب ${s.name} (${secById(s.sectionId)?.name})`, "students");
    invalidateStudents(); toast("تم حذف الطالب."); draw(el);
  } catch (e) { toast(errorText(e), "error"); }
}

async function exportStudents() {
  let rows = await getStudents();
  if (filters.section) rows = rows.filter((s) => s.sectionId === filters.section);
  else if (filters.grade) rows = rows.filter((s) => secById(s.sectionId)?.grade == filters.grade);
  rows.sort((a, b) => (secById(a.sectionId)?.code || "").localeCompare(secById(b.sectionId)?.code || "") || a.name.localeCompare(b.name, "ar"));
  await downloadSheet(`الطلاب_${todayStr()}.xlsx`, [{ name: "الطلاب", rows: [HEADERS, ...rows.map((s) => {
    const sec = secById(s.sectionId);
    return [s.nationalId, s.name, GRADES[sec?.grade] || "", sec ? LETTERS[sec.code.split("/")[1]] : "", s.guardianPhone];
  })] }]);
}

// ---------------------------------------------------------------- الاستيراد من Excel
function importDialog(el) {
  const m = openModal({
    title: "استيراد الطلاب من Excel", wide: true, submitText: "حفظ في المنظومة",
    body: `
      <p class="muted">ترتيب الأعمدة: <b>${HEADERS.join(" ← ")}</b>. الصف يُكتب 8 أو الثامن، والشعبة أ أو A. سطر العناوين يُتجاهل تلقائياً.</p>
      <input type="file" class="form-control" id="xl-file" accept=".xlsx,.xls,.csv">
      <div class="form-group" style="margin-top:.8rem"><label class="form-label">إذا كان الطالب موجوداً (نفس الرقم الوطني):</label>
        <select class="form-select" name="mode"><option value="update">تحديث بياناته (الاسم، الشعبة، الهاتف)</option><option value="skip">تخطّيه وعدم تغييره</option></select></div>
      <div id="xl-preview"></div>`,
    onSubmit: async (f) => {
      const plan = m._plan;
      if (!plan) throw new Error("اختر ملف Excel أولاً.");
      const mode = f.get("mode");
      const writes = [];
      for (const r of plan.filter((r) => !r.errors.length)) {
        const data = { nationalId: r.nationalId, name: r.name, sectionId: r.section.id, grade: r.section.grade, guardianPhone: r.phone };
        if (r.existing) {
          if (mode === "skip") continue;
          writes.push({ path: `students/${r.existing.id}`, before: stripId(r.existing), data: { ...stripId(r.existing), ...data } });
        } else {
          writes.push({ path: `students/${newId("s")}`, before: null, data: { ...data, guardianName: "", status: "منتظم", deleted: false, createdAt: nowText() } });
        }
      }
      if (!writes.length) throw new Error("لا يوجد ما يُحفظ.");
      await commitChange({ action: "IMPORT_STUDENTS", entity: "students", summary: `استيراد ${writes.length} طالب من ملف Excel`, writes });
      invalidateStudents(); toast(`تم حفظ ${writes.length} طالب بنجاح.`); draw(el);
    }
  });
  m.querySelector("#xl-file").onchange = async (e) => {
    const box = m.querySelector("#xl-preview");
    box.innerHTML = "⏳ جاري قراءة الملف...";
    try {
      const rows = await readSheet(e.target.files[0]);
      if (rows.length && !/\d/.test(rows[0][0] || "") && /[اأ-ي]/.test(rows[0].join(""))) rows.shift(); // سطر العناوين
      const existing = await getStudents();
      const seen = new Map();
      const plan = rows.map((r, i) => {
        const nationalId = parseNationalId(r[0]), name = (r[1] || "").replace(/\s+/g, " ").trim();
        const grade = parseGrade(r[2]), letter = parseLetter(r[3]), phone = parsePhone(r[4]);
        const section = sections.find((s) => s.code === `${grade}/${letter}`);
        const errors = [], warns = [];
        if (!name) errors.push("الاسم فارغ");
        if (!grade || !GRADES[grade]) errors.push(`الصف غير معروف (${r[2] || "فارغ"})`);
        else if (!section) errors.push(`الشعبة غير موجودة (${r[3] || "فارغ"})`);
        if (nationalId && !/^\d{10}$/.test(nationalId)) warns.push("الرقم الوطني ليس 10 أرقام");
        if (!nationalId) warns.push("بدون رقم وطني");
        if (phone && !/^07\d{8}$/.test(phone)) warns.push("رقم الهاتف غير مكتمل");
        if (nationalId && seen.has(nationalId)) errors.push(`مكرر في الملف (السطر ${seen.get(nationalId)})`);
        if (nationalId) seen.set(nationalId, i + 1);
        const ex = nationalId ? existing.find((s) => s.nationalId === nationalId) : null;
        return { line: i + 1, nationalId, name, phone, section, existing: ex, errors, warns };
      });
      m._plan = plan;
      const ok = plan.filter((p) => !p.errors.length);
      box.innerHTML = `
        <div class="import-summary"><span class="badge badge-success">جديد: ${ok.filter((p) => !p.existing).length}</span>
          <span class="badge badge-info">موجود مسبقاً: ${ok.filter((p) => p.existing).length}</span>
          <span class="badge badge-danger">أخطاء (لن تُحفظ): ${plan.length - ok.length}</span></div>
        <div class="table-responsive" style="max-height:45vh"><table class="table"><thead><tr><th>السطر</th><th>الرقم الوطني</th><th>الاسم</th><th>الشعبة</th><th>الهاتف</th><th>الحالة</th></tr></thead><tbody>
        ${plan.map((p) => `<tr class="${p.errors.length ? "row-error" : p.warns.length ? "row-warn" : ""}"><td>${p.line}</td><td dir="ltr">${esc(p.nationalId)}</td><td>${esc(p.name)}</td><td>${esc(p.section?.name || "")}</td><td dir="ltr">${esc(p.phone)}</td>
          <td>${p.errors.length ? `❌ ${esc(p.errors.join("، "))}` : p.existing ? "🔁 موجود" : "✅ جديد"}${p.warns.length ? `<br><small>⚠️ ${esc(p.warns.join("، "))}</small>` : ""}</td></tr>`).join("")}
        </tbody></table></div>`;
    } catch (err) { console.error(err); box.innerHTML = `<div class="alert-error">⚠️ تعذرت قراءة الملف: ${esc(err.message)}</div>`; }
  };
}

const stripId = (o) => { const { id, ...rest } = o; return rest; };
