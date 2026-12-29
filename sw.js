// Cadence C2 - Service Worker. Change VERSION a chaque mise a jour.
const VERSION = "cadence-57541afd";
const PREFIX = "cadence-";
const MEDIA = "cadence-media"; // voix et moteur
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png"];
const AUDIO = ["emma", "george"].flatMap((n) => [`./audio/${n}.json?v=1`, `./audio/${n}.mp3?v=1`]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL))
      .then(() => caches.open(MEDIA))
      .then((media) => Promise.all(AUDIO.map((u) => media.match(u).then((hit) => hit || media.add(u)))).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION && k !== MEDIA && k !== "cadence-tts" && k !== "cadence-flags").map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rappels. Sur iOS 18.4+, le système affiche le message lui-même et ouvre le lien ;
// ailleurs, c'est ce code qui le fait.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data.json(); } catch (_) { /* message vide */ }
  const n = data.notification || {};
  event.waitUntil(self.registration.showNotification(n.title || "Question éclair", {
    body: n.body || "Une carte t'attend.",
    icon: "./icon-192.png",
    tag: "cadence-rappel",
    data: { url: n.navigate || "./#quiz" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  event.waitUntil((async () => {
    const flags = await caches.open("cadence-flags");
    await flags.put(new URL("./quiz-pending", scope).href, new Response("1"));
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = windows.find((w) => w.url.startsWith(scope));
    if (app) {
      app.postMessage({ type: "quiz" });
      return app.focus();
    }
    return self.clients.openWindow(scope);
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Les appels Gemini (autre origine) ne sont jamais interceptes ni mis en cache
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Reseau d'abord (mises a jour), cache si hors-ligne
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  if (/\/audio\/|kokoro-worker|ort-wasm/.test(new URL(req.url).pathname)) {
    event.respondWith(
      caches.open(MEDIA).then((cache) => cache.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          cache.delete(req, { ignoreSearch: true }).then(() => cache.put(req, copy));
        }
        return res;
      })))
    );
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
