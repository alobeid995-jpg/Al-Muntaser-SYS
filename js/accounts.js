// إنشاء حسابات الدخول للمعلمين والموظفين وإعادة تعيين كلمات المرور (بدون خادم)
import { db, secondaryAuth, LOGIN_DOMAIN, createUserWithEmailAndPassword, signOut, doc, getDoc, writeBatch, serverTimestamp, collection } from "./firebase.js";
import { state, generatePassword, nowText, getAssignments, invalidate } from "./core.js";

export const validUsername = (u) => /^[a-z0-9._-]{3,40}$/.test(u);

async function newAuthUser(username) {
  const password = generatePassword();
  const email = `${username}.${Date.now().toString(36)}@${LOGIN_DOMAIN}`;
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  await signOut(secondaryAuth);
  return { uid: cred.user.uid, email, password };
}

function auditDoc(action, summary, changes) {
  return {
    at: serverTimestamp(), atText: nowText(), uid: state.user.uid, userName: state.profile.fullName,
    role: state.profile.role, action, entity: "users", summary, changes, undone: false
  };
}

/** person: { kind: "teacher"|"employee"|"principal", id?, name }  → { username, password } */
export async function createAccount(person, username, roleOverride = null) {
  username = username.trim().toLowerCase();
  if (!validUsername(username)) throw new Error("اسم المستخدم يجب أن يكون أحرفاً إنجليزية صغيرة أو أرقاماً أو (. _ -) من 3 إلى 40 حرفاً.");
  if ((await getDoc(doc(db, "logins", username))).exists()) throw new Error(`اسم المستخدم (${username}) مستخدم مسبقاً.`);

  const role = roleOverride || (person.kind === "teacher" ? "teacher" : person.kind === "principal" ? "principal" : "admin_staff");
  const profile = { username, fullName: person.name, role, active: true, createdAt: nowText() };
  if (person.roleLabel) profile.roleLabel = person.roleLabel;
  if (person.kind === "teacher") {
    const mine = (await getAssignments()).filter((a) => a.teacherId === person.id);
    profile.teacherId = person.id;
    profile.sections = [...new Set(mine.map((a) => a.sectionId))];
    profile.pairs = [...new Set(mine.map((a) => `${a.sectionId}__${a.subjectId}`))];
  }
  if (person.kind === "employee") profile.employeeId = person.id;

  const { uid, email, password } = await newAuthUser(username);
  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid), profile);
  batch.set(doc(db, "logins", username), { email, uid });
  if (person.kind === "teacher" || person.kind === "employee") {
    const col = person.kind === "teacher" ? "teachers" : "employees";
    const ref = doc(db, col, person.id);
    const snap = await getDoc(ref);
    if (snap.exists()) batch.set(ref, { ...snap.data(), uid, username });
  }
  batch.set(doc(collection(db, "audit")), auditDoc("CREATE_ACCOUNT", `إنشاء حساب دخول (${username}) لـ ${person.name}`, []));
  await batch.commit();
  invalidate("teachers", "employees");
  return { username, password, name: person.name };
}

/** إعادة تعيين كلمة المرور: حساب جديد بنفس اسم المستخدم، والقديم يُعطَّل */
export async function resetPassword(username) {
  const login = await getDoc(doc(db, "logins", username));
  if (!login.exists()) throw new Error("لا يوجد حساب بهذا الاسم.");
  const oldUid = login.data().uid;
  const oldSnap = await getDoc(doc(db, "users", oldUid));
  if (!oldSnap.exists()) throw new Error("بيانات الحساب غير موجودة.");
  const old = oldSnap.data();
  if (old.role === "developer" && state.profile.role !== "developer") throw new Error("لا يمكنك تعديل حساب المطوّر.");

  const { uid, email, password } = await newAuthUser(username);
  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid), { ...old, active: true, resetAt: nowText() });
  batch.set(doc(db, "users", oldUid), { ...old, active: false, replacedBy: uid });
  batch.set(doc(db, "logins", username), { email, uid });
  for (const [col, key] of [["teachers", "teacherId"], ["employees", "employeeId"]]) {
    if (old[key]) {
      const ref = doc(db, col, old[key]);
      const s = await getDoc(ref);
      if (s.exists()) batch.set(ref, { ...s.data(), uid });
    }
  }
  batch.set(doc(collection(db, "audit")), auditDoc("RESET_PASSWORD", `إعادة تعيين كلمة مرور (${username}) — ${old.fullName}`, []));
  await batch.commit();
  invalidate("teachers", "employees");
  return { username, password, name: old.fullName };
}

/** إيقاف/تفعيل حساب دخول */
export async function setAccountActive(username, active) {
  const login = await getDoc(doc(db, "logins", username));
  if (!login.exists()) return;
  const ref = doc(db, "users", login.data().uid);
  const s = await getDoc(ref);
  if (!s.exists()) return;
  if (s.data().role === "developer" && state.profile.role !== "developer") throw new Error("لا يمكنك تعديل حساب المطوّر.");
  const batch = writeBatch(db);
  batch.set(ref, { ...s.data(), active });
  batch.set(doc(collection(db, "audit")), auditDoc(active ? "ENABLE_ACCOUNT" : "DISABLE_ACCOUNT",
    `${active ? "تفعيل" : "إيقاف"} حساب (${username}) — ${s.data().fullName}`,
    [{ path: `users/${login.data().uid}`, before: s.data(), after: { ...s.data(), active } }]));
  await batch.commit();
}
