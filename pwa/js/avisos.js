/*
 * Práctica 6: avisos breves entre el cliente (Dispositivo A) y el barista (Dispositivo B),
 * siempre ligados a un pedido y organizados en 3 cajones reciclables (A, B y C).
 *   Cliente: GET/POST mensajes.php con folio + teléfono (demuestra que es su pedido)
 *   Barista: GET/POST mensajes.php con el encabezado X-Sesion
 * Cada dispositivo consulta los avisos nuevos cada 3 s.
 */
import { $, el, peticion, toast, nombreDispositivo, guardado } from './nucleo.js';
import { sesion, esBarista } from './sesion.js';

const RAPIDAS = {
  cliente: ['¿Ya está mi pedido?', 'Voy en camino', 'Ya llegué al mostrador', '¿Pueden agregar algo más?'],
  barista: ['Ya lo estamos preparando', 'Tu pedido está listo', 'Faltan 5 minutos', 'No hay un ingrediente']
};

let actual = null;        // { folio, telefono, cliente, comoBarista }
let emisor = 'cliente';
let mensajes = [];
let datos = null;
let reloj = null;
let enviando = false;

const claveLimpio = () => 'avisosLimpios:' + actual.folio;

function cabeceras() {
  return emisor === 'barista' ? { 'X-Sesion': sesion()?.token || '' } : {};
}

function ruta(desde = 0) {
  if (emisor === 'barista') return `mensajes.php?folio=${encodeURIComponent(actual.folio)}&desde=${desde}`;
  return `mensajes.php?folio=${encodeURIComponent(actual.folio)}&telefono=${encodeURIComponent(actual.telefono)}&desde=${desde}`;
}

export function abrirAvisos(pedido) {
  actual = pedido;
  emisor = pedido.comoBarista ? 'barista' : 'cliente';
  mensajes = []; datos = null;
  $('avisosFolio').textContent = pedido.folio;
  $('avisosLista').replaceChildren(el('p', 'estado centro', 'Cargando avisos…'));
  $('avisosEstado').textContent = '';
  $('avisoTexto').value = '';
  pintarEmisor();
  $('dlgAvisos').showModal();
  cargar(true);
  clearInterval(reloj);
  reloj = setInterval(() => { if (document.visibilityState === 'visible') cargar(false); }, 3000);
}

function cerrar() {
  clearInterval(reloj);
  reloj = null;
  $('dlgAvisos').close();
}
$('btnCerrarAvisos').addEventListener('click', cerrar);
$('dlgAvisos').addEventListener('close', () => { clearInterval(reloj); reloj = null; });

async function cargar(completo) {
  try {
    const desde = completo || !mensajes.length ? 0 : mensajes[mensajes.length - 1].id;
    const { json } = await peticion(ruta(desde), { headers: cabeceras() });
    datos = json;
    if (desde === 0) mensajes = json.mensajes || [];
    else mensajes.push(...(json.mensajes || []).filter((m) => !mensajes.some((x) => x.id === m.id)));
    $('avisosEstado').textContent = json.pedido?.estado === 'entregado'
      ? '✅ Pedido entregado: ya no admite avisos nuevos. El historial sigue visible.' : '';
    pintar();
  } catch (e) {
    $('avisosEstado').textContent = '⚠️ ' + e.message;
    if (!mensajes.length) $('avisosLista').replaceChildren(el('p', 'estado centro', 'No se pudieron cargar los avisos.'));
  }
}

function pintarEmisor() {
  $('emisorCliente').classList.toggle('activa', emisor === 'cliente');
  $('emisorBarista').classList.toggle('activa', emisor === 'barista');
  // Solo una cuenta de barista puede enviar como barista (el servidor también lo revisa)
  $('emisorBarista').disabled = !esBarista();
  $('emisorCliente').disabled = !actual?.telefono;
  $('avisoTexto').placeholder = emisor === 'barista' ? 'Escribe un aviso como Barista…' : 'Escribe un aviso como Cliente…';
  const r = $('avisosRapidas');
  r.replaceChildren();
  for (const t of RAPIDAS[emisor]) {
    const b = el('button', 'chip-rapida', t);
    b.type = 'button';
    b.onclick = () => { $('avisoTexto').value = t; validar(); };
    r.append(b);
  }
  validar();
}
$('emisorCliente').addEventListener('click', () => { emisor = 'cliente'; pintarEmisor(); cargar(true); });
$('emisorBarista').addEventListener('click', () => { emisor = 'barista'; pintarEmisor(); cargar(true); });

