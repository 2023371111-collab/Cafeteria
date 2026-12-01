/*
 * Cafetería Móvil — versión PWA.
 * Usa la MISMA API que la app Android (PHP + MySQL en devnationqro.com):
 *   GET  productos.php            → menú
 *   POST pedidos.php              → crear pedido (con Idempotency-Key, igual que la app)
 *   GET  pedidos.php?folio=...    → estado de un pedido
 * Para probar con el servidor local de Docker: abrir con ?api=http://localhost:8080/api/
 */
'use strict';

// ------------------------------------------------------------------ configuración
const API = (() => {
  const param = new URLSearchParams(location.search).get('api');
  if (param) sessionStorage.setItem('api', param);
  return sessionStorage.getItem('api') || 'https://devnationqro.com/cafeteria-api/api/';
})();
const TIMEOUT_MS = 8000;                 // igual que ApiConfig.TIMEOUT_MS de la app
const INTENTOS = 3;                      // igual que PoliticaReintentos
const MAX_CANTIDAD = 20, MAX_RENGLONES = 20;

const $ = (id) => document.getElementById(id);
const dinero = (n) => '$' + Number(n).toFixed(2);

// localStorage puede fallar (modo privado): la app sigue funcionando sin guardar
const guardado = {
  leer(clave, porOmision) {
    try { const v = localStorage.getItem(clave); return v ? JSON.parse(v) : porOmision; } catch { return porOmision; }
  },
  escribir(clave, valor) { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin espacio */ } },
  borrar(clave) { try { localStorage.removeItem(clave); } catch { /* nada */ } }
};

// ------------------------------------------------------------------ red
class ErrorApi extends Error {
  constructor(mensaje, reintentable = false) { super(mensaje); this.reintentable = reintentable; }
}

/** Petición con tiempo límite. Traduce cada falla a un mensaje claro (como OrderRepository). */
async function peticion(ruta, opciones = {}) {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(API + ruta, { ...opciones, signal: control.signal, headers: { Accept: 'application/json', ...(opciones.headers || {}) } });
  } catch (e) {
    if (e.name === 'AbortError') throw new ErrorApi('El servidor tardó demasiado en responder.', true);
    throw new ErrorApi(navigator.onLine ? 'No se pudo conectar con el servidor.' : 'Sin conexión a internet. Revisa tu red.', true);
  } finally {
    clearTimeout(reloj);
  }
  let json = null;
  try { json = await resp.json(); } catch { /* respuesta que no es JSON */ }
  if (!resp.ok) {
    const temporal = resp.status === 408 || resp.status === 429 || resp.status >= 500;
    throw new ErrorApi(json?.message || `Error del servidor (${resp.status}). Intenta más tarde.`, temporal);
  }
  if (!json) throw new ErrorApi('La respuesta del servidor no es válida.');
  if (json.error) throw new ErrorApi(json.message || 'No se pudo completar la operación.');
  return { json, desdeCache: resp.headers.get('X-Desde-Cache') === '1' };
}

