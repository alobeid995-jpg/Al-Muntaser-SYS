// نقطة البداية: تسجيل الدخول، الإعداد الأول، القائمة الجانبية والتنقل بين الصفحات
import {
  auth, db, LOGIN_DOMAIN, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, setPersistence, browserSessionPersistence, browserLocalPersistence,
  doc, getDoc, setDoc, writeBatch, serverTimestamp
} from "./firebase.js";
import { state, esc, ROLES, SCHOOL, isDev, canManage, isStaff, toast, errorText, loadSettings, nowText, invalidate, reportError } from "./core.js";

window.addEventListener("error", (e) => reportError(e.error || e.message, "خطأ في الصفحة"));
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.__installPrompt = e; });
const isMobile = () => window.matchMedia("(max-width: 760px)").matches;
// ترتيب الأزرار في الشريط السفلي على الهاتف
const BOTTOM_ORDER = ["dashboard", "attendance", "grades", "students", "timetable"];
window.addEventListener("unhandledrejection", (e) => reportError(e.reason, "عملية لم تكتمل"));

const root = document.getElementById("root");

const PAGES = [
  { id: "dashboard", icon: "📊", label: "لوحة القيادة", show: () => true },
  { id: "students", icon: "🎓", label: "الطلاب", show: () => true },
  { id: "academic", icon: "🏫", label: "الهيكل الأكاديمي", show: () => true },
  { id: "staff", icon: "👨‍🏫", label: "الكادر والتكليفات", show: () => isStaff() },
  { id: "timetable", icon: "🗓️", label: "الجدول المدرسي", show: () => true },
  { id: "attendance", icon: "✅", label: "الحضور والغياب", show: () => true },
  { id: "grades", icon: "📝", label: "العلامات والشهادات", show: () => true },
  { id: "reports", icon: "📈", label: "التقارير والسجل", show: () => isStaff() },
  { id: "developer", icon: "🛠️", label: "لوحة المطوّر", show: () => isDev() },
  { id: "account", icon: "🔑", label: "حسابي", show: () => true }
];

// ---------------------------------------------------------------- تسجيل الدخول
const usernameToEmail = (u) => `${u.trim().toLowerCase()}@${LOGIN_DOMAIN}`;
const validUsername = (u) => /^[a-z0-9._-]{3,40}$/.test(u);

function renderLogin(error = "") {
  document.title = `تسجيل الدخول | ${SCHOOL.name}`;
  root.innerHTML = `
  <div class="login-page">
    <div class="login-card">
      <div class="login-head">
        <img src="img/logo.jpg" alt="شعار المدرسة">
        <div class="login-ministry">${SCHOOL.country}<br>${SCHOOL.ministry}<br>${SCHOOL.directorate}</div>
        <h1>${SCHOOL.name}</h1>
        <p>نظام الإدارة المدرسية المتكامل</p>
      </div>
      <form id="login-form" class="login-body" autocomplete="on">
        ${error ? `<div class="alert-error"><span>⚠️</span><span>${esc(error)}</span></div>` : ""}
        <div class="form-group"><label class="form-label">اسم المستخدم</label>
          <input class="form-control" name="username" dir="ltr" autocomplete="username" required autofocus></div>
        <div class="form-group"><label class="form-label">كلمة المرور</label>
          <input class="form-control" type="password" name="password" dir="ltr" autocomplete="current-password" required></div>
        <label class="check-line"><input type="checkbox" name="remember"> تذكّرني على هذا الجهاز</label>
        <button class="btn btn-primary btn-block" type="submit">🔑 تسجيل الدخول</button>
        <p class="login-hint">نسيت كلمة المرور؟ تواصل مع إدارة المدرسة لإعادة تعيينها.</p>
      </form>
    </div>
  </div>`;
  document.getElementById("login-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const username = String(f.get("username")).trim().toLowerCase();
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "⏳ جاري الدخول...";
    try {
      await setPersistence(auth, f.get("remember") ? browserLocalPersistence : browserSessionPersistence);
      const login = await getDoc(doc(db, "logins", username));
      const email = login.exists() ? login.data().email : usernameToEmail(username);
      await signInWithEmailAndPassword(auth, email, String(f.get("password")));
    } catch (err) {
      const c = err.code || "";
      renderLogin(c.includes("too-many-requests") ? "محاولات كثيرة خاطئة. انتظر قليلاً ثم حاول مجدداً."
        : c.includes("network") ? "تعذر الاتصال بالإنترنت."
        : "اسم المستخدم أو كلمة المرور غير صحيحة.");
    }
  };
}

