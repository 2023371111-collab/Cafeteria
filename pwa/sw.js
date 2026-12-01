/*
 * Service Worker de Cafetería Móvil (PWA).
 *
 * Estrategias de caché:
 *  - Archivos de la app (HTML, CSS, JS, íconos): se guardan al instalar ("app shell") y se sirven
 *    desde caché; en segundo plano se revisa si hay versión nueva (stale-while-revalidate).
 *  - Menú (GET productos.php): primero la red; si no hay internet, el último menú guardado.
 *  - Estado de un pedido (GET pedidos.php?folio=): primero la red; sin internet, el último estado
 *    conocido, marcado con el encabezado X-Desde-Cache para que la app avise que puede estar viejo.
 *  - Enviar pedido (POST): NUNCA se guarda ni se finge; si no hay red la app lo informa.
 *  - SDK de Firebase (www.gstatic.com): se guarda la primera vez para que Soporte abra sin internet.
 *  - Avisos, barista, login e info.php: siempre a la red (son datos en vivo o con sesión).
 */
const VERSION = 'cafeteria-v5';
const SHELL = `${VERSION}-shell`;
const DATOS = `${VERSION}-datos`;

// './' no se guarda aparte: la navegación sin red se responde con index.html
const MODULOS = ['./js/main.js', './js/nucleo.js', './js/sesion.js', './js/menu.js', './js/pedidos.js', './js/avisos.js',
  './js/usuarios.js', './js/consulta.js', './js/barista.js', './js/soporte.js', './js/firebase-config.js'];
const ESENCIALES = ['./index.html', './offline.html', './styles.css', ...MODULOS];
const ARCHIVOS_APP = [
  './index.html',
  './offline.html',
  './styles.css',
  ...MODULOS,
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

// Se guarda archivo por archivo (no con addAll, que es "todo o nada"): si falla un ícono, la app
// igual queda instalada. Solo los archivos esenciales detienen la instalación si no se descargan.
self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    for (const archivo of ARCHIVOS_APP) {
      try {
        const resp = await fetch(archivo, { cache: 'reload' });
        if (!resp.ok) throw new Error(`${archivo}: HTTP ${resp.status}`);
        await cache.put(archivo, resp);
      } catch (e) {
        if (ESENCIALES.includes(archivo)) throw e;
      }
    }
  })());
});

// Al activar una versión nueva se borran los cachés de versiones anteriores
self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const nombres = await caches.keys();
    await Promise.all(nombres.filter((n) => !n.startsWith(VERSION)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

// La app pide activar la versión nueva cuando el usuario presiona "Actualizar"
self.addEventListener('message', (evento) => {
  if (evento.data === 'activar') self.skipWaiting();
});

self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET') return;                  // POST pasa directo a la red
  const url = new URL(req.url);

  if (url.pathname.endsWith('/productos.php') || url.pathname.endsWith('/pedidos.php')) {
    evento.respondWith(redPrimero(req));
    return;
  }
  if (req.mode === 'navigate') {
    evento.respondWith(navegacion(req));
    return;
  }
  if (url.origin === self.location.origin) {
    evento.respondWith(cachePrimero(req, evento));
    return;
  }
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    evento.respondWith(cacheLibreria(req));
  }
});

async function redPrimero(req) {
  const cache = await caches.open(DATOS);
  try {
    const resp = await fetch(req);
    if (resp.ok) cache.put(req, resp.clone());
    return resp;
  } catch (e) {
    const guardada = await cache.match(req);
    if (!guardada) throw e;
    // Se marca para que la app muestre "sin conexión: datos guardados"
    const cuerpo = await guardada.blob();
    const encabezados = new Headers(guardada.headers);
    encabezados.set('X-Desde-Cache', '1');
    // La API es de otro dominio: sin esto el navegador le oculta a la app el encabezado
    encabezados.set('Access-Control-Expose-Headers', 'X-Desde-Cache');
    return new Response(cuerpo, { status: guardada.status, headers: encabezados });
  }
}

async function navegacion(req) {
  try {
    return await fetch(req);
  } catch (e) {
    const cache = await caches.open(SHELL);
    return (await cache.match('./index.html')) || (await cache.match('./offline.html'));
  }
}

async function cachePrimero(req, evento) {
  const cache = await caches.open(SHELL);
  const guardada = await cache.match(req, { ignoreSearch: true });
  const deRed = fetch(req).then((resp) => {
    if (resp.ok) cache.put(req, resp.clone());
    return resp;
  }).catch(() => null);
  if (guardada) {
    evento.waitUntil(deRed);                         // se actualiza en segundo plano
    return guardada;
  }
  return (await deRed) || (await cache.match('./offline.html'));
}

// Las versiones del SDK nunca cambian su contenido: primero la caché, si no, la red
async function cacheLibreria(req) {
  const cache = await caches.open(SHELL);
  const guardada = await cache.match(req);
  if (guardada) return guardada;
  const resp = await fetch(req);
  if (resp.ok) cache.put(req, resp.clone());
  return resp;
}

// Tocar la notificación de "pedido listo" abre (o enfoca) la app en Mis pedidos
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  evento.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of ventanas) {
      if ('focus' in v) { v.navigate('./#pedidos'); return v.focus(); }
    }
    return self.clients.openWindow('./#pedidos');
  })());
});