/** Reintento con espera progresiva (0.5 s, 1 s…) ± 25 %, solo para fallas temporales. */
async function conReintentos(bloque, alReintentar) {
  for (let intento = 1; ; intento++) {
    try {
      return await bloque();
    } catch (e) {
      if (!(e instanceof ErrorApi) || !e.reintentable || intento >= INTENTOS) throw e;
      const espera = Math.min(500 * 2 ** (intento - 1), 4000) * (0.75 + Math.random() * 0.5);
      alReintentar?.(intento + 1);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
}

// ------------------------------------------------------------------ navegación por pestañas
function mostrarVista() {
  const vista = (location.hash || '#menu').slice(1);
  const valida = ['menu', 'carrito', 'pedidos'].includes(vista) ? vista : 'menu';
  document.querySelectorAll('.vista').forEach((s) => { s.hidden = s.id !== valida; });
  document.querySelectorAll('.pestanas a').forEach((a) => a.classList.toggle('activa', a.dataset.vista === valida));
  if (valida === 'pedidos') actualizarPedidos();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', mostrarVista);

// ------------------------------------------------------------------ conexión
function estadoRed() {
  $('avisoRed').hidden = navigator.onLine;
  validarFormulario(false);
}
window.addEventListener('online', () => { estadoRed(); cargarMenu(); actualizarPedidos(); });
window.addEventListener('offline', estadoRed);

// ------------------------------------------------------------------ menú
let productos = [];

async function cargarMenu() {
  $('estadoMenu').textContent = 'Cargando menú…';
  try {
    const { json, desdeCache } = await conReintentos(() => peticion('productos.php'),
      (n) => { $('estadoMenu').textContent = `Reintentando (${n} de ${INTENTOS})…`; });
    productos = (json.productos || []).map((p) => ({
      id: Number(p.id), nombre: p.nombre, descripcion: p.descripcion || '', precio: Number(p.precio)
    }));
    pintarMenu();
    $('estadoMenu').textContent = desdeCache
      ? `📴 Menú guardado en este dispositivo (${productos.length} productos). Los precios pueden cambiar.`
      : `${productos.length} producto(s)`;
  } catch (e) {
    $('estadoMenu').textContent = '⚠️ ' + e.message;
  }
}

function pintarMenu() {
  const filtro = $('buscar').value.trim().toLowerCase();
  const lista = $('listaProductos');
  lista.replaceChildren();
  const visibles = productos.filter((p) => (p.nombre + ' ' + p.descripcion).toLowerCase().includes(filtro));
  for (const p of visibles) {
    const t = document.createElement('article');
    t.className = 'producto';
    t.innerHTML = '<div class="foto" aria-hidden="true">☕</div><div class="nombre"></div><div class="desc"></div>' +
      '<div class="pie"><span class="precio"></span><button class="btn-secundario">Agregar</button></div>';
    t.querySelector('.nombre').textContent = p.nombre;           // textContent: nunca HTML del servidor
    t.querySelector('.desc').textContent = p.descripcion;
    t.querySelector('.precio').textContent = dinero(p.precio);
    t.querySelector('button').addEventListener('click', (ev) => {
      agregar(p);
      ev.target.textContent = '✓ Agregado';
      setTimeout(() => { ev.target.textContent = 'Agregar'; }, 900);
    });
    lista.append(t);
  }
  if (productos.length && !visibles.length) $('estadoMenu').textContent = 'Sin resultados para "' + filtro + '".';
}
$('buscar').addEventListener('input', pintarMenu);

// ------------------------------------------------------------------ carrito (se conserva al cerrar la app)
let carrito = guardado.leer('carrito', []);

function guardarCarrito() {
  guardado.escribir('carrito', carrito);
  const piezas = carrito.reduce((s, r) => s + r.cantidad, 0);
  $('cuentaCarrito').hidden = piezas === 0;
  $('cuentaCarrito').textContent = piezas;
  pintarCarrito();
}

function agregar(p) {
  const r = carrito.find((x) => x.id === p.id);
  if (r) r.cantidad = Math.min(MAX_CANTIDAD, r.cantidad + 1);
  else if (carrito.length < MAX_RENGLONES) carrito.push({ id: p.id, nombre: p.nombre, precio: p.precio, cantidad: 1 });
  guardarCarrito();
}

function pintarCarrito() {
  const cont = $('listaCarrito');
  cont.replaceChildren();
  for (const r of carrito) {
    const fila = document.createElement('div');
    fila.className = 'renglon';
    fila.innerHTML = '<div class="info"><b></b><span class="nota"></span></div>' +
      '<div class="cantidad"><button aria-label="Quitar uno">−</button><span></span><button aria-label="Agregar uno">+</button></div>';
    fila.querySelector('b').textContent = r.nombre;
    fila.querySelector('.nota').textContent = `${dinero(r.precio)} c/u`;
    fila.querySelector('.cantidad span').textContent = r.cantidad;
    const [menos, mas] = fila.querySelectorAll('button');
    menos.addEventListener('click', () => { r.cantidad--; carrito = carrito.filter((x) => x.cantidad > 0); guardarCarrito(); });
    mas.addEventListener('click', () => { r.cantidad = Math.min(MAX_CANTIDAD, r.cantidad + 1); guardarCarrito(); });
    cont.append(fila);
  }
  const vacio = carrito.length === 0;
  $('carritoVacio').hidden = !vacio;
  $('formPedido').hidden = vacio;
  $('totalCarrito').textContent = dinero(carrito.reduce((s, r) => s + r.precio * r.cantidad, 0));
  validarFormulario(false);
}

// ------------------------------------------------------------------ validación (mismas reglas que ValidadorPedido.kt)
const REGEX_NOMBRE = /^[\p{L} .'-]{3,60}$/u;
const REGEX_TELEFONO = /^\d{10}$/;

function errores() {
  const nombre = $('nombre').value.trim();
  const tel = $('telefono').value;
  return {
    nombre: !nombre ? 'Escribe tu nombre' : nombre.length < 3 ? 'Mínimo 3 letras'
      : !REGEX_NOMBRE.test(nombre) ? 'Solo letras y espacios (máximo 60)' : '',
    telefono: !tel.trim() ? 'Escribe tu teléfono' : !REGEX_TELEFONO.test(tel) ? 'Debe tener 10 dígitos' : ''
  };
}

/** mostrar=false solo actualiza el botón; los mensajes aparecen cuando el campo ya se tocó. */
function validarFormulario(mostrar = true) {
  const e = errores();
  for (const [campo, err] of [['nombre', e.nombre], ['telefono', e.telefono]]) {
    const input = $(campo);
    if (mostrar || input.dataset.tocado) {
      $('err' + campo[0].toUpperCase() + campo.slice(1)).textContent = err;
      input.setAttribute('aria-invalid', err ? 'true' : 'false');
    }
  }
  const enviando = $('btnEnviar').dataset.enviando === '1';
  $('btnEnviar').disabled = enviando || !!e.nombre || !!e.telefono || carrito.length === 0 || !navigator.onLine;
  if (!enviando) $('btnEnviar').textContent = navigator.onLine ? 'Enviar pedido' : 'Sin conexión: no se puede enviar';
  return !e.nombre && !e.telefono;
}
for (const campo of ['nombre', 'telefono']) {
  $(campo).addEventListener('input', () => { $(campo).dataset.tocado = '1'; validarFormulario(false); });
  $(campo).addEventListener('blur', () => { $(campo).dataset.tocado = '1'; validarFormulario(false); });
}
$('telefono').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 10); });
$('notas').addEventListener('input', () => { $('cuentaNotas').textContent = $('notas').value.length; });

// Datos del cliente recordados para el siguiente pedido
const cliente = guardado.leer('cliente', {});
if (cliente.nombre) $('nombre').value = cliente.nombre;
if (cliente.telefono) $('telefono').value = cliente.telefono;

// ------------------------------------------------------------------ ubicación (sensor GPS)
let ubicacion = null;

$('btnUbicacion').addEventListener('click', () => {
  if (ubicacion) {                         // segundo toque = quitar
    ubicacion = null;
    $('estadoUbicacion').textContent = 'Se recogerá en la cafetería.';
    $('btnUbicacion').textContent = '📍 Usar mi ubicación';
    return;
  }
  if (!('geolocation' in navigator)) {
    $('estadoUbicacion').textContent = 'Este navegador no puede obtener la ubicación. Puedes enviar el pedido sin ella.';
    return;
  }
  $('estadoUbicacion').textContent = 'Obteniendo ubicación…';
  // El permiso se pide SOLO aquí, cuando la persona lo decide (no al abrir la app)
  navigator.geolocation.getCurrentPosition((pos) => {
    ubicacion = { latitud: pos.coords.latitude, longitud: pos.coords.longitude };
    $('estadoUbicacion').textContent =
      `📍 ${ubicacion.latitud.toFixed(5)}, ${ubicacion.longitud.toFixed(5)} (±${Math.round(pos.coords.accuracy)} m)`;
    $('btnUbicacion').textContent = '✕ Quitar ubicación';
  }, (err) => {
    $('estadoUbicacion').textContent = err.code === err.PERMISSION_DENIED
      ? 'Permiso de ubicación negado. Puedes enviar el pedido sin ella o activarlo en la configuración del navegador.'
      : 'No se pudo obtener la ubicación. Puedes enviar el pedido sin ella.';
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});

// ------------------------------------------------------------------ enviar pedido
$('formPedido').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('errPedido').textContent = '';
  if (!validarFormulario(true)) return;
  if (!navigator.onLine) { $('errPedido').textContent = 'Sin conexión a internet: el pedido NO se envió.'; return; }

  // La misma clave en todos los reintentos y reenvíos: el servidor nunca crea un pedido doble
  let clave = guardado.leer('claveIdem', null);
  if (!clave) { clave = crypto.randomUUID(); guardado.escribir('claveIdem', clave); }

  const cuerpo = {
    cliente: $('nombre').value.trim().replace(/\s+/g, ' '),
    telefono: $('telefono').value,
    notas: $('notas').value.trim(),
    items: carrito.map((r) => ({ producto_id: r.id, cantidad: r.cantidad }))   // el precio lo pone el servidor
  };
  if (ubicacion) Object.assign(cuerpo, ubicacion);

  const boton = $('btnEnviar');
  boton.dataset.enviando = '1'; boton.disabled = true; boton.textContent = 'Enviando pedido…';
  try {
    const { json } = await conReintentos(
      () => peticion('pedidos.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Idempotency-Key': clave },
        body: JSON.stringify(cuerpo)
      }),
      (n) => { boton.textContent = `Reintentando (${n} de ${INTENTOS})…`; }
    );
    const pedido = json.pedido;
    guardado.borrar('claveIdem');
    guardado.escribir('cliente', { nombre: cuerpo.cliente, telefono: cuerpo.telefono });
    const mios = guardado.leer('misPedidos', []);
    if (!mios.some((p) => p.folio === pedido.folio)) mios.unshift(resumen(pedido));
    guardado.escribir('misPedidos', mios.slice(0, 20));
    carrito = []; guardarCarrito();
    $('notas').value = ''; $('cuentaNotas').textContent = '0';
    mostrarComanda(pedido);
  } catch (e) {
    // Se conservan carrito, datos y clave: al reintentar no se duplica
    $('errPedido').textContent = '⚠️ ' + e.message + ' Tu pedido NO se confirmó; puedes intentarlo de nuevo.';
  } finally {
    boton.dataset.enviando = '0';
    validarFormulario(false);
  }
});

