/* © 2026 ANALISTA PRO — cache do app para abrir sem internet (Bloco 1).
   - index.html: REDE PRIMEIRO (sempre a versão nova quando há internet; o cache só é usado offline),
     por isso o aviso de atualização continua funcionando.
   - version.json: NUNCA vai para o cache (é ele que avisa a atualização).
   - Firestore/Auth: não passam por aqui (o próprio Firebase guarda os dados offline).
   - Scripts e fontes de CDN com versão fixa: cache primeiro. */
const CACHE = 'ap-app-v11';

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html', './imagens-app/mascote-joinha-redondo-128.webp', './imagens-app/mascote-joinha-redondo-256.webp', './icon-192.png'])).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ap-app-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Aviso de atualização: sempre da rede.
  if (url.pathname.endsWith('version.json')) return;

  // Página do app: rede primeiro, cache se estiver sem internet.
  const isPage = req.mode === 'navigate' ||
    (url.origin === self.location.origin && /\/(index\.html)?$/.test(url.pathname));
  if (isPage) {
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); }
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Bibliotecas e fontes com versão fixa: cache primeiro.
  const cdn = /^(www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)$/.test(url.hostname);
  const sameOriginStatic = url.origin === self.location.origin && /\.(png|jpg|jpeg|webp|svg|ico|webmanifest|json)$/.test(url.pathname);
  if (cdn || sameOriginStatic) {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok && (res.type === 'basic' || res.type === 'cors')) {
          const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }))
    );
  }
});
