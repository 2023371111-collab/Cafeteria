/*
 * Práctica 3: consulta de información web. Hace una petición GET a una URL preasignada de nuestro
 * servidor (info.php), procesa el JSON y lo muestra como campo/valor, con código HTTP, tiempo y tamaño.
 * Sin conexión o con una URL que no existe muestra la causa y el botón Reintentar.
 */
import { $, el, API, TIMEOUT_MS } from './nucleo.js';

const URL_PREASIGNADA = API + 'info.php';
let consultando = false;

/** Si la respuesta es un objeto JSON lo convierte en una lista legible; si no, regresa vacío. */
function procesarJson(cuerpo) {
  try {
    const json = JSON.parse(cuerpo);
    if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
    return Object.entries(json).map(([k, v]) => [k,
      v === null ? '—' : Array.isArray(v) ? `${v.length} elemento(s)` : typeof v === 'object' ? `${Object.keys(v).length} campo(s)` : String(v)]);
  } catch {
    return [];
  }
}

function causa(e) {
  if (e.name === 'AbortError') return 'Tiempo de espera agotado: el servidor no respondió.';
  if (!navigator.onLine) return 'Sin conexión a internet: no se encontró el servidor.';
  return 'No se pudo conectar con el servidor (URL incorrecta o el servidor no permite la consulta).';
}

function tarjetaError(texto) {
  const caja = el('div', 'tarjeta tarjeta-error centro');
  caja.append(el('div', 'grande', '📡'), el('b', '', 'No fue posible obtener la información.'), el('p', 'nota', texto));
  const r = el('button', 'btn-secundario', 'Reintentar');
  r.onclick = consultar;
  caja.append(r);
  return caja;
}

async function consultar() {
  if (consultando) return;
  const url = $('urlConsulta').value.trim();
  const res = $('resultadoConsulta');
  if (!/^https?:\/\/\S+$/i.test(url)) { res.replaceChildren(tarjetaError('La URL debe empezar con http:// o https://')); return; }
  consultando = true;
  $('btnConsultar').disabled = true;
  res.replaceChildren(el('p', 'estado centro cargando', 'Consultando…'));
  const inicio = performance.now();
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: control.signal, cache: 'no-store' });
    const cuerpo = await resp.text();
    const ms = Math.round(performance.now() - inicio);
    if (!resp.ok) { res.replaceChildren(tarjetaError(`El servidor respondió ${resp.status}`)); return; }
    const bytes = new TextEncoder().encode(cuerpo).length;
    const caja = el('div', 'tarjeta');
    caja.append(el('b', '', '✅ Respuesta recibida'), el('div', 'nota', `HTTP ${resp.status} · ${ms} ms · ${bytes} bytes`), el('hr'));
    const campos = procesarJson(cuerpo);
    if (!campos.length) caja.append(el('p', 'nota', 'La respuesta no es un objeto JSON; se muestra tal cual abajo.'));
    for (const [k, v] of campos) {
      const f = el('div', 'campo');
      f.append(el('span', 'nota', k), el('span', '', v));
      caja.append(f);
    }
    const ver = el('button', 'btn-link', 'Ver respuesta original');
    const pre = el('pre', 'json', (() => { try { return JSON.stringify(JSON.parse(cuerpo), null, 2); } catch { return cuerpo; } })());
    pre.hidden = true;
    ver.onclick = () => { pre.hidden = !pre.hidden; ver.textContent = pre.hidden ? 'Ver respuesta original' : 'Ocultar respuesta original'; };
    caja.append(ver, pre);
    res.replaceChildren(caja);
  } catch (e) {
    res.replaceChildren(tarjetaError(causa(e)));
  } finally {
    clearTimeout(reloj);
    consultando = false;
    $('btnConsultar').disabled = false;
  }
}

$('btnConsultar').addEventListener('click', consultar);
$('urlConsulta').addEventListener('input', () => { $('btnRestaurarUrl').hidden = $('urlConsulta').value === URL_PREASIGNADA; });
$('btnRestaurarUrl').addEventListener('click', () => { $('urlConsulta').value = URL_PREASIGNADA; $('btnRestaurarUrl').hidden = true; });

export function iniciarConsulta() { $('urlConsulta').value = URL_PREASIGNADA; }