function resumen(p) {
  return { folio: p.folio, estado: p.estado || 'recibido', total: Number(p.total), creado: p.creado_en || '', revisado: Date.now() };
}

function mostrarComanda(p) {
  const c = $('comanda');
  c.replaceChildren();
  const linea = (clase, texto) => { const d = document.createElement('div'); d.className = clase; d.textContent = texto; c.append(d); return d; };
  linea('titulo', '☕ CAFETERÍA MÓVIL');
  linea('titulo', 'Universidad Tecnológica de Querétaro');
  c.append(document.createElement('hr'));
  linea('titulo', 'COMANDA');
  linea('folio-grande', p.folio);
  linea('titulo', p.creado_en || '');
  c.append(document.createElement('hr'));
  linea('', 'Cliente: ' + p.cliente);
  linea('', 'Teléfono: ' + p.telefono);
  linea('', p.latitud != null ? 'Entrega en el campus' : 'Para recoger en la cafetería');
  c.append(document.createElement('hr'));
  for (const r of p.items || []) {
    const f = linea('fila', '');
    const a = document.createElement('span'); a.textContent = `${r.cantidad} × ${r.nombre}`;
    const b = document.createElement('span'); b.textContent = dinero(r.precio_unitario * r.cantidad);
    f.append(a, b);
  }
  c.append(document.createElement('hr'));
  const t = linea('fila', '');
  const ta = document.createElement('b'); ta.textContent = 'TOTAL';
  const tb = document.createElement('b'); tb.textContent = dinero(p.total);
  t.append(ta, tb);
  linea('titulo', 'Estado: ' + (p.estado || 'recibido'));
  $('dlgComanda').showModal();
}
$('btnCerrarComanda').addEventListener('click', () => { $('dlgComanda').close(); location.hash = '#pedidos'; });

