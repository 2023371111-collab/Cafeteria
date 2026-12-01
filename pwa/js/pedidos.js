/*
 * Pedidos: consulta por teléfono o por folio, comanda (ticket), estado en tiempo casi real
 * y aviso "pedido listo" con notificación del sistema.
 *   GET pedidos.php?telefono=4421234567   → los pedidos de ese teléfono
 *   GET pedidos.php?folio=CMD-7K3F9Q      → una comanda
 */
import { $, el, dinero, fecha, guardado, peticion, toast, REGEX_TELEFONO, normalizarFolio } from './nucleo.js';
import { abrirAvisos } from './avisos.js';

const ETIQUETA = { recibido: 'Recibido', listo: 'Listo para recoger', entregado: 'Entregado' };
let busqueda = guardado.leer('ultimaBusqueda', '');   // lo último que se consultó

// ------------------------------------------------------------------ pedidos de este dispositivo
/** Se guarda el pedido completo para poder mostrar su comanda y sus avisos sin internet. */
export function recordarPedido(p) {
  const mios = guardado.leer('misPedidos', []).filter((x) => x.folio !== p.folio);
  mios.unshift({ ...p, revisado: Date.now() });
  guardado.escribir('misPedidos', mios.slice(0, 20));
}

// ------------------------------------------------------------------ tarjetas
function tarjetaPedido(p) {
  const d = el('div', 'pedido');
  const cab = el('div', 'cab');
  const chip = el('span', 'chip ' + p.estado, ETIQUETA[p.estado] || p.estado);
  cab.append(el('span', 'folio', 'Pedido ' + p.folio), chip);
  d.append(cab, el('div', 'nota', `${p.cliente} · ${fecha(p.creado_en)}`));
  for (const r of p.items || []) {
    const f = el('div', 'fila');
    f.append(el('span', '', `${r.cantidad} × ${r.nombre}`), el('span', '', dinero(r.precio_unitario * r.cantidad)));
    d.append(f);
  }
  if (p.notas) d.append(el('div', 'nota', '📝 ' + p.notas));
  if (p.latitud != null) d.append(el('div', 'nota', '📍 Entrega en ' + (p.direccion || `${Number(p.latitud).toFixed(5)}, ${Number(p.longitud).toFixed(5)}`)));
  const tot = el('div', 'fila total-fila');
  tot.append(el('b', '', 'Total'), el('b', 'precio', dinero(p.total)));
  d.append(tot);
  const botones = el('div', 'fila-botones');
  const ver = el('button', 'btn-secundario', '🧾 Ver comanda');
  ver.onclick = () => mostrarComanda(p, '🧾 Comanda');
  const avisos = el('button', 'btn-secundario', '💬 Avisos con el barista');
  avisos.onclick = () => abrirAvisos({ folio: p.folio, telefono: p.telefono, cliente: p.cliente });
  botones.append(ver, avisos);
  d.append(botones);
  return d;
}

function pintar(lista, mensaje) {
  const cont = $('listaPedidos');
  cont.replaceChildren();
  $('estadoPedidos').textContent = mensaje;
  lista.forEach((p) => cont.append(tarjetaPedido(p)));
}

/** Sin búsqueda se muestran los pedidos hechos desde este dispositivo. */
function pintarMios(mensaje = '') {
  const mios = guardado.leer('misPedidos', []);
  pintar(mios, mensaje || (mios.length ? `${mios.length} pedido(s) hechos desde este dispositivo`
    : 'Aún no tienes pedidos en este dispositivo. Consulta por tu teléfono o por un folio.'));
}

// ------------------------------------------------------------------ consulta (teléfono o folio, como OrdersViewModel.consultar)
async function consultar(texto, silenciosa = false) {
  const esFolio = /[a-z]/i.test(texto);
  let ruta;
  if (esFolio) {
    const folio = normalizarFolio(texto);
    if (!folio) { $('estadoPedidos').textContent = 'El folio es como CMD-7K3F9Q.'; return; }
    ruta = 'pedidos.php?folio=' + encodeURIComponent(folio);
  } else {
    if (!REGEX_TELEFONO.test(texto)) { $('estadoPedidos').textContent = 'El teléfono debe tener 10 dígitos.'; return; }
    ruta = 'pedidos.php?telefono=' + encodeURIComponent(texto);
  }
  if (!silenciosa) $('estadoPedidos').textContent = 'Consultando…';
  try {
    const { json, desdeCache } = await peticion(ruta);
    const lista = json.pedidos || [];
    revisarListos(lista);
    lista.forEach((p) => { if (guardado.leer('misPedidos', []).some((m) => m.folio === p.folio)) recordarPedido(p); });
    pintar(lista, desdeCache ? '📴 Sin conexión: se muestra el último resultado guardado.'
      : lista.length ? `${lista.length} pedido(s)` : esFolio ? 'No existe un pedido con ese folio.' : 'No hay pedidos con ese teléfono.');
  } catch (e) {
    if (!silenciosa) $('estadoPedidos').textContent = '⚠️ ' + e.message;
  }
}

$('formConsulta').addEventListener('submit', (ev) => {
  ev.preventDefault();
  busqueda = $('consultaPedido').value.trim();
  guardado.escribir('ultimaBusqueda', busqueda);
  if (!busqueda) { pintarMios(); actualizarMios(); return; }
  consultar(busqueda);
});

