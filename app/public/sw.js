// Service worker da Nexo (spec 0006): SO notificacoes no aparelho. Nao intercepta pedidos nem guarda pagina em cache,
// porque as telas sao privadas e nao podem ficar no aparelho.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Destino sempre dentro do proprio site: caminho interno, nunca endereco completo.
const safePath = (href) => (typeof href === "string" && /^\/(?!\/)[A-Za-z0-9/_?=&.%-]*$/.test(href) ? href : "/");

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Nexo Digital";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/pwa/icon-192.png",
      data: { href: safePath(data.href) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(safePath(event.notification.data && event.notification.data.href), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (open) {
        await open.focus();
        if ("navigate" in open) return open.navigate(url).catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    }),
  );
});