// ------------------------------------------------------------------ mis pedidos
const ETIQUETA = { recibido: 'Recibido', listo: 'Listo para recoger', entregado: 'Entregado' };

function pintarPedidos(mensaje = '') {
  const mios = guardado.leer('misPedidos', []);
  const cont = $('listaPedidos');
  cont.replaceChildren();
  $('estadoPedidos').textContent = mensaje || (mios.length ? '' : 'Aún no tienes pedidos en este dispositivo. Puedes consultar uno por su folio.');
  for (const p of mios) {
    const d = document.createElement('div');
    d.className = 'pedido';
    d.innerHTML = '<div class="cab"><span class="folio"></span><span class="chip"></span></div><div class="nota"></div>';
    d.querySelector('.folio').textContent = p.folio;
    const chip = d.querySelector('.chip');
    chip.textContent = ETIQUETA[p.estado] || p.estado;
    chip.classList.add(p.estado);
    d.querySelector('.nota').textContent = `${dinero(p.total)} · ${p.creado}`;
    cont.append(d);
  }
}

let consultando = false;
async function actualizarPedidos() {
  const mios = guardado.leer('misPedidos', []);
  pintarPedidos();
  if (!mios.length || consultando) return;
  consultando = true;
  let deCache = false, fallo = '';
  for (const p of mios.filter((x) => x.estado !== 'entregado')) {
    try {
      const { json, desdeCache } = await peticion('pedidos.php?folio=' + encodeURIComponent(p.folio));
      deCache ||= desdeCache;
      const actual = (json.pedidos || [])[0];
      if (actual) {
        if (actual.estado === 'listo' && p.estado !== 'listo') avisarListo(p.folio);
        Object.assign(p, resumen(actual));
      }
    } catch (e) { fallo = e.message; }
  }
  guardado.escribir('misPedidos', mios);
  consultando = false;
  pintarPedidos(fallo ? '⚠️ ' + fallo + ' Se muestra el último estado conocido.'
    : deCache ? '📴 Sin conexión: se muestra el último estado guardado.' : '');
}

