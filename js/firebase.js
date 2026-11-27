// إعداد Firebase لمنظومة مدرسة المعتصم (هذه القيم ليست سرية؛ الحماية الحقيقية في قواعد Firestore)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, updatePassword, reauthenticateWithCredential, EmailAuthProvider,
  setPersistence, browserSessionPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit, startAfter, writeBatch, serverTimestamp,
  getCountFromServer, Timestamp, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyBx-4tiZSfAJcVjG0Vsmb8AN4mdQ4hPDd8",
  authDomain: "al-muntaser-sys.firebaseapp.com",
  projectId: "al-muntaser-sys",
  storageBucket: "al-muntaser-sys.firebasestorage.app",
  messagingSenderId: "792086159179",
  appId: "1:792086159179:web:45d7efca10146021e312ce"
};

// النطاق الداخلي للحسابات: المستخدم يكتب اسم المستخدم فقط، والنظام يحوّله لبريد داخلي
export const LOGIN_DOMAIN = "al-muntaser-sys.app";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// تطبيق ثانوي لإنشاء حسابات المعلمين دون تسجيل خروج المدير
const secondaryApp = initializeApp(firebaseConfig, "secondary");
export const secondaryAuth = getAuth(secondaryApp);

// للتجربة المحلية فقط (لا يعمل على الموقع الحقيقي)
const params = new URLSearchParams(location.search);
export const USING_EMULATOR = ["localhost", "127.0.0.1"].includes(location.hostname) && params.has("emu");
if (USING_EMULATOR) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

export {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, createUserWithEmailAndPassword,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider,
  setPersistence, browserSessionPersistence, browserLocalPersistence,
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit,
  startAfter, writeBatch, serverTimestamp, getCountFromServer, Timestamp, deleteField
};