function pintar() {
  const p = datos?.pedido;
  const cajon = datos?.cajon ? `Cajón ${datos.cajon}` : datos?.espera ? `En espera, posición ${datos.espera}` : 'sin cajón (se asigna con el primer aviso)';
  const disp = $('avisosDispositivos');
  disp.replaceChildren(
    el('div', '', `📱 Dispositivo A · Cliente: ${p?.cliente || actual.cliente || ''} (${actual.folio})`),
    el('div', '', `☕ Dispositivo B · Barista: ${cajon}`)
  );
  const limpioDesde = guardado.leer(claveLimpio(), 0);
  const visibles = mensajes.filter((m) => m.id > limpioDesde);
  const cuenta = (quien) => mensajes.filter((m) => m.emisor === quien).length;
  $('avisosContador').textContent = `Enviados — 📱 Cliente: ${cuenta('cliente')} · ☕ Barista: ${cuenta('barista')} · este dispositivo: ${nombreDispositivo()}`;
  const lista = $('avisosLista');
  const abajo = lista.scrollTop + lista.clientHeight >= lista.scrollHeight - 30;
  lista.replaceChildren();
  if (!visibles.length) lista.append(el('p', 'estado centro', mensajes.length ? 'Historial limpio en este dispositivo.' : 'Aún no hay avisos de este pedido.'));
  for (const m of visibles) {
    const propio = m.emisor === emisor;
    const b = el('div', 'burbuja ' + (propio ? 'propia' : 'ajena'));
    b.append(el('div', 'quien', m.emisor === 'barista' ? '☕ Barista' : '📱 Cliente'), el('div', '', m.texto),
      el('div', 'cuando', `${String(m.creado_en).slice(11, 16)}${m.cajon ? ' · cajón ' + m.cajon : ''}`));
    lista.append(b);
  }
  if (abajo) lista.scrollTop = lista.scrollHeight;
  validar();
}

/** El botón Enviar solo se activa con texto real (sin contar espacios) y hasta 100 caracteres. */
function validar() {
  const t = $('avisoTexto').value;
  const entregado = datos?.pedido?.estado === 'entregado';
  const puede = emisor === 'cliente' ? !!actual?.telefono : esBarista();
  $('btnEnviarAviso').disabled = enviando || !t.trim() || t.trim().length > 100 || entregado || !puede;
}
$('avisoTexto').addEventListener('input', validar);

$('formAviso').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const texto = $('avisoTexto').value.trim();
  if (!texto) return;
  enviando = true; validar();
  const cuerpo = { folio: actual.folio, emisor, texto };
  if (emisor === 'cliente') cuerpo.telefono = actual.telefono;
  try {
    const { json } = await peticion('mensajes.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', ...cabeceras() }, body: JSON.stringify(cuerpo)
    });
    datos = json;
    mensajes = json.mensajes || mensajes;
    $('avisoTexto').value = '';
    toast(json.cajon ? `✅ Aviso enviado (cajón ${json.cajon})` : json.espera ? `✅ Aviso enviado · en espera, posición ${json.espera}` : '✅ Aviso enviado');
    pintar();
    $('avisosLista').scrollTop = $('avisosLista').scrollHeight;
  } catch (e) {
    // El texto se conserva para reintentar
    toast('⚠️ ' + e.message, 4000);
  } finally {
    enviando = false; validar();
  }
});

$('btnLimpiarAvisos').addEventListener('click', () => {
  // Solo oculta el historial en este dispositivo: en la base de datos los avisos se conservan
  guardado.escribir(claveLimpio(), mensajes.length ? mensajes[mensajes.length - 1].id : 0);
  pintar();
  toast('🧹 Historial limpio en este dispositivo');
});