// ---------------------------------------------------------------- الإعداد الأول (إنشاء حساب المطوّر)
function renderSetup() {
  root.innerHTML = `
  <div class="login-page"><div class="login-card">
    <div class="login-head"><img src="img/logo.jpg" alt=""><h1>الإعداد الأول للمنظومة</h1>
      <p>أنشئ حساب المطوّر (مدير النظام). هذه الصفحة تظهر مرة واحدة فقط.</p></div>
    <form id="setup-form" class="login-body">
      <div class="form-group"><label class="form-label">الاسم الكامل</label><input class="form-control" name="fullName" required></div>
      <div class="form-group"><label class="form-label">اسم المستخدم (أحرف إنجليزية صغيرة وأرقام)</label>
        <input class="form-control" name="username" dir="ltr" required pattern="[a-z0-9._\\-]{3,40}"></div>
      <div class="form-group"><label class="form-label">كلمة المرور (8 أحرف على الأقل)</label>
        <input class="form-control" type="password" name="password" dir="ltr" minlength="8" required></div>
      <div class="form-group"><label class="form-label">تأكيد كلمة المرور</label>
        <input class="form-control" type="password" name="password2" dir="ltr" minlength="8" required></div>
      <button class="btn btn-primary btn-block" type="submit">إنشاء حساب المطوّر</button>
    </form>
  </div></div>`;
  document.getElementById("setup-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const username = String(f.get("username")).trim().toLowerCase();
    if (!validUsername(username)) return toast("اسم المستخدم غير صالح.", "error");
    if (f.get("password") !== f.get("password2")) return toast("كلمتا المرور غير متطابقتين.", "error");
    const btn = e.target.querySelector("button"); btn.disabled = true;
    settingUp = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, usernameToEmail(username), String(f.get("password")));
      const uid = cred.user.uid;
      const batch = writeBatch(db);
      batch.set(doc(db, "users", uid), { username, fullName: String(f.get("fullName")).trim(), role: "developer", active: true, createdAt: nowText() });
      batch.set(doc(db, "logins", username), { email: usernameToEmail(username), uid });
      batch.set(doc(db, "settings", "bootstrap"), { done: true, by: uid, at: serverTimestamp() });
      await batch.commit();
      location.reload();
    } catch (err) { console.error(err); settingUp = false; toast(errorText(err), "error"); btn.disabled = false; }
  };
}
let settingUp = false;

// ---------------------------------------------------------------- الهيكل العام
function renderShell() {
  const p = state.profile;
  root.innerHTML = `
  <div class="app-layout">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-header">
        <img src="img/logo.jpg" class="sidebar-logo" alt="">
        <div class="sidebar-title"><h1>${SCHOOL.name}</h1><span>العام الدراسي ${SCHOOL.year}</span></div>
      </div>
      <nav class="sidebar-nav">
        ${PAGES.filter((x) => x.show()).map((x) => `<a href="#/${x.id}" class="nav-item" data-page="${x.id}"><span class="nav-icon">${x.icon}</span><span class="nav-text">${x.label}</span></a>`).join("")}
      </nav>
      <div class="sidebar-footer">${SCHOOL.directorate}</div>
    </aside>
    <div class="main-wrapper">
      <header class="top-bar">
        <div class="top-bar-right">
          <img src="img/icon-192.png" class="appbar-logo" alt="">
          <h1 class="appbar-title" id="appbar-title"></h1>
          <span id="lock-badge"></span>
        </div>
        <div class="top-bar-left">
          <div class="user-profile-badge">
            <div class="user-avatar">${esc((p.fullName || "?").trim().charAt(0))}</div>
            <div class="user-info"><div class="user-name">${esc(p.fullName)}</div><div class="user-role">${esc(p.roleLabel || ROLES[p.role] || "")}</div></div>
          </div>
          <button class="btn btn-sm logout-btn" id="logout-btn">🚪 خروج</button>
        </div>
      </header>
      <main class="content-container" id="page"></main>
    </div>
    <nav class="bottom-nav" id="bottom-nav">
      ${bottomItems().main.map((x) => `<a href="#/${x.id}" class="bn-item" data-page="${x.id}"><span class="bn-icon">${x.icon}</span><span class="bn-label">${shortLabel(x)}</span></a>`).join("")}
      <button class="bn-item" id="bn-more" type="button"><span class="bn-icon">☰</span><span class="bn-label">المزيد</span></button>
    </nav>
  </div>`;
  document.getElementById("bn-more").onclick = openMoreSheet;
  document.getElementById("logout-btn").onclick = () => signOut(auth);
  updateLockBadge();
  watchTables();
}

