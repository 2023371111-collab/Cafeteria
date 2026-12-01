/*
 * Núcleo compartido de la PWA: configuración, red con reintentos, guardado local y utilidades.
 * Usa la MISMA API que la app Android (PHP + MySQL en devnationqro.com).
 * Para probar con el servidor local de Docker: abrir con ?api=http://localhost:8080/api/
 */

export const API = (() => {
  const param = new URLSearchParams(location.search).get('api');
  try {
    if (param) sessionStorage.setItem('api', param);
    return sessionStorage.getItem('api') || 'https://devnationqro.com/cafeteria-api/api/';
  } catch {
    return param || 'https://devnationqro.com/cafeteria-api/api/';
  }
})();
export const TIMEOUT_MS = 8000;       // igual que ApiConfig.TIMEOUT_MS de la app
export const INTENTOS = 3;            // igual que PoliticaReintentos

export const $ = (id) => document.getElementById(id);
export const dinero = (n) => '$' + Number(n).toFixed(2);

/** Crea un elemento con clase y texto (textContent: nunca se inserta HTML que venga del servidor). */
export function el(tag, clase = '', texto = '') {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto !== '' && texto != null) e.textContent = texto;
  return e;
}

/** "2026-12-01 13:45:10" o Date → "01/12/2026 13:45" */
export function fecha(valor) {
  if (!valor) return '';
  const d = valor instanceof Date ? valor : new Date(String(valor).replace(' ', 'T'));
  if (isNaN(d)) return String(valor);
  const dos = (n) => String(n).padStart(2, '0');
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
export const hora = (d) => (d ? d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '');

// localStorage puede fallar (modo privado): la app sigue funcionando sin guardar
export const guardado = {
  leer(clave, porOmision) {
    try { const v = localStorage.getItem(clave); return v ? JSON.parse(v) : porOmision; } catch { return porOmision; }
  },
  escribir(clave, valor) { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin espacio */ } },
  borrar(clave) { try { localStorage.removeItem(clave); } catch { /* nada */ } }
};

// ------------------------------------------------------------------ red
export class ErrorApi extends Error {
  constructor(mensaje, reintentable = false, status = 0) { super(mensaje); this.reintentable = reintentable; this.status = status; }
}

/** Si el servidor dice que la sesión ya no sirve (401 en barista.php / mensajes.php), main.js cierra la sesión. */
let alSesionVencida = () => {};
export function cuandoVenzaSesion(fn) { alSesionVencida = fn; }

/** Petición con tiempo límite. Traduce cada falla a un mensaje claro (como OrderRepository). */
export async function peticion(ruta, opciones = {}) {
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
    if (resp.status === 401 && opciones.headers?.['X-Sesion']) {
      alSesionVencida();
      throw new ErrorApi('Tu sesión expiró. Vuelve a iniciar sesión.', false, 401);
    }
    const temporal = resp.status === 408 || resp.status === 429 || resp.status >= 500;
    throw new ErrorApi(json?.message || `Error del servidor (${resp.status}). Intenta más tarde.`, temporal, resp.status);
  }
  if (!json) throw new ErrorApi('La respuesta del servidor no es válida.');
  if (json.error) throw new ErrorApi(json.message || 'No se pudo completar la operación.');
  return { json, desdeCache: resp.headers.get('X-Desde-Cache') === '1' };
}

/** Reintento con espera progresiva (0.5 s, 1 s…) ± 25 %, solo para fallas temporales. */
export async function conReintentos(bloque, alReintentar) {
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

// ------------------------------------------------------------------ mensaje corto (Snackbar)
let relojToast;
export function toast(texto, ms = 3000) {
  const t = $('toast');
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(relojToast);
  relojToast = setTimeout(() => { t.hidden = true; }, ms);
}

/** Ventana de confirmación propia (no bloquea como confirm()). */
export function confirmar(titulo, texto, aceptar = 'Aceptar', peligro = false) {
  return new Promise((resolver) => {
    const d = el('dialog', 'dlg-confirmar');
    d.append(el('h3', '', titulo), el('p', 'nota', texto));
    const fila = el('div', 'fila-botones');
    const no = el('button', 'btn-secundario', 'Cancelar');
    const si = el('button', peligro ? 'btn-principal peligro' : 'btn-principal', aceptar);
    fila.append(no, si);
    d.append(fila);
    document.body.append(d);
    const cerrar = (v) => { d.close(); d.remove(); resolver(v); };
    no.onclick = () => cerrar(false);
    si.onclick = () => cerrar(true);
    d.addEventListener('cancel', () => cerrar(false));
    d.showModal();
  });
}

/** Nombre corto del dispositivo, como Build.MODEL en Android: "Chrome · Android (PWA)". */
export function nombreDispositivo() {
  const ua = navigator.userAgent;
  const nav = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const so = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Web';
  const instalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return `${nav} · ${so}${instalada ? ' (PWA)' : ''}`;
}

// ------------------------------------------------------------------ validaciones (mismas reglas que la app)
export const REGEX_NOMBRE = /^[\p{L} .'-]{3,60}$/u;
export const REGEX_TELEFONO = /^\d{10}$/;

/** ValidadorPedido.nombre: null si está bien. */
export function errorNombre(nombre) {
  const n = nombre.trim();
  if (!n) return 'Escribe tu nombre';
  if (n.length < 3) return 'Mínimo 3 letras';
  if (!REGEX_NOMBRE.test(n)) return 'Solo letras y espacios (máximo 60)';
  return '';
}

/** "cmd7k3f9q", "7K3F9Q" o "CMD-7K3F9Q" → "CMD-7K3F9Q" (normalizarFolio). '' si no tiene 6 caracteres. */
export function normalizarFolio(texto) {
  const limpio = String(texto).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^CMD/, '');
  return limpio.length === 6 ? 'CMD-' + limpio : '';
}
