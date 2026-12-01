/*
 * Pestaña Barista (solo cuentas con rol "barista"; el servidor lo revisa con el token X-Sesion).
 *   GET  barista.php                          → pedidos por preparar (recibido y listo)
 *   POST barista.php {folio, estado}          → recibido → listo (avisa al cliente por FCM) → entregado
 *   GET  mensajes.php?cajones=1               → pila de cajones A, B, C y la lista de espera
 *   POST mensajes.php {accion:"liberar",letra}
 */
import { $, el, dinero, fecha, peticion, toast, confirmar } from './nucleo.js';
import { sesion } from './sesion.js';
import { abrirAvisos } from './avisos.js';

const SIGUIENTE = { recibido: ['listo', '🔔 Pedido listo'], listo: ['entregado', '✅ Marcar entregado'] };
let sub = 'baristaPedidos';
let relojPedidos = null, relojCajones = null;
const cab = () => ({ 'X-Sesion': sesion()?.token || '' });

// ------------------------------------------------------------------ pedidos
async function cargarPedidos(silencioso = false) {
  if (!silencioso) $('estadoBarista').textContent = 'Cargando…';
  try {
    const { json } = await peticion('barista.php', { headers: cab() });
    pintarPedidos(json.pedidos || []);
    $('estadoBarista').textContent = `${json.total} pedido(s) pendiente(s) · ${new Date().toLocaleTimeString('es-MX')}`;
  } catch (e) {
    $('estadoBarista').textContent = '⚠️ ' + e.message;
  }
}

function pintarPedidos(lista) {
  const cont = $('listaBarista');
  cont.replaceChildren();
  if (!lista.length) cont.append(el('p', 'estado centro', '☕ No hay pedidos por preparar.'));
  for (const p of lista) {
    const d = el('div', 'pedido' + (p.estado === 'listo' ? ' listo' : ''));
    const c = el('div', 'cab');
    c.append(el('span', 'folio', p.folio), el('span', 'chip ' + p.estado, p.estado === 'listo' ? 'Listo' : 'Por preparar'));
    d.append(c, el('div', 'nota', `${p.cliente} · ${fecha(p.creado_en)} · ${Number(p.avisable) ? '🔔 con aviso' : '🔕 sin aviso'}`));
    for (const r of p.items || []) d.append(el('div', '', `${r.cantidad} × ${r.nombre}`));
    if (p.notas) d.append(el('div', 'nota', '📝 ' + p.notas));
    if (p.latitud != null) d.append(el('div', 'nota', '📍 ' + (p.direccion || `${p.latitud}, ${p.longitud}`)));
    d.append(el('div', 'nota', 'Total ' + dinero(p.total)));
    const [estado, texto] = SIGUIENTE[p.estado] || [];
    if (estado) {
      const b = el('button', p.estado === 'recibido' ? 'btn-principal' : 'btn-secundario ancho', texto);
      b.onclick = () => cambiarEstado(p, estado, b);
      d.append(b);
    }
    cont.append(d);
  }
}

async function cambiarEstado(p, estado, boton) {
  boton.disabled = true;
  try {
    const { json } = await peticion('barista.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', ...cab() },
      body: JSON.stringify({ folio: p.folio, estado })
    });
    if (estado === 'listo') {
      toast(json.notificacion === 'enviada' ? `🔔 Aviso enviado a ${p.cliente} (${p.folio})`
        : `Pedido ${p.folio} listo. ${json.notificacion || ''}`, 4500);
    } else toast(`✅ ${p.folio} entregado`);
    cargarPedidos(true);
  } catch (e) {
    toast('⚠️ ' + e.message, 4500);
    boton.disabled = false;
    cargarPedidos(true);
  }
}
$('btnRecargarBarista').addEventListener('click', () => cargarPedidos());

// ------------------------------------------------------------------ cajones
async function cargarCajones(silencioso = false) {
  if (!silencioso) $('estadoCajones').textContent = 'Cargando…';
  try {
    const { json } = await peticion('mensajes.php?cajones=1', { headers: cab() });
    pintarCajones(json);
    $('estadoCajones').textContent = '';
  } catch (e) {
    $('estadoCajones').textContent = '⚠️ ' + e.message;
  }
}

function pintarCajones({ cajones = [], espera = [] }) {
  const cont = $('listaCajones');
  cont.replaceChildren();
  for (const c of cajones) {
    const d = el('div', 'cajon' + (c.libre ? ' libre' : ''));
    d.append(el('div', 'letra', c.letra));
    const info = el('div', 'info');
    if (c.libre) info.append(el('span', 'nota', 'Libre'));
    else {
      info.append(el('b', '', `${c.folio} · ${c.cliente}`),
        el('div', 'nota', `${c.total_mensajes} aviso(s) · se libera en ${c.minutos_restantes} min sin avisos`));
      if (c.ultimo_mensaje) info.append(el('div', 'nota', '“' + c.ultimo_mensaje + '”'));
      const botones = el('div', 'fila-botones izq');
      const abrir = el('button', 'btn-principal btn-chico', '💬 Abrir');
      abrir.onclick = () => abrirAvisos({ folio: c.folio, cliente: c.cliente, comoBarista: true });
      const liberar = el('button', 'btn-secundario btn-chico', '🔓 Liberar cajón');
      liberar.onclick = async () => {
        if (!await confirmar(`¿Liberar el cajón ${c.letra}?`, 'El cajón queda libre para otro pedido. Los avisos se conservan como historial.', 'Liberar')) return;
        try {
          const { json } = await peticion('mensajes.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', ...cab() },
            body: JSON.stringify({ accion: 'liberar', letra: c.letra })
          });
          toast('🔓 ' + json.message);
          pintarCajones(json);
        } catch (e) { toast('⚠️ ' + e.message); }
      };
      botones.append(abrir, liberar);
      info.append(botones);
    }
    d.append(info);
    cont.append(d);
  }
  $('cuentaEspera').textContent = espera.length;
  const lista = $('listaEspera');
  lista.replaceChildren();
  if (!espera.length) lista.textContent = 'Nadie esperando.';
  espera.forEach((p, i) => lista.append(el('div', '', `${i + 1}. ${p.folio} · ${p.cliente} · desde ${fecha(p.desde)}`)));
}
$('btnRecargarCajones').addEventListener('click', () => cargarCajones());

// ------------------------------------------------------------------ subpestañas y refresco automático
document.querySelectorAll('#barista .subtab').forEach((b) => b.addEventListener('click', () => {
  sub = b.dataset.sub;
  document.querySelectorAll('#barista .subtab').forEach((x) => x.classList.toggle('activa', x === b));
  $('baristaPedidos').hidden = sub !== 'baristaPedidos';
  $('baristaCajones').hidden = sub !== 'baristaCajones';
  entrarBarista();
}));

export function entrarBarista() {
  salirBarista();
  if (sub === 'baristaPedidos') {
    cargarPedidos();
    relojPedidos = setInterval(() => { if (document.visibilityState === 'visible') cargarPedidos(true); }, 15000);
  } else {
    cargarCajones();
    relojCajones = setInterval(() => { if (document.visibilityState === 'visible') cargarCajones(true); }, 5000);
  }
}

export function salirBarista() {
  clearInterval(relojPedidos); clearInterval(relojCajones);
  relojPedidos = relojCajones = null;
}
