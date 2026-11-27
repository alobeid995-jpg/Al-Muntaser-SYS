import {
  state, esc, isStaff, isDev, termLocked, teacherHasPair, EXAM_PARTS, SCHOOL, getSections, getSubjects, getStudents,
  commitChange, toast, errorText, todayStr, nowText, emptyHtml, appreciation, sectionOptions, invalidateStudents
} from "../core.js";
import { db, doc, getDoc, getDocs, collection, query, where } from "../firebase.js";
import { downloadSheet, westernDigits } from "../excel.js";

let sel = { sectionId: "", subjectId: "" };
const TOTAL_MAX = EXAM_PARTS.reduce((a, p) => a + p.max, 0);

export async function render(el, args = []) {
  if (args[0] === "certificate") return certificate(el, args[1]);
  const [sections, subjects] = await Promise.all([getSections(), getSubjects()]);
  const pairs = isStaff() ? null : (state.profile.pairs || []);
  const secIds = pairs ? [...new Set(pairs.map((p) => p.split("__")[0]))] : sections.map((s) => s.id);
  if (!secIds.includes(sel.sectionId)) { sel.sectionId = secIds[0] || ""; sel.subjectId = ""; }

  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">رصد العلامات والشهادات</h2>
      <p class="page-subtitle">الامتحان الأول (20) + الثاني (20) + المشاركة (20) + النهائي (40) = 100</p></div>
      <div class="actions-row"><button class="btn btn-outline" id="export-btn">⬇️ كشف علامات الشعبة (Excel)</button></div></div>
    <div class="card filters">
      <select class="form-select" id="sec">${sectionOptions(sections, sel.sectionId, { onlyIds: secIds })}</select>
      <select class="form-select" id="sub"></select>
    </div>
    <div class="card" id="sheet"></div>`;
  const secSel = el.querySelector("#sec"), subSel = el.querySelector("#sub");
  const fillSubs = () => {
    const sec = sections.find((s) => s.id === sel.sectionId);
    const subs = sec ? subjects.filter((s) => s.grade === sec.grade && (!pairs || pairs.includes(`${sec.id}__${s.id}`))) : [];
    if (!subs.some((s) => s.id === sel.subjectId)) sel.subjectId = subs[0]?.id || "";
    subSel.innerHTML = subs.map((s) => `<option value="${s.id}" ${s.id === sel.subjectId ? "selected" : ""}>${esc(s.name)}</option>`).join("") || `<option value="">لا توجد مواد</option>`;
  };
  fillSubs();
  secSel.onchange = () => { sel.sectionId = secSel.value; fillSubs(); drawSheet(el, sections, subjects); };
  subSel.onchange = () => { sel.subjectId = subSel.value; drawSheet(el, sections, subjects); };
  el.querySelector("#export-btn").onclick = () => exportSection(sections, subjects);
  if (!secIds.length) { el.querySelector("#sheet").innerHTML = emptyHtml("لا توجد مواد مكلف بها", "تواصل مع الإدارة لإسناد التكليفات."); return; }
  drawSheet(el, sections, subjects);
}

async function drawSheet(el, sections, subjects) {
  const box = el.querySelector("#sheet");
  if (!sel.sectionId || !sel.subjectId) { box.innerHTML = emptyHtml("اختر الشعبة والمادة"); return; }
  box.innerHTML = `<div class="skeleton skeleton-text"></div>`;
  try {
    const sec = sections.find((s) => s.id === sel.sectionId), sub = subjects.find((s) => s.id === sel.subjectId);
    const path = `${sel.sectionId}__${sel.subjectId}`;
    const [students, snap] = await Promise.all([getStudents({ sectionId: sel.sectionId }), getDoc(doc(db, "grades", path))]);
    const existing = snap.exists() ? snap.data() : null;
    const scores = existing?.scores || {};
    const readOnly = (termLocked() && !isDev()) || !teacherHasPair(sel.sectionId, sel.subjectId);
    if (!students.length) { box.innerHTML = emptyHtml("لا يوجد طلاب في هذه الشعبة"); return; }
    box.innerHTML = `
      <div class="card-header"><h3 class="card-title">${esc(sub.name)} — ${esc(sec.name)}</h3>${readOnly ? `<span class="badge badge-danger">للقراءة فقط</span>` : ""}</div>
      <div class="table-responsive"><table class="table grades-table"><thead><tr><th>#</th><th>اسم الطالب</th>
        ${EXAM_PARTS.map((p) => `<th>${p.label}<br><small>(${p.max})</small></th>`).join("")}<th>المجموع</th><th>التقدير</th><th></th></tr></thead><tbody>
      ${students.map((s, i) => {
        const sc = scores[s.id] || {};
        return `<tr data-id="${s.id}"><td>${i + 1}</td><td><b>${esc(s.name)}</b></td>
          ${EXAM_PARTS.map((p) => `<td><input class="form-control score" data-part="${p.key}" data-max="${p.max}" inputmode="decimal" value="${sc[p.key] ?? ""}" ${readOnly ? "disabled" : ""}></td>`).join("")}
          <td class="total"></td><td class="appr"></td><td><a class="btn btn-sm btn-outline" href="#/grades/certificate/${s.id}" title="الشهادة">📜</a></td></tr>`;
      }).join("")}</tbody></table></div>
      ${readOnly ? "" : `<button class="btn btn-primary" id="save-grades">💾 حفظ العلامات</button>`}`;

    const recalc = (tr) => {
      let total = 0, any = false, bad = false;
      tr.querySelectorAll(".score").forEach((inp) => {
        const v = westernDigits(inp.value).trim();
        inp.classList.remove("invalid");
        if (v === "") return;
        const n = Number(v);
        if (!isFinite(n) || n < 0 || n > Number(inp.dataset.max)) { inp.classList.add("invalid"); bad = true; return; }
        total += n; any = true;
      });
      tr.querySelector(".total").textContent = any ? Math.round(total * 10) / 10 : "-";
      tr.querySelector(".appr").textContent = any && !bad ? appreciation(total) : "";
    };
    box.querySelectorAll("tr[data-id]").forEach((tr) => { recalc(tr); tr.querySelectorAll(".score").forEach((i) => (i.oninput = () => recalc(tr))); });

    box.querySelector("#save-grades")?.addEventListener("click", async (e) => {
      if (box.querySelector(".score.invalid")) return toast("يوجد علامات خارج المدى المسموح (مظللة بالأحمر).", "error");
      const btn = e.target; btn.disabled = true;
      try {
        const newScores = {};
        box.querySelectorAll("tr[data-id]").forEach((tr) => {
          const row = {};
          tr.querySelectorAll(".score").forEach((inp) => { const v = westernDigits(inp.value).trim(); if (v !== "") row[inp.dataset.part] = Number(v); });
          if (Object.keys(row).length) newScores[tr.dataset.id] = row;
        });
        // نحتفظ بعلامات طلاب غير ظاهرين (منقولين مثلاً) كما هي
        Object.entries(scores).forEach(([sid, v]) => { if (!(sid in newScores) && !box.querySelector(`tr[data-id="${sid}"]`)) newScores[sid] = v; });
        await commitChange({ action: "SAVE_GRADES", entity: "grades", summary: `رصد علامات ${sub.name} — ${sec.name}`,
          writes: [{ path: `grades/${path}`, before: existing, data: { sectionId: sel.sectionId, subjectId: sel.subjectId, scores: newScores, updatedBy: state.profile.fullName, updatedAt: nowText() } }] });
        toast("تم حفظ العلامات بنجاح."); drawSheet(el, sections, subjects);
      } catch (err) { toast(errorText(err), "error"); btn.disabled = false; }
    });
  } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; }
}

async function sectionGrades(sectionId) {
  const snap = await getDocs(query(collection(db, "grades"), where("sectionId", "==", sectionId)));
  const map = {}; snap.docs.forEach((d) => (map[d.data().subjectId] = d.data().scores || {}));
  return map;
}

async function exportSection(sections, subjects) {
  if (!sel.sectionId) return;
  const sec = sections.find((s) => s.id === sel.sectionId);
  const subs = subjects.filter((s) => s.grade === sec.grade);
  const [students, g] = await Promise.all([getStudents({ sectionId: sec.id }), sectionGrades(sec.id)]);
  const total = (sc) => sc ? EXAM_PARTS.reduce((a, p) => a + (Number(sc[p.key]) || 0), 0) : "";
  const sheets = [{ name: "المجاميع", rows: [["اسم الطالب", ...subs.map((s) => s.name), "المعدل"], ...students.map((st) => {
    const t = subs.map((s) => total(g[s.id]?.[st.id]));
    const nums = t.filter((x) => x !== "");
    return [st.name, ...t, nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : ""];
  })] }];
  subs.forEach((s) => sheets.push({ name: s.name, rows: [["اسم الطالب", ...EXAM_PARTS.map((p) => `${p.label} (${p.max})`), "المجموع"],
    ...students.map((st) => { const sc = g[s.id]?.[st.id] || {}; return [st.name, ...EXAM_PARTS.map((p) => sc[p.key] ?? ""), sc && Object.keys(sc).length ? total(sc) : ""]; })] }));
  await downloadSheet(`علامات_${sec.name}_${todayStr()}.xlsx`, sheets);
}

// ---------------------------------------------------------------- الشهادة المدرسية
async function certificate(el, studentId) {
  const [sections, subjects] = await Promise.all([getSections(), getSubjects()]);
  const snap = await getDoc(doc(db, "students", studentId));
  if (!snap.exists()) { el.innerHTML = emptyHtml("الطالب غير موجود"); return; }
  const st = { id: snap.id, ...snap.data() };
  const sec = sections.find((s) => s.id === st.sectionId);
  const subs = subjects.filter((s) => s.grade === sec?.grade);
  const g = await sectionGrades(st.sectionId);
  const att = (await getDocs(query(collection(db, "attendance"), where("sectionId", "==", st.sectionId)))).docs.map((d) => d.data().records?.[st.id]).filter(Boolean);
  const attRate = att.length ? Math.round((att.filter((x) => x === "present" || x === "late").length / att.length) * 1000) / 10 : null;
  let sum = 0, hours = 0, allPass = true, count = 0;
  const rows = subs.map((s) => {
    const sc = g[s.id]?.[st.id];
    const has = sc && Object.keys(sc).length;
    const total = has ? EXAM_PARTS.reduce((a, p) => a + (Number(sc[p.key]) || 0), 0) : null;
    if (has) { sum += total * (s.hours || 1); hours += s.hours || 1; count++; if (total < (s.min ?? 50)) allPass = false; }
    return `<tr><td>${esc(s.name)}</td>${EXAM_PARTS.map((p) => `<td>${sc?.[p.key] ?? "-"}</td>`).join("")}<td><b>${total ?? "-"}</b></td><td>${total == null ? "-" : appreciation(total)}</td></tr>`;
  }).join("");
  const avg = hours ? Math.round((sum / hours) * 100) / 100 : null;
  el.innerHTML = `
    <div class="actions-row no-print" style="margin-bottom:1rem"><a class="btn btn-outline" href="#/grades">→ رجوع</a><button class="btn btn-primary" onclick="window.print()">🖨️ طباعة الشهادة</button></div>
    <div class="certificate-paper">
      <div class="cert-head"><div>${SCHOOL.country}<br>${SCHOOL.ministry}<br>${SCHOOL.directorate}<br><b>${SCHOOL.name}</b></div>
        <img src="img/logo.jpg" alt=""><div>العام الدراسي: ${SCHOOL.year}<br>الفصل الدراسي الأول<br>تاريخ الإصدار: ${todayStr()}</div></div>
      <h2 class="cert-title">كشف العلامات المدرسي</h2>
      <div class="cert-info"><div>اسم الطالب: <b>${esc(st.name)}</b></div><div>الرقم الوطني: <b dir="ltr">${esc(st.nationalId)}</b></div>
        <div>الصف والشعبة: <b>${esc(sec?.name)}</b></div><div>نسبة الحضور: <b>${attRate == null ? "—" : attRate + "%"}</b></div></div>
      <table class="table cert-table"><thead><tr><th>المادة</th>${EXAM_PARTS.map((p) => `<th>${p.label} (${p.max})</th>`).join("")}<th>المجموع (${TOTAL_MAX})</th><th>التقدير</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="cert-result">المعدل العام: <b>${avg ?? "—"}</b> — التقدير: <b>${avg == null ? "—" : appreciation(avg).replace("راسب", "ضعيف")}</b> — النتيجة: <b>${!count ? "—" : allPass && avg >= 50 ? "ناجح" : "يحتاج متابعة"}</b></div>
      <div class="cert-sign"><div>مربي الصف<br>..................</div><div>مدير المدرسة<br>..................</div><div>الختم</div></div>
    </div>`;
}
