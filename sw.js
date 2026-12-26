// নেট থাকলে সবসময় নতুন ফাইল, না থাকলে সেভ করা কপি। তাই সাইট আপডেট করলে ভার্সন বদলাতে হয় না।
// Supabase এর ডাটা কখনো এখানে জমা হয় না।
const PREFIX = "todo-so-", CACHE = PREFIX + "v1";
const SHELL = ["./", "style.css", "config.js", "i18n.js", "demo.js", "app.js", "manifest.webmanifest", "icons/logo-192.png"];
self.window = self; importScripts("i18n.js");
const FONTS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", e => e.waitUntil((async () => {
  // একই github.io ঠিকানায় অন্য প্রজেক্টের cache থাকতে পারে, শুধু নিজেরটা মুছি
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const { request } = e, { origin } = new URL(request.url), font = FONTS.includes(origin);
  if (request.method !== "GET" || (origin !== location.origin && !font)) return;
  const cache = caches.open(CACHE);
  const saved = cache.then(c => c.match(request, { ignoreSearch: !font }));
  const network = (font ? fetch(request) : fetch(request, { cache: "no-cache" })).then(async res => {
    if (res.ok || res.type === "opaque") await (await cache).put(request, res.clone());
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith((async () => {
    if (font) return (await saved) || network;
    // নেট খুব ধীর হলে ৪ সেকেন্ড পর সেভ করা কপি দেখাই
    const slow = new Promise(r => setTimeout(r, 4000));
    const res = await Promise.race([network.catch(() => null), slow]);
    return res || (await saved) || network;
  })());
});

// ---------- নোটিফিকেশন ----------
self.addEventListener("push", e => e.waitUntil((async () => {
  let d = {};
  try { d = e.data.json(); } catch { /* খালি বা ভাঙা বার্তা */ }
  if (d.company) d.title = `${d.company} · ${d.title}`;
  const S = self.STRINGS[d.lang] || self.STRINGS.en;
  const [title, body] = S.push[d.kind] ? S.push[d.kind](d, S) : ["Todo", ""];
  const tag = d.task || d.kind || "todo";      // একই কাজের নতুন খবর আগেরটার জায়গায় বসে
  await self.registration.showNotification(title, {
    body, tag, renotify: true, icon: "icons/logo-192.png", badge: "icons/logo-badge.png", data: { task: d.task || null, space: d.space || "" },
  });
  for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "refresh" });
})()));

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const { task, space = "" } = e.notification.data || {};
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow("./?w=" + space + (task ? "#task=" + task : ""));
    await open.focus();
    if (task) open.postMessage({ type: "open", task, space });
  })());
});
