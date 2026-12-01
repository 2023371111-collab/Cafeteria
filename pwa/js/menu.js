/*
 * Menú (buscador en tiempo real), carrito guardado en el dispositivo y envío del pedido.
 *   GET  productos.php   → menú (el Service Worker guarda una copia para usarla sin internet)
 *   POST pedidos.php     → crear pedido con Idempotency-Key (un reintento nunca duplica el pedido)
 */
import { $, el, dinero, guardado, peticion, conReintentos, INTENTOS, errorNombre, REGEX_TELEFONO, confirmar } from './nucleo.js';
import { mostrarComanda, recordarPedido, pedirPermisoAvisos } from './pedidos.js';

const MAX_CANTIDAD = 20, MAX_RENGLONES = 20;

// ------------------------------------------------------------------ menú
let productos = [];
let relojBusqueda;

export async function cargarMenu() {
  pintarEsqueleto();
  $('estadoMenu').textContent = 'Cargando menú…';
  try {
    const { json, desdeCache } = await conReintentos(() => peticion('productos.php'),
      (n) => { $('estadoMenu').textContent = `Reintentando (${n} de ${INTENTOS})…`; });
    productos = (json.productos || []).map((p) => ({
      id: Number(p.id), nombre: p.nombre, descripcion: p.descripcion || '', precio: Number(p.precio)
    }));
    pintarMenu();
    if (desdeCache) $('estadoMenu').textContent = `📴 Menú guardado en este dispositivo (${productos.length} productos). Los precios pueden cambiar.`;
  } catch (e) {
    pintarError(e.message);
  }
}

/** Tarjetas grises mientras llega la respuesta (skeleton screens, igual que la app). */
function pintarEsqueleto() {
  const lista = $('listaProductos');
  lista.replaceChildren();
  for (let i = 0; i < 6; i++) lista.append(el('div', 'producto esqueleto'));
}

function pintarError(mensaje) {
  const lista = $('listaProductos');
  lista.replaceChildren();
  $('estadoMenu').textContent = '';
  const caja = el('div', 'vacio');
  caja.append(el('div', 'grande', '📡'), el('b', '', 'No se pudieron cargar los productos'), el('p', 'nota', mensaje));
  const b = el('button', 'btn-principal btn-chico', 'Reintentar');
  b.onclick = cargarMenu;
  caja.append(b);
  lista.append(caja);
}

function pintarMenu() {
  const filtro = $('buscar').value.trim().toLowerCase();
  const lista = $('listaProductos');
  lista.replaceChildren();
  const visibles = productos.filter((p) => (p.nombre + ' ' + p.descripcion).toLowerCase().includes(filtro));
  $('estadoMenu').textContent = `${visibles.length} producto(s)`;
  if (productos.length && !visibles.length) {
    const caja = el('div', 'vacio');
    caja.append(el('div', 'grande', '🔍'), el('b', '', 'Sin resultados'), el('p', 'nota', `No encontramos productos para "${filtro}".`));
    lista.append(caja);
    return;
  }
  for (const p of visibles) {
    const t = el('article', 'producto');
    t.append(el('div', 'foto', '☕'), el('div', 'nombre', p.nombre), el('div', 'desc', p.descripcion));
    const pie = el('div', 'pie');
    const b = el('button', 'btn-secundario', 'Agregar');
    b.addEventListener('click', () => {
      agregar(p);
      b.textContent = '✓ Agregado';
      setTimeout(() => { b.textContent = 'Agregar'; }, 900);
    });
    pie.append(el('span', 'precio', dinero(p.precio)), b);
    t.append(pie);
    lista.append(t);
  }
}
// Espera 300 ms después de la última tecla (debounce, como ProductsViewModel)
$('buscar').addEventListener('input', () => { clearTimeout(relojBusqueda); relojBusqueda = setTimeout(pintarMenu, 300); });