// Consulta por folio ("cmd7k3f9q" → "CMD-7K3F9Q", igual que normalizarFolio)
$('formFolio').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const limpio = $('folioBuscar').value.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^CMD/, '');
  if (limpio.length !== 6) { $('estadoPedidos').textContent = 'El folio es como CMD-7K3F9Q.'; return; }
  const folio = 'CMD-' + limpio;
  $('estadoPedidos').textContent = 'Buscando ' + folio + '…';
  try {
    const { json } = await peticion('pedidos.php?folio=' + encodeURIComponent(folio));
    const p = (json.pedidos || [])[0];
    if (!p) { $('estadoPedidos').textContent = 'No existe un pedido con el folio ' + folio + '.'; return; }
    const mios = guardado.leer('misPedidos', []).filter((x) => x.folio !== folio);
    mios.unshift(resumen(p));
    guardado.escribir('misPedidos', mios.slice(0, 20));
    $('folioBuscar').value = '';
    pintarPedidos();
  } catch (e) {
    $('estadoPedidos').textContent = '⚠️ ' + e.message;
  }
});

// Mientras la pestaña está visible, se revisa el estado cada 20 s
setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) actualizarPedidos(); }, 20000);

// ------------------------------------------------------------------ notificación "pedido listo"
$('btnAvisos').addEventListener('click', async () => {
  if (!('Notification' in window)) {
    // En iPhone los avisos solo existen cuando la app ya está instalada en la pantalla de inicio (iOS 16.4+)
    $('estadoPedidos').textContent = /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'En iPhone primero instala la app (Compartir → "Agregar a inicio") y ábrela desde el ícono para activar los avisos.'
      : 'Este navegador no permite notificaciones.';
    return;
  }
  const permiso = await Notification.requestPermission();
  $('estadoPedidos').textContent = permiso === 'granted'
    ? '🔔 Listo: te avisaremos cuando tu pedido esté listo (con la app abierta o en segundo plano).'
    : 'No se activaron los avisos. Puedes revisar el estado aquí mismo.';
  pintarBotonAvisos();
});
function pintarBotonAvisos() {
  const ok = 'Notification' in window && Notification.permission === 'granted';
  $('btnAvisos').hidden = ok;
}
async function avisarListo(folio) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.ready;
  const texto = { body: `Tu pedido ${folio} está listo. Pasa a recogerlo al mostrador.`, icon: 'icons/icon-192.png', tag: folio, vibrate: [200, 100, 200] };
  if (reg) reg.showNotification('☕ ¡Pedido listo!', texto);
  else new Notification('☕ ¡Pedido listo!', texto);
}

// ------------------------------------------------------------------ instalación (PWA)
let eventoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();                        // se muestra nuestro propio botón
  eventoInstalar = e;
  $('btnInstalar').hidden = false;
});
// iPhone/iPad: Safari no tiene beforeinstallprompt; se instala con Compartir → "Agregar a inicio"
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const yaInstalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (esIOS && !yaInstalada) $('btnInstalar').hidden = false;

$('btnInstalar').addEventListener('click', async () => {
  if (esIOS && !eventoInstalar) {
    alert('Para instalar en iPhone:\n\n1. Abre esta página en Safari.\n2. Toca el botón Compartir (cuadro con flecha ⬆).\n3. Elige "Agregar a inicio" y luego "Agregar".\n\nLa app aparecerá en tu pantalla de inicio como cualquier otra.');
    return;
  }
  if (!eventoInstalar) return;
  eventoInstalar.prompt();
  await eventoInstalar.userChoice;
  eventoInstalar = null;
  $('btnInstalar').hidden = true;
});
window.addEventListener('appinstalled', () => { $('btnInstalar').hidden = true; });

// ------------------------------------------------------------------ Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // Versión nueva esperando: se ofrece actualizar
      const ofrecer = (sw) => {
        $('avisoVersion').hidden = false;
        $('btnActualizar').onclick = () => sw.postMessage('activar');
      };
      if (reg.waiting && navigator.serviceWorker.controller) ofrecer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nuevo = reg.installing;
        nuevo?.addEventListener('statechange', () => {
          if (nuevo.state === 'installed' && navigator.serviceWorker.controller) ofrecer(nuevo);
        });
      });
      let recargado = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!recargado) { recargado = true; location.reload(); }
      });
    } catch (e) {
      console.warn('No se pudo registrar el Service Worker', e);
    }
  });
}

// ------------------------------------------------------------------ inicio
guardarCarrito();
estadoRed();
pintarBotonAvisos();
mostrarVista();
cargarMenu();
