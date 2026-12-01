// Il segnaposto VER (tra doppie graffe) è un'impronta dei file statici calcolata dal server all'avvio: cambia da sola a ogni modifica di app.js, style.css…
const C = 'clima-{{VER}}', FILES = ['/', '/style.css', '/colori.js', '/pin-regole.js', '/app.js', '/vendor/chart.js', '/manifest.json', '/icon.svg', '/apple-touch-icon.png', '/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/') || e.request.method !== 'GET') return;
  // File dell'app (FILES): prima la cache, così l'app si apre subito anche se il Raspberry risponde lento. La cache ha
  // l'impronta dei file nel nome: a ogni deploy cambia sw.js e la cache si rifà (app.js ricarica la pagina una volta).
  // Il resto: prima la rete, la cache solo se la rete non risponde.
  if (FILES.includes(u.pathname) && u.origin === self.location.origin) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(c => c || fetch(e.request)));
    return;
  }
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener('push', e => {
  let d = { titolo: '{{NOME}}', testo: '' }; try { d = e.data.json(); } catch { /* notifica senza dati */ }
  // `vai`: pagina da aprire toccando la notifica (solo un percorso dell'app, es. «#/programma/3»)
  const vai = typeof d.vai === 'string' && /^#\/[a-z0-9/]*$/.test(d.vai) ? d.vai : '';
  e.waitUntil(self.registration.showNotification(d.titolo, { body: d.testo, icon: '/icon-192.png', badge: '/icon-192.png', data: { vai } }));
});
// Toccando la notifica: se l'app è già aperta la si porta in primo piano (sulla pagina della notifica), altrimenti la si apre.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => new URL(x.url).origin === self.location.origin);
    const vai = e.notification.data?.vai || '';
    if (!w) return clients.openWindow('/' + vai);
    return (vai ? w.navigate('/' + vai).catch(() => w) : Promise.resolve(w)).then(x => (x || w).focus());
  }));
});
