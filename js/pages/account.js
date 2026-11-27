import { auth, updatePassword, reauthenticateWithCredential, EmailAuthProvider, db, doc, writeBatch, collection, serverTimestamp } from "../firebase.js";
import { state, esc, ROLES, toast, nowText } from "../core.js";

export async function render(el) {
  const p = state.profile;
  el.innerHTML = `
    <div class="page-header"><div><h2 class="page-title">🔑 حسابي</h2></div></div>
    <div class="grid-2">
      <div class="card"><h3 class="card-title">بيانات الحساب</h3>
        <p>الاسم: <b>${esc(p.fullName)}</b></p><p>الدور: <b>${esc(p.roleLabel || ROLES[p.role])}</b></p><p>اسم المستخدم: <code dir="ltr">${esc(p.username)}</code></p></div>
      <div class="card"><h3 class="card-title">تغيير كلمة المرور</h3>
        <form id="pw-form">
          <div class="form-group"><label class="form-label">كلمة المرور الحالية</label><input class="form-control" type="password" name="current" dir="ltr" required autocomplete="current-password"></div>
          <div class="form-group"><label class="form-label">كلمة المرور الجديدة (8 أحرف على الأقل، ليست أرقاماً فقط)</label><input class="form-control" type="password" name="new1" dir="ltr" minlength="8" required autocomplete="new-password"></div>
          <div class="form-group"><label class="form-label">تأكيد كلمة المرور الجديدة</label><input class="form-control" type="password" name="new2" dir="ltr" minlength="8" required autocomplete="new-password"></div>
          <button class="btn btn-primary" type="submit">💾 حفظ كلمة المرور</button>
        </form></div>
    </div>`;
  el.querySelector("#pw-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const cur = String(f.get("current")), n1 = String(f.get("new1")), n2 = String(f.get("new2"));
    if (n1 !== n2) return toast("كلمتا المرور غير متطابقتين.", "error");
    if (n1.length < 8 || /^\d+$/.test(n1) || ["12345678", "password", "admin123", "teacher123"].includes(n1.toLowerCase())) return toast("اختر كلمة مرور أقوى (8 أحرف على الأقل وليست أرقاماً فقط).", "error");
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, cur));
      await updatePassword(auth.currentUser, n1);
      const b = writeBatch(db);
      b.set(doc(collection(db, "audit")), { at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: p.fullName, role: p.role,
        action: "CHANGE_PASSWORD", entity: "users", summary: `${p.fullName} غيّر كلمة المرور الخاصة به`, changes: [], undone: false });
      await b.commit();
      e.target.reset(); toast("تم تغيير كلمة المرور بنجاح.");
    } catch (err) {
      const c = err.code || "";
      toast(c.includes("wrong-password") || c.includes("invalid-credential") ? "كلمة المرور الحالية غير صحيحة." : c.includes("weak-password") ? "كلمة المرور ضعيفة." : (err.message || "حدث خطأ"), "error");
    } finally { btn.disabled = false; }
  };
}