const SHORT = { dashboard: "الرئيسية", students: "الطلاب", attendance: "الحضور", grades: "العلامات", timetable: "الجدول" };
const shortLabel = (x) => SHORT[x.id] || x.label;
function bottomItems() {
  const visible = PAGES.filter((x) => x.show());
  const main = BOTTOM_ORDER.map((id) => visible.find((x) => x.id === id)).filter(Boolean).slice(0, 4);
  return { main, more: visible.filter((x) => !main.includes(x)) };
}
function openMoreSheet() {
  const p = state.profile;
  const sheet = document.createElement("div");
  sheet.className = "sheet-overlay";
  sheet.innerHTML = `<div class="sheet">
    <div class="sheet-handle"></div>
    <div class="sheet-user"><div class="user-avatar">${esc((p.fullName || "?").trim().charAt(0))}</div>
      <div><b>${esc(p.fullName)}</b><br><small>${esc(p.roleLabel || ROLES[p.role] || "")}</small></div></div>
    <div class="sheet-grid">${bottomItems().more.map((x) => `<a href="#/${x.id}" class="sheet-item"><span>${x.icon}</span>${x.label}</a>`).join("")}
      ${isStandalone() ? "" : `<a href="#/account" class="sheet-item"><span>📲</span>تثبيت التطبيق</a>`}</div>
    <button class="btn btn-block logout-btn" id="sheet-logout">🚪 تسجيل الخروج</button></div>`;
  const close = () => sheet.remove();
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("a")) close(); });
  sheet.querySelector("#sheet-logout").onclick = () => { close(); signOut(auth); };
  document.body.appendChild(sheet);
}
export const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// على الهاتف: كل جدول يتحول إلى بطاقات، وكل خانة تأخذ عنوان عمودها
function labelTables(root) {
  root.querySelectorAll("table.table").forEach((t) => {
    const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent.replace(/\s+/g, " ").trim());
    t.classList.toggle("has-head", heads.length > 0);
    t.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => {
      if (!td.hasAttribute("data-label")) td.setAttribute("data-label", heads[i] || "");
    }));
  });
}
let tableObserver;
function watchTables() {
  const page = document.getElementById("page");
  tableObserver?.disconnect();
  let pending = false;
  tableObserver = new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; labelTables(document.body); }); });
  tableObserver.observe(document.body, { childList: true, subtree: true });
}

export function updateLockBadge() {
  const el = document.getElementById("lock-badge");
  if (el) el.innerHTML = state.settings?.locked ? `<span class="badge badge-danger">🔒 الفصل الدراسي مقفل — العلامات والحضور للقراءة فقط</span>` : "";
}

const loaders = {
  dashboard: () => import("./pages/dashboard.js"),
  students: () => import("./pages/students.js"),
  academic: () => import("./pages/academic.js"),
  staff: () => import("./pages/staff.js"),
  timetable: () => import("./pages/timetable.js"),
  attendance: () => import("./pages/attendance.js"),
  grades: () => import("./pages/grades.js"),
  reports: () => import("./pages/reports.js"),
  developer: () => import("./pages/developer.js"),
  account: () => import("./pages/account.js")
};

let renderToken = 0;
async function route() {
  if (!state.profile) return;
  const [name, ...args] = (location.hash.replace(/^#\/?/, "") || "dashboard").split("/");
  const page = PAGES.find((p) => p.id === name && p.show()) ? name : "dashboard";
  document.querySelectorAll(".nav-item, .bn-item").forEach((a) => a.classList.toggle("active", a.dataset.page === page));
  const more = document.getElementById("bn-more");
  if (more) more.classList.toggle("active", !bottomItems().main.some((x) => x.id === page));
  const title = document.getElementById("appbar-title");
  if (title) title.textContent = PAGES.find((p) => p.id === page)?.label || "";
  window.scrollTo(0, 0);
  document.getElementById("sidebar")?.classList.remove("open");
  const el = document.getElementById("page");
  const token = ++renderToken;
  el.innerHTML = `<div class="card"><div class="skeleton skeleton-text" style="width:35%"></div><div class="skeleton skeleton-text"></div></div>`;
  try {
    const mod = await loaders[page]();
    if (token !== renderToken) return;
    document.title = `${PAGES.find((p) => p.id === page).label} | ${SCHOOL.name}`;
    await mod.render(el, args.map(decodeURIComponent));
  } catch (err) {
    console.error(err);
    if (token === renderToken) el.innerHTML = `<div class="alert-error"><span>⚠️</span><span>تعذر تحميل الصفحة: ${esc(errorText(err))}</span></div>`;
    reportError(err, `تحميل صفحة ${page}`);
  }
}
window.addEventListener("hashchange", route);

// ---------------------------------------------------------------- متابعة حالة الدخول
onAuthStateChanged(auth, async (user) => {
  if (settingUp) return;
  invalidate();
  state.user = user; state.profile = null;
  try {
    if (!user) {
      const boot = await getDoc(doc(db, "settings", "bootstrap"));
      return boot.exists() ? renderLogin() : renderSetup();
    }
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists() || snap.data().active !== true) {
      await signOut(auth);
      return renderLogin("هذا الحساب غير مفعّل. تواصل مع إدارة المدرسة.");
    }
    state.profile = { uid: user.uid, ...snap.data() };
    await loadSettings();
    if (canManage()) {
      const s = await getDoc(doc(db, "settings", "school"));
      if (!s.exists()) await setDoc(doc(db, "settings", "school"), state.settings);
    }
    renderShell();
    route();
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="login-page"><div class="login-card"><div class="login-body"><div class="alert-error"><span>⚠️</span><span>${esc(errorText(err))}</span></div>
      <button class="btn btn-primary btn-block" onclick="location.reload()">إعادة المحاولة</button></div></div></div>`;
  }
});
