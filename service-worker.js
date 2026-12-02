const CACHE_NAME = "ihelpy-shell-v1";
const FONT_CACHE_NAME = "ihelpy-fonts-v1";
const CACHE_PREFIX = "ihelpy-";

const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/img/192.png",
  "/img/512.png",
  "/img/512-maskable.png",
  "/img/das.png",
  "/img/dash.png",
  "/img/etec.png",
  "/img/logo%20clara.png",
  "/img/logo-clara.png",
  "/img/logo-escura.png",
  "/img/logo.png",
  "/img/professor.png",
  "/css/legacy/styles.css",
  "/css/pages/direcao.css",
  "/css/pages/helpium-landing.css",
  "/css/pages/perfil.css",
  "/css/pages/professor.css",
  "/css/pages/tecnico.css",
  "/css/shared/base.css",
  "/css/shared/components.css",
  "/css/shared/dark-mode.css",
  "/css/shared/dashboard.css",
  "/css/shared/mobile-public.css",
  "/css/shared/mobile.css",
  "/css/shared/pwa.css",
  "/css/shared/refinements.css",
  "/css/shared/responsive.css",
  "/css/shared/ticket-photo-viewer.css",
  "/css/shared/variables.css",
  "/js/components/navigation.js",
  "/js/components/photo-fullscreen.js",
  "/js/components/profile.js",
  "/js/components/responsive-tables.js",
  "/js/components/sidebar.js",
  "/js/components/ticket-photo-viewer.js",
  "/js/components/user-menu.js",
  "/js/core/api-config.js",
  "/js/core/auth.js",
  "/js/core/dark-mode.js",
  "/js/core/firebase.js",
  "/js/core/notifications.js",
  "/js/core/password-reset-api.js",
  "/js/core/photo-api.js",
  "/js/core/pwa.js",
  "/js/core/skeleton.js",
  "/js/core/ticket-config.js",
  "/js/core/ticket-metrics.js",
  "/js/core/tickets.js",
  "/js/core/toast.js",
  "/js/pages/direcao.js",
  "/js/pages/helpium-landing.js",
  "/js/pages/login.js",
  "/js/pages/password-reset.js",
  "/js/pages/professor.js",
  "/js/pages/tecnico.js"
];

function isPrivateRequest(request, url) {
  return request.method !== "GET" ||
    request.headers.has("authorization") ||
    url.origin === self.location.origin && (url.pathname === "/api" || url.pathname.startsWith("/api/")) ||
    url.pathname.startsWith("/__/auth/");
}

function isStaticAsset(url) {
  if (url.origin !== self.location.origin || url.search) return false;
  return url.pathname.startsWith("/css/") ||
    url.pathname.startsWith("/js/") ||
    url.pathname.startsWith("/img/") ||
    url.pathname === "/manifest.webmanifest";
}

function isFontResource(request, url) {
  if (request.destination === "style" && url.origin === "https://fonts.googleapis.com") {
    return url.pathname.startsWith("/css");
  }
  return request.destination === "font" &&
    url.origin === "https://fonts.gstatic.com" &&
    /\.woff2?$/.test(url.pathname);
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);
  if (cachedResponse) return cachedResponse;

  const response = await fetch(request);
  if (response.ok || response.type === "opaque") {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      console.warn("[pwa] Static response was not cached", { name: error.name });
    }
  }
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) &&
        name !== CACHE_NAME && name !== FONT_CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (isPrivateRequest(request, url)) return;

  if (request.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(fetch(request).catch(async () => {
      const offlinePage = await caches.match("/offline.html");
      return offlinePage || new Response("Sem conexão. Conecte-se à internet e tente novamente.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }));
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, CACHE_NAME));
    return;
  }

  if (isFontResource(request, url)) {
    event.respondWith(cacheFirst(request, FONT_CACHE_NAME));
  }
});