/** Revisa el estado de los pedidos de este dispositivo que aún no se entregan. */
let revisando = false;
async function actualizarMios() {
  const pendientes = guardado.leer('misPedidos', []).filter((x) => x.estado !== 'entregado');
  if (!pendientes.length || revisando) return;
  revisando = true;
  let fallo = '';
  for (const p of pendientes) {
    try {
      const { json } = await peticion('pedidos.php?folio=' + encodeURIComponent(p.folio));
      const actual = (json.pedidos || [])[0];
      if (actual) { revisarListos([actual]); recordarPedido(actual); }
    } catch (e) { fallo = e.message; }
  }
  revisando = false;
  if (!busqueda && location.hash === '#pedidos') pintarMios(fallo ? '⚠️ ' + fallo + ' Se muestra el último estado conocido.' : '');
}

export function entrarPedidos() {
  $('consultaPedido').value = busqueda;
  if (busqueda) consultar(busqueda); else { pintarMios(); actualizarMios(); }
  pintarBotonAvisos();
}

// Mientras la app está visible se revisa el estado cada 20 s (en la app Android llega por FCM)
setInterval(() => {
  if (document.visibilityState !== 'visible' || !navigator.onLine) return;
  actualizarMios();
  if (busqueda && location.hash === '#pedidos') consultar(busqueda, true);
}, 20000);

// ------------------------------------------------------------------ notificación "pedido listo"
const avisados = new Set(guardado.leer('avisados', []));
function revisarListos(lista) {
  const mios = new Set(guardado.leer('misPedidos', []).map((p) => p.folio));
  for (const p of lista) {
    if (p.estado === 'listo' && mios.has(p.folio) && !avisados.has(p.folio)) {
      avisados.add(p.folio);
      guardado.escribir('avisados', [...avisados].slice(-50));
      avisarListo(p);
    }
  }
}

export async function pedirPermisoAvisos() {
  if (!('Notification' in window)) {
    // En iPhone los avisos solo existen cuando la app ya está instalada en la pantalla de inicio (iOS 16.4+)
    toast(/iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'En iPhone primero instala la app (Compartir → "Agregar a inicio") y ábrela desde el ícono para activar los avisos.'
      : 'Este navegador no permite notificaciones.', 5000);
    return false;
  }
  const permiso = await Notification.requestPermission();
  toast(permiso === 'granted' ? '🔔 Te avisaremos cuando tu pedido esté listo.' : 'No se activaron los avisos. Puedes revisar el estado en Pedidos.');
  pintarBotonAvisos();
  return permiso === 'granted';
}
$('btnAvisos').addEventListener('click', pedirPermisoAvisos);

function pintarBotonAvisos() {
  $('btnAvisos').hidden = 'Notification' in window && Notification.permission === 'granted';
}

async function avisarListo(p) {
  const mensaje = `${p.cliente}, tu pedido ${p.folio} ya está listo. Pasa al mostrador.`;
  toast('☕ ¡Tu pedido está listo! ' + p.folio, 6000);
  navigator.vibrate?.([0, 500, 200, 500]);             // mismo patrón que el reloj
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opciones = { body: mensaje, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: p.folio, vibrate: [0, 500, 200, 500] };
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification('¡Tu pedido está listo!', opciones);
  else new Notification('¡Tu pedido está listo!', opciones);
}

// ------------------------------------------------------------------ comanda
let comandaActual = null;

export function mostrarComanda(p, titulo) {
  comandaActual = p;
  $('tituloComanda').textContent = titulo;
  const c = $('comanda');
  c.replaceChildren();
  const linea = (clase, texto) => { const d = el('div', clase, texto); c.append(d); return d; };
  linea('titulo', '☕ CAFETERÍA MÓVIL');
  linea('titulo chico', 'Universidad Tecnológica de Querétaro');
  linea('titulo espaciado', 'C O M A N D A');
  linea('folio-grande', p.folio);
  linea('titulo chico', fecha(p.creado_en));
  c.append(el('hr'));
  linea('', 'Cliente:  ' + p.cliente);
  linea('', 'Teléfono: ' + p.telefono);
  linea('', p.latitud != null ? 'Entrega en el campus' : 'Para recoger en la cafetería');
  c.append(el('hr'));
  const enc = linea('fila chico', '');
  enc.append(el('span', '', 'CANT  PRODUCTO'), el('span', '', 'IMPORTE'));
  for (const r of p.items || []) {
    const f = linea('fila', '');
    f.append(el('span', '', `${r.cantidad}   ${r.nombre}`), el('span', '', dinero(r.precio_unitario * r.cantidad)));
    linea('chico sangria', `${dinero(r.precio_unitario)} c/u`);
  }
  if (p.notas) { c.append(el('hr')); linea('', '📝 ' + p.notas); }
  c.append(el('hr'));
  const t = linea('fila', '');
  t.append(el('b', '', 'TOTAL'), el('b', '', dinero(p.total)));
  const piezas = (p.items || []).reduce((s, r) => s + Number(r.cantidad), 0);
  linea('chico', `${piezas} pieza(s) · Estado: ${ETIQUETA[p.estado] || p.estado}`);
  linea('titulo chico', '¡Gracias por tu compra!');
  $('dlgComanda').showModal();
}

$('btnCerrarComanda').addEventListener('click', () => $('dlgComanda').close());
$('btnCompartirComanda').addEventListener('click', async () => {
  const p = comandaActual;
  if (!p) return;
  const texto = [`☕ CAFETERÍA MÓVIL · COMANDA ${p.folio}`, fecha(p.creado_en), `Cliente: ${p.cliente}`,
    ...(p.items || []).map((r) => `${r.cantidad} × ${r.nombre}  ${dinero(r.precio_unitario * r.cantidad)}`),
    `TOTAL: ${dinero(p.total)}`, `Estado: ${ETIQUETA[p.estado] || p.estado}`].join('\n');
  try {
    if (navigator.share) await navigator.share({ title: 'Comanda ' + p.folio, text: texto });
    else { await navigator.clipboard.writeText(texto); toast('📋 Comanda copiada'); }
  } catch { /* la persona canceló */ }
});
