// عرض سجل العمليات؛ المطوّر يرى زر التراجع
import { esc, isDev, ROLES, loadAudit, undoAudit, confirmBox, toast, errorText, todayStr } from "./core.js";
import { downloadSheet } from "./excel.js";

const ACTION_LABELS = {
  CREATE_STUDENT: "تسجيل طالب", UPDATE_STUDENT: "تعديل طالب", TRANSFER_STUDENT: "نقل طالب", DELETE_STUDENT: "حذف طالب",
  IMPORT_STUDENTS: "استيراد طلاب", CREATE_TEACHER: "إضافة معلم", UPDATE_TEACHER: "تعديل معلم", DELETE_TEACHER: "حذف معلم",
  CREATE_EMPLOYEE: "إضافة موظف", UPDATE_EMPLOYEE: "تعديل موظف", DELETE_EMPLOYEE: "حذف موظف", CREATE_ASSIGNMENT: "تكليف",
  DELETE_ASSIGNMENT: "إلغاء تكليف", TRANSFER_TEACHER: "نقل تكليفات", CREATE_SCHEDULE: "إضافة حصة", UPDATE_SCHEDULE: "تعديل حصة",
  DELETE_SCHEDULE: "حذف حصة", SAVE_ATTENDANCE: "رصد حضور", SAVE_GRADES: "رصد علامات", LOCK_TERM: "إقفال الفصل", UNLOCK_TERM: "فتح الفصل",
  UPDATE_TIMINGS: "مواعيد الحصص", CREATE_ACCOUNT: "إنشاء حساب", RESET_PASSWORD: "إعادة كلمة مرور", DISABLE_ACCOUNT: "إيقاف حساب",
  ENABLE_ACCOUNT: "تفعيل حساب", APPROVE_DELETE: "حذف نهائي", REJECT_DELETE: "إرجاع محذوف", UNDO: "تراجع", IMPORT_DATA: "استيراد بيانات",
  CREATE_SUBJECT: "إضافة مادة", CREATE_SECTION: "إضافة شعبة", UPDATE_SECTION: "تعديل شعبة", DEV_EDIT: "تعديل مباشر", DEV_DELETE: "حذف مباشر"
};
const NOT_UNDOABLE = new Set(["CREATE_ACCOUNT", "RESET_PASSWORD", "UNDO", "IMPORT_DATA", "CHANGE_PASSWORD"]);

export async function renderAudit(box, { max = 100 } = {}) {
  box.innerHTML = `<div class="skeleton skeleton-text"></div>`;
  let logs;
  try { logs = await loadAudit(max); } catch (e) { box.innerHTML = `<div class="alert-error">⚠️ ${esc(errorText(e))}</div>`; return; }
  const users = [...new Set(logs.map((l) => l.userName))];
  box.innerHTML = `
    <div class="filters">
      <select class="form-select" id="au-user"><option value="">كل المستخدمين</option>${users.map((u) => `<option>${esc(u)}</option>`).join("")}</select>
      <input class="form-control" id="au-q" placeholder="🔍 بحث في الوصف...">
      <button class="btn btn-outline btn-sm" id="au-export">⬇️ Excel</button>
    </div>
    <div class="table-responsive"><table class="table"><thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>الوصف</th>${isDev() ? "<th></th>" : ""}</tr></thead><tbody id="au-body"></tbody></table></div>
    <p class="muted">يُعرض آخر ${max} عملية.</p>`;
  const body = box.querySelector("#au-body");
  const draw = () => {
    const u = box.querySelector("#au-user").value, q = box.querySelector("#au-q").value.trim();
    const rows = logs.filter((l) => (!u || l.userName === u) && (!q || (l.summary || "").includes(q)));
    body.innerHTML = rows.map((l) => `<tr class="${l.undone ? "row-undone" : ""}"><td class="nowrap">${esc(l.atText)}</td>
      <td>${esc(l.userName)}<br><small class="muted">${ROLES[l.role] || ""}</small></td>
      <td><span class="badge badge-secondary">${esc(ACTION_LABELS[l.action] || l.action)}</span></td>
      <td>${esc(l.summary)}${l.undone ? `<br><small class="muted">↩️ تم التراجع عنها (${esc(l.undoneBy)} — ${esc(l.undoneAt)})</small>` : ""}</td>
      ${isDev() ? `<td>${!l.undone && !NOT_UNDOABLE.has(l.action) && (l.changes || []).length ? `<button class="btn btn-sm btn-outline" data-undo="${l.id}">↩️ تراجع</button>` : ""}</td>` : ""}</tr>`).join("")
      || `<tr><td colspan="5" class="muted">لا توجد عمليات.</td></tr>`;
    body.querySelectorAll("[data-undo]").forEach((b) => (b.onclick = async () => {
      const entry = logs.find((l) => l.id === b.dataset.undo);
      try {
        const plan = await undoAudit(entry);
        const warn = plan.changedLater ? "<br><br>⚠️ <b>تنبيه:</b> تم تعديل هذا السجل بعد هذه العملية، والتراجع سيعيده لما كان عليه قبلها (وتضيع التعديلات اللاحقة عليه)." : "";
        if (!(await confirmBox(`التراجع عن: <b>${esc(entry.summary)}</b>؟${warn}`, "↩️ تراجع", false))) return;
        await plan.run();
        toast("تم التراجع بنجاح.");
        renderAudit(box, { max });
      } catch (e) { toast(errorText(e), "error"); }
    }));
  };
  box.querySelector("#au-user").onchange = draw;
  box.querySelector("#au-q").oninput = draw;
  box.querySelector("#au-export").onclick = () => downloadSheet(`سجل_العمليات_${todayStr()}.xlsx`, [{ name: "السجل", rows: [["الوقت", "المستخدم", "العملية", "الوصف", "تم التراجع"],
    ...logs.map((l) => [l.atText, l.userName, ACTION_LABELS[l.action] || l.action, l.summary, l.undone ? "نعم" : ""])] }]);
  draw();
}
