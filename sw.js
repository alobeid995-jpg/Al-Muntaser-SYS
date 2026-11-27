// يجعل الموقع قابلاً للتثبيت كتطبيق. نجلب دائماً أحدث نسخة من الإنترنت،
// ونستخدم النسخة المحفوظة فقط عند انقطاع الاتصال (حتى لا تبقى نسخة قديمة بعد التحديث).
const CACHE = "almutasim-v1";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return; // Firebase وغيرها مباشرة
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
  );
});