// ------------------------------------------------------------------ carrito (se conserva al cerrar la app)
let carrito = guardado.leer('carrito', []);
if (!Array.isArray(carrito)) carrito = [];       // dato dañado: se descarta sin cerrar la app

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
    const fila = el('div', 'renglon');
    const info = el('div', 'info');
    info.append(el('b', '', r.nombre), el('span', 'nota', `${dinero(r.precio)} c/u · subtotal ${dinero(r.precio * r.cantidad)}`));
    const cant = el('div', 'cantidad');
    const menos = el('button', '', '−'); menos.setAttribute('aria-label', 'Quitar uno');
    const mas = el('button', '', '+'); mas.setAttribute('aria-label', 'Agregar uno');
    cant.append(menos, el('span', '', String(r.cantidad)), mas);
    menos.addEventListener('click', () => { r.cantidad--; carrito = carrito.filter((x) => x.cantidad > 0); guardarCarrito(); });
    mas.addEventListener('click', () => { r.cantidad = Math.min(MAX_CANTIDAD, r.cantidad + 1); guardarCarrito(); });
    fila.append(info, cant);
    cont.append(fila);
  }
  const vacio = carrito.length === 0;
  $('carritoVacio').hidden = !vacio;
  $('formPedido').hidden = vacio;
  $('btnVaciar').hidden = vacio;
  $('totalCarrito').textContent = dinero(carrito.reduce((s, r) => s + r.precio * r.cantidad, 0));
  validarFormulario(false);
}

$('btnVaciar').addEventListener('click', async () => {
  if (await confirmar('¿Vaciar el carrito?', 'Se quitarán todos los productos.', 'Vaciar', true)) { carrito = []; guardarCarrito(); }
});

// ------------------------------------------------------------------ validación (mismas reglas que ValidadorPedido.kt)
function errores() {
  const tel = $('telefono').value;
  return {
    nombre: errorNombre($('nombre').value),
    telefono: !tel.trim() ? 'Escribe tu teléfono' : !REGEX_TELEFONO.test(tel) ? 'Debe tener 10 dígitos' : ''
  };
}

/** mostrar=false solo actualiza el botón; los mensajes aparecen cuando el campo ya se tocó. */
export function validarFormulario(mostrar = true) {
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
  if (!enviando) $('btnEnviar').textContent = navigator.onLine ? '☁️ Enviar pedido' : 'Sin conexión: no se puede enviar';
  return !e.nombre && !e.telefono;
}
for (const campo of ['nombre', 'telefono']) {
  $(campo).addEventListener('input', () => { $(campo).dataset.tocado = '1'; validarFormulario(false); });
  $(campo).addEventListener('blur', () => { $(campo).dataset.tocado = '1'; validarFormulario(false); });
}
$('telefono').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 10); });
$('notas').addEventListener('input', () => { $('cuentaNotas').textContent = $('notas').value.length; });

/** Datos del cliente recordados para el siguiente pedido (si no hay, el nombre de la sesión). */
export function rellenarCliente(nombreSesion) {
  const cliente = guardado.leer('cliente', {});
  $('nombre').value = cliente.nombre || nombreSesion || '';
  $('telefono').value = cliente.telefono || '';
  $('chkAvisar').checked = 'Notification' in window && Notification.permission === 'granted';
  validarFormulario(false);
}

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
      ? 'Sin permiso de ubicación. Tu pedido se envía igual; escribe tu salón en las notas o actívalo en la configuración del navegador.'
      : 'No se pudo obtener la ubicación. Puedes enviar el pedido sin ella.';
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});

// El permiso de notificaciones se pide al marcar la casilla (como la app lo pide al enviar)
$('chkAvisar').addEventListener('change', async (ev) => {
  if (ev.target.checked) ev.target.checked = await pedirPermisoAvisos();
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
    recordarPedido(pedido);
    carrito = []; guardarCarrito();
    ubicacion = null; $('estadoUbicacion').textContent = ''; $('btnUbicacion').textContent = '📍 Usar mi ubicación';
    $('notas').value = ''; $('cuentaNotas').textContent = '0';
    mostrarComanda(pedido, '✅ ¡Pedido enviado! Esta es tu comanda');
  } catch (e) {
    // Se conservan carrito, datos y clave: al reintentar no se duplica
    $('errPedido').textContent = '⚠️ ' + e.message + ' Tu pedido NO se confirmó; puedes intentarlo de nuevo.';
  } finally {
    boton.dataset.enviando = '0';
    validarFormulario(false);
  }
});

export function iniciarCarrito() { guardarCarrito(); }
