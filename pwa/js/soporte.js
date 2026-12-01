/*
 * Módulo "Soporte" (prácticas 7 y 9) en la PWA, con el MISMO proyecto de Firebase que la app Android:
 * las cuentas están en Firebase Authentication y los reportes, perfiles, invitaciones y mensajes en
 * Cloud Firestore. Por eso un reporte creado aquí aparece al instante en el teléfono y viceversa.
 * Las reglas de Firestore (firebase/firestore.rules) aplican igual: roles, dueño, versión y campos.
 * El SDK de Firebase se carga solo al abrir esta pestaña, para que el resto de la app sea ligera.
 * Para probar con los emuladores locales: abrir con ?fbemu=localhost
 */
import { $, el, toast, confirmar, nombreDispositivo, guardado, fecha, hora } from './nucleo.js';
import { FIREBASE_CONFIG } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const ROLES = {
  admin: { etiqueta: 'Administrador', icono: '🛡️' },
  agente: { etiqueta: 'Agente de atención', icono: '🎧' },
  usuario: { etiqueta: 'Usuario', icono: '👤' }
};
const TIPOS = ['Falla en pedido', 'Acceso perdido', 'Cobro incorrecto', 'Falla de la app', 'Otro'];
const ESTADOS = ['Pendiente', 'En proceso', 'Resuelta'];
const PRIORIDADES = ['Baja', 'Media', 'Alta', 'Crítica'];
const REGEX_ID = /^[A-Z0-9_-]{3,20}$/;
const MAX_ARCHIVO = 700 * 1024;
const MINUTOS_LATIDO_VENCIDO = 2;
const DISPOSITIVO = nombreDispositivo();

let fb = null;                // funciones del SDK y las instancias auth / db
let perfil = null;            // { uid, nombre, correo, rol, dispositivo, conectado, ultimaConexion }
let subvista = 'reportes';
let incidencias = [];
let cuentas = [];             // solo personal: todas las cuentas
const bajas = [];             // funciones para dejar de escuchar
let relojLatido = null;
let iniciado = false;
let nombreRegistro = '';      // nombre escrito en "Crear cuenta", para el perfil nuevo
const raiz = () => $('soporteContenido');

// ------------------------------------------------------------------ Firebase
async function cargarFirebase() {
  if (fb) return fb;
  const [appM, authM, fsM] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
  ]);
  const app = appM.initializeApp(FIREBASE_CONFIG);
  const auth = authM.getAuth(app);
  const db = fsM.getFirestore(app);
  const emu = new URLSearchParams(location.search).get('fbemu') || sessionStorage.getItem('fbemu');
  if (emu) {
    sessionStorage.setItem('fbemu', emu);
    authM.connectAuthEmulator(auth, `http://${emu}:9099`, { disableWarnings: true });
    fsM.connectFirestoreEmulator(db, emu, 8085);
  }
  fb = { ...authM, ...fsM, auth, db, emulador: emu };
  return fb;
}
const ref = (...ruta) => fb.doc(fb.db, ...ruta);

/** Traduce errores de Firestore: distingue la falta de red de una negación por reglas. */
function traducir(e) {
  const c = e?.code || '';
  if (c.includes('permission-denied')) return '🔒 Firestore rechazó la operación: no tienes permiso (PERMISSION_DENIED).';
  if (c.includes('unavailable')) return '📡 Sin conexión con Firestore: la operación NO se confirmó (UNAVAILABLE).';
  if (c.includes('unauthenticated')) return '🔒 Debes iniciar sesión (UNAUTHENTICATED).';
  if (c.includes('failed-precondition')) return '⚠️ Falta configurar Firestore o un índice (FAILED_PRECONDITION).';
  if (c.includes('not-found')) return 'El documento no existe (NOT_FOUND).';
  return e?.mensaje || e?.message || 'Ocurrió un error inesperado.';
}

/** Mensajes genéricos de login: no dicen si el correo existe o la contraseña falló. */
function traducirAuth(e) {
  const c = e?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'Correo o contraseña incorrectos.';
  if (c.includes('invalid-email')) return 'El correo no es válido.';
  if (c.includes('email-already-in-use')) return 'Ya existe una cuenta con ese correo.';
  if (c.includes('weak-password')) return 'La contraseña es muy débil (mínimo 6 caracteres).';
  if (c.includes('network-request-failed')) return '📡 Sin conexión a internet.';
  if (c.includes('too-many-requests')) return 'Demasiados intentos. Espera un momento.';
  if (c.includes('operation-not-allowed')) return 'Falta habilitar Correo/Contraseña en Firebase Authentication.';
  return 'No fue posible iniciar sesión.';
}

const enLinea = (p) => !!p && p.conectado && p.ultimaConexion && Date.now() - p.ultimaConexion.getTime() < MINUTOS_LATIDO_VENCIDO * 60000;
const esPersonal = () => perfil?.rol === 'admin' || perfil?.rol === 'agente';

function perfilDe(snap) {
  const d = snap.data({ serverTimestamps: 'estimate' }) || {};
  return {
    uid: snap.id, nombre: d.nombre || '', correo: d.correo || '', rol: ROLES[d.rol] ? d.rol : 'usuario',
    dispositivo: d.dispositivo || '', conectado: !!d.conectado, ultimaConexion: d.ultimaConexion?.toDate?.() || null
  };
}

function incidenciaDe(snap) {
  const d = snap.data({ serverTimestamps: 'estimate' }) || {};
  return {
    id: snap.id, titulo: d.titulo || '', tipo: d.tipo || '', equipo: d.equipo || '', descripcion: d.descripcion || '',
    estado: d.estado || '', prioridad: d.prioridad || '', dirigidoA: d.dirigidoA || 'soporte',
    creadoPor: d.creadoPor || '', creadoPorNombre: d.creadoPorNombre || '',
    asignadoA: d.asignadoA ?? null, asignadoNombre: d.asignadoNombre ?? null, activo: d.activo !== false,
    version: Number(d.version || 0), creadoEn: d.creadoEn?.toDate?.() || null, actualizadoEn: d.actualizadoEn?.toDate?.() || null,
    actualizadoPor: d.actualizadoPor || null, actualizadoPorNombre: d.actualizadoPorNombre || null,
    pendiente: snap.metadata.hasPendingWrites
  };
}

// ------------------------------------------------------------------ entrada a la pestaña
export async function entrarSoporte() {
  if (iniciado) { if (perfil) latido(true); return; }
  raiz().replaceChildren(el('p', 'estado centro', 'Cargando Soporte (Firebase)…'));
  try {
    await cargarFirebase();
  } catch {
    const caja = el('div', 'vacio');
    caja.append(el('div', 'grande', '📡'), el('b', '', 'Soporte necesita internet'),
      el('p', 'nota', 'No se pudo cargar Firebase. Conéctate y vuelve a intentarlo.'));
    const b = el('button', 'btn-principal btn-chico', 'Reintentar');
    b.onclick = entrarSoporte;
    caja.append(b);
    raiz().replaceChildren(caja);
    return;
  }
  iniciado = true;
  fb.onAuthStateChanged(fb.auth, async (usuario) => {
    dejarDeEscuchar();
    perfil = null;
    if (!usuario) { pintarLogin(); return; }
    raiz().replaceChildren(el('p', 'estado centro', 'Cargando tu perfil…'));
    try {
      perfil = await asegurarPerfil(usuario);
    } catch (e) {
      raiz().replaceChildren(el('p', 'error-general', traducir(e)));
      return;
    }
    latido(true);
    clearInterval(relojLatido);
    relojLatido = setInterval(() => { if (document.visibilityState === 'visible') latido(true); }, 60000);
    pintarPrincipal();
    revisarInvitacionPendiente();
  });
}

/** Si la cuenta se creó desde la consola y aún no tiene perfil, se le crea uno de "usuario". */
async function asegurarPerfil(usuario) {
  const s = await fb.getDoc(ref('usuarios', usuario.uid));
  if (s.exists()) return perfilDe(s);
  // Si viene de "Crear cuenta" se usa el nombre que escribió; si no, el inicio del correo
  const nombre = (nombreRegistro || (usuario.email || 'Usuario').split('@')[0]).slice(0, 40).padEnd(2, '_');
  nombreRegistro = '';
  await crearPerfil(usuario, nombre);
  return { uid: usuario.uid, nombre, correo: usuario.email || '', rol: 'usuario', dispositivo: DISPOSITIVO, conectado: true, ultimaConexion: new Date() };
}

function crearPerfil(usuario, nombre) {
  return fb.setDoc(ref('usuarios', usuario.uid), {
    nombre: nombre.slice(0, 40), correo: usuario.email, rol: 'usuario',
    dispositivo: DISPOSITIVO, conectado: true, ultimaConexion: fb.serverTimestamp()
  });
}

/** Latido de conexión: "conectado" + hora del servidor, cada minuto con la app abierta. */
function latido(conectado) {
  if (!fb?.auth.currentUser) return Promise.resolve();
  return fb.updateDoc(ref('usuarios', fb.auth.currentUser.uid), {
    conectado, ultimaConexion: fb.serverTimestamp(), dispositivo: DISPOSITIVO
  }).catch(() => { /* sin red: el latido vencido ya indica desconexión */ });
}
window.addEventListener('pagehide', () => { if (perfil) latido(false); });

function dejarDeEscuchar() {
  while (bajas.length) { try { bajas.pop()(); } catch { /* nada */ } }
}

/** Se llama al cerrar la sesión de la app: también se cierra la de Soporte. */
export async function salirSoporte() {
  if (fb?.auth.currentUser) await cerrarSesionSoporte(true);
}

async function cerrarSesionSoporte(silencioso = false) {
  if (perfil?.rol === 'agente') await soltarAsignadas();
  await latido(false);
  clearInterval(relojLatido);
  dejarDeEscuchar();
  await fb.signOut(fb.auth);
  if (!silencioso) toast('Sesión de Soporte cerrada');
}

/** Al desconectarse un agente sus reportes abiertos regresan sin asignar (práctica 7). */
async function soltarAsignadas() {
  try {
    const q = fb.query(fb.collection(fb.db, 'incidencias'), fb.where('activo', '==', true),
      fb.where('dirigidoA', '==', 'soporte'), fb.where('asignadoA', '==', perfil.uid));
    const snap = await fb.getDocs(q);
    for (const s of snap.docs) {
      const inc = incidenciaDe(s);
      if (inc.estado !== 'Resuelta') await guardarCambios(inc, { asignadoA: null, asignadoNombre: null }, true);
    }
  } catch { /* sin red: el admin igual lo ve desconectado y reasigna a mano */ }
}

// ------------------------------------------------------------------ login de Soporte (cuenta de Firebase)
function pintarLogin() {
  const caja = el('div', 'tarjeta');
  caja.append(el('h2', '', '🛠️ Soporte'),
    el('p', 'nota', 'Soporte usa una cuenta de Firebase (la misma de la app Android): los reportes se comparten en tiempo real entre todos los dispositivos.'));
  const form = el('form', '');
  form.noValidate = true;
  const campo = (etq, tipo, id, auto) => {
    const l = el('label', '', etq);
    const i = el('input'); i.type = tipo; i.id = id; i.autocomplete = auto;
    l.append(i); form.append(l); return i;
  };
  let registro = false;
  const nombre = campo('Nombre', 'text', 'sopNombre', 'name');
  const correo = campo('Correo', 'email', 'sopCorreo', 'email');
  const pass = campo('Contraseña', 'password', 'sopPass', 'current-password');
  const err = el('p', 'error-general');
  const b = el('button', 'btn-principal', 'Iniciar sesión');
  const cambiar = el('button', 'btn-link', '¿No tienes cuenta de Soporte? Crea una');
  cambiar.type = 'button';
  form.append(err, b);
  const pintarModo = () => {
    nombre.parentElement.hidden = !registro;
    b.textContent = registro ? 'Crear cuenta' : 'Iniciar sesión';
    cambiar.textContent = registro ? 'Ya tengo cuenta' : '¿No tienes cuenta de Soporte? Crea una';
    pass.autocomplete = registro ? 'new-password' : 'current-password';
  };
  cambiar.onclick = () => { registro = !registro; pintarModo(); err.textContent = ''; };
  pintarModo();
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    if (!correo.value.trim() || !pass.value || (registro && !nombre.value.trim())) { err.textContent = 'Completa todos los campos.'; return; }
    if (registro && (nombre.value.trim().length < 2 || nombre.value.trim().length > 40)) { err.textContent = 'El nombre debe tener de 2 a 40 caracteres.'; return; }
    b.disabled = true;
    try {
      if (registro) {
        // El perfil (rol "usuario") lo crea una sola vez asegurarPerfil al detectar la sesión nueva
        nombreRegistro = nombre.value.trim();
        await fb.createUserWithEmailAndPassword(fb.auth, correo.value.trim(), pass.value);
      } else {
        await fb.signInWithEmailAndPassword(fb.auth, correo.value.trim(), pass.value);
      }
      pass.value = '';
    } catch (e) {
      err.textContent = '⚠️ ' + (e.code?.startsWith('auth/') ? traducirAuth(e) : traducir(e));
    } finally { b.disabled = false; }
  });
  caja.append(form, el('p', 'centro', ''), cambiar);
  if (fb.emulador) caja.append(el('p', 'nota centro', '🧪 Conectado a los EMULADORES locales de Firebase'));
  raiz().replaceChildren(caja);
}

// ------------------------------------------------------------------ pantalla principal
function pintarPrincipal() {
  dejarDeEscuchar();
  // Cambios de rol (por ejemplo, el admin cambió mi rol desde otro dispositivo) llegan solos
  bajas.push(fb.onSnapshot(ref('usuarios', perfil.uid), (s) => {
    if (!s.exists()) return;
    const antes = perfil.rol;
    perfil = perfilDe(s);
    if (antes !== perfil.rol) { toast(`Tu rol ahora es ${ROLES[perfil.rol].etiqueta}`); pintarPrincipal(); }
  }));
  // El personal necesita las cuentas para asignar agentes y ver quién está conectado
  if (esPersonal()) {
    bajas.push(fb.onSnapshot(fb.collection(fb.db, 'usuarios'), (s) => {
      cuentas = s.docs.map(perfilDe).sort((a, b) => a.nombre.localeCompare(b.nombre));
    }, () => { /* sin permiso: se queda la lista anterior */ }));
  }
  const r = ROLES[perfil.rol];
  const tarjeta = el('div', 'tarjeta perfil');
  const fila = el('div', 'cab-seccion');
  fila.append(el('b', '', `${r.icono} ${perfil.nombre} · ${r.etiqueta}`));
  const salir = el('button', 'btn-link', 'Salir');
  salir.onclick = () => cerrarSesionSoporte();
  fila.append(salir);
  tarjeta.append(fila, el('div', 'nota', `${perfil.correo} · 📱 ${DISPOSITIVO}`));
  const uid = el('div', 'mono chico', 'UID: ' + perfil.uid);
  const pie = el('div', 'cab-seccion');
  pie.append(el('span', 'nota chico', 'Proyecto Firebase: ' + FIREBASE_CONFIG.projectId + (fb.emulador ? ' (EMULADOR LOCAL)' : '')));
  const copiar = el('button', 'btn-link chico', 'Copiar UID');
  copiar.onclick = () => navigator.clipboard?.writeText(perfil.uid).then(() => toast('UID copiado'));
  pie.append(copiar);
  tarjeta.append(uid, pie);

  const tabs = el('div', 'subtabs');
  const contenido = el('div', '');
  for (const [clave, texto] of [['reportes', '📋 Reportes'], ['roles', '👥 Roles']]) {
    const b = el('button', 'subtab' + (subvista === clave ? ' activa' : ''), texto);
    b.onclick = () => { subvista = clave; pintarPrincipal(); };
    tabs.append(b);
  }
  raiz().replaceChildren(tarjeta, tabs, contenido);
  if (subvista === 'reportes') pintarReportes(contenido); else pintarRoles(contenido);
}

// ------------------------------------------------------------------ reportes
/** La consulta depende del rol, porque las reglas NO filtran: si pudiera traer un documento ajeno, se rechaza completa. */
function consultaPara() {
  const col = fb.collection(fb.db, 'incidencias');
  if (perfil.rol === 'admin') return fb.query(col, fb.where('activo', '==', true));
  if (perfil.rol === 'agente') return fb.query(col, fb.where('activo', '==', true), fb.where('dirigidoA', '==', 'soporte'));
  return fb.query(col, fb.where('activo', '==', true), fb.where('creadoPor', '==', perfil.uid));
}
const ordenar = (l) => l.sort((a, b) => (b.creadoEn?.getTime() ?? Infinity) - (a.creadoEn?.getTime() ?? Infinity));

function pintarReportes(cont) {
  const buscar = el('form', 'buscador');
  const inp = el('input'); inp.placeholder = 'Consultar por ID'; inp.autocapitalize = 'characters';
  const bb = el('button', 'btn-principal btn-chico', 'Buscar');
  buscar.append(inp, bb);
  buscar.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = inp.value.trim().toUpperCase();
    if (!id) return;
    try {
      const s = await fb.getDocFromServer(ref('incidencias', id));   // del servidor, no de la caché
      if (!s.exists() || !incidenciaDe(s).activo) { avisoNoExiste(id); return; }
      abrirDetalle(incidenciaDe(s));
    } catch (e) { toast(traducir(e), 4500); }
  });
  const estado = el('div', 'cab-seccion');
  const texto = el('span', 'nota');
  const actualizar = el('button', 'btn-link', '↻ Actualizar');
  estado.append(texto, actualizar);
  const lista = el('div', '');
  const nuevo = el('button', 'fab', '+ Nuevo reporte');
  nuevo.onclick = formularioNuevo;
  cont.append(buscar, estado, lista, nuevo);

  const pintarLista = (desdeCache) => {
    lista.replaceChildren();
    const marca = perfil.rol === 'usuario' ? '🔄 Consulta manual' : '🟢 Tiempo real';
    texto.textContent = `${marca} · ${incidencias.length} activo(s) · ${new Date().toLocaleTimeString('es-MX')}${desdeCache ? ' · 📴 desde caché' : ''}`;
    if (!incidencias.length) {
      const v = el('div', 'vacio');
      v.append(el('div', 'grande', '📋'), el('b', '', 'Sin reportes activos'), el('p', 'nota', 'Toca "+ Nuevo reporte" para registrar una falla.'));
      lista.append(v);
    }
    for (const inc of incidencias) lista.append(tarjetaIncidencia(inc));
  };

  if (perfil.rol === 'usuario') {
    // El usuario consulta con el botón Actualizar (como en la app)
    const cargar = async () => {
      try {
        const s = await fb.getDocs(consultaPara());
        incidencias = ordenar(s.docs.map(incidenciaDe));
        pintarLista(s.metadata.fromCache);
      } catch (e) { texto.textContent = traducir(e); }
    };
    actualizar.onclick = cargar;
    cargar();
  } else {
    // Admin y agente: cada cambio en otro dispositivo llega solo
    actualizar.onclick = () => pintarLista(false);
    bajas.push(fb.onSnapshot(consultaPara(), { includeMetadataChanges: true }, (s) => {
      incidencias = ordenar(s.docs.map(incidenciaDe));
      pintarLista(s.metadata.fromCache);
    }, (e) => { texto.textContent = traducir(e); }));
  }
}

function avisoNoExiste(id) {
  const d = el('dialog', 'dlg-confirmar centro');
  d.append(el('div', 'grande', '🔍'), el('h3', '', `No existe el reporte ${id}`),
    el('p', 'nota', 'No hay ningún documento activo con ese ID en Firestore (o fue eliminado).'));
  const b = el('button', 'btn-principal', 'Aceptar');
  b.onclick = () => { d.close(); d.remove(); };
  d.append(b); document.body.append(d); d.showModal();
}

const claseEstado = (e) => ({ Pendiente: 'pendiente', 'En proceso': 'proceso', Resuelta: 'resuelta' }[e] || '');
const clasePrioridad = (p) => ({ Baja: 'p-baja', Media: 'p-media', Alta: 'p-alta', Crítica: 'p-critica' }[p] || '');

function tarjetaIncidencia(inc) {
  const t = el('button', 'incidencia');
  const cab = el('div', 'cab');
  const chips = el('span', '');
  chips.append(el('span', 'chip ' + claseEstado(inc.estado), inc.estado), el('span', 'chip ' + clasePrioridad(inc.prioridad), inc.prioridad));
  cab.append(el('b', 'mono', inc.id), chips);
  t.append(cab, el('div', 'titulo-inc', inc.titulo), el('div', 'nota', `${inc.tipo} · ${inc.equipo}`),
    el('div', 'nota', `👤 ${inc.creadoPorNombre} · 🎧 ${inc.asignadoNombre || 'Sin asignar'} · v${inc.version}${inc.dirigidoA === 'admin' ? ' · 🛡️ al admin' : ''}`));
  if (inc.pendiente) t.append(el('div', 'nota aviso-pend', '⏳ Pendiente de sincronizar con el servidor'));
  t.onclick = () => abrirDetalle(inc);
  return t;
}

// ------------------------------------------------------------------ alta (transacción: si el ID existe NO se sobrescribe)
function formularioNuevo() {
  const d = el('dialog', 'dlg-grande');
  const form = el('form', '');
  form.noValidate = true;
  form.append(el('h3', '', '📝 Nuevo reporte'));
  const campo = (etq, nodo, ayuda = '') => {
    const l = el('label', '', etq); l.append(nodo);
    const e = el('small', 'error'); l.append(e);
    if (ayuda) l.append(el('small', 'nota', ayuda));
    form.append(l); return e;
  };
  const select = (opciones, valor) => {
    const s = el('select');
    for (const [v, t] of opciones) { const o = el('option', '', t); o.value = v; s.append(o); }
    s.value = valor; return s;
  };
  const id = el('input'); id.maxLength = 20; id.placeholder = 'REP001'; id.autocapitalize = 'characters';
  id.addEventListener('input', () => { id.value = id.value.toUpperCase(); });
  const titulo = el('input'); titulo.maxLength = 60;
  const tipo = select(TIPOS.map((x) => [x, x]), TIPOS[0]);
  const equipo = el('input'); equipo.maxLength = 40; equipo.placeholder = 'Terminal de caja 2';
  const desc = el('textarea'); desc.maxLength = 300; desc.rows = 3;
  const prioridad = select(PRIORIDADES.map((x) => [x, x]), 'Media');
  const para = select([['soporte', '🎧 Mesa de ayuda (agentes)'], ['admin', '🛡️ Directo al administrador']], 'soporte');
  const eId = campo('ID del reporte', id, 'Único. Si ya existe NO se sobrescribe.');
  const eTit = campo('Título', titulo);
  campo('Tipo de caso', tipo);
  const eEq = campo('Equipo o lugar', equipo);
  const eDesc = campo('Descripción', desc);
  const cuenta = el('small', 'contador', '0/300');
  desc.addEventListener('input', () => { cuenta.textContent = `${desc.value.length}/300`; });
  form.append(cuenta);
  campo('Prioridad', prioridad);
  campo('Enviar a', para);
  const err = el('p', 'error-general');
  const fila = el('div', 'fila-botones');
  const cancelar = el('button', 'btn-secundario', 'Cancelar'); cancelar.type = 'button';
  const guardar = el('button', 'btn-principal', 'Guardar reporte');
  fila.append(cancelar, guardar);
  form.append(err, fila);
  d.append(form); document.body.append(d);
  const cerrar = () => { d.close(); d.remove(); };
  cancelar.onclick = cerrar;
  d.addEventListener('cancel', cerrar);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    // Mismas validaciones que ValidadorIncidencia (y que las reglas de Firestore)
    const v = { id: id.value.trim(), titulo: titulo.value.trim(), equipo: equipo.value.trim(), desc: desc.value.trim() };
    eId.textContent = !v.id ? 'Escribe el identificador (ej. REP001)' : !REGEX_ID.test(v.id) ? 'De 3 a 20 letras MAYÚSCULAS, números, - o _' : '';
    eTit.textContent = !v.titulo ? 'El título es obligatorio' : v.titulo.length < 3 ? 'Mínimo 3 caracteres' : '';
    eEq.textContent = !v.equipo ? 'Indica el equipo o lugar de la falla' : v.equipo.length < 2 ? 'Mínimo 2 caracteres' : '';
    eDesc.textContent = !v.desc ? 'Describe el problema' : v.desc.length < 5 ? 'Mínimo 5 caracteres' : '';
    if (eId.textContent || eTit.textContent || eEq.textContent || eDesc.textContent) return;
    guardar.disabled = true; guardar.textContent = 'Guardando en Firestore…'; err.textContent = '';
    try {
      const r = ref('incidencias', v.id);
      const creada = await fb.runTransaction(fb.db, async (tx) => {
        if ((await tx.get(r)).exists()) return false;
        tx.set(r, {
          id: v.id, titulo: v.titulo, tipo: tipo.value, equipo: v.equipo, descripcion: v.desc,
          estado: 'Pendiente', prioridad: prioridad.value, dirigidoA: para.value,
          creadoPor: perfil.uid, creadoPorNombre: perfil.nombre, asignadoA: null, asignadoNombre: null,
          activo: true, version: 1, creadoEn: fb.serverTimestamp(), actualizadoEn: fb.serverTimestamp(),
          actualizadoPor: perfil.uid, actualizadoPorNombre: perfil.nombre
        });
        return true;
      });
      if (!creada) { eId.textContent = 'Ese ID ya existe'; err.textContent = `Ya existe un reporte con el ID ${v.id}. No se sobrescribió; usa otro ID.`; return; }
      cerrar();
      toast(`✅ Reporte ${v.id} guardado en Firestore`);
      if (perfil.rol === 'usuario') pintarPrincipal();
    } catch (e) {
      // El formulario conserva los datos para reintentar
      err.textContent = traducir(e);
    } finally { guardar.disabled = false; guardar.textContent = 'Guardar reporte'; }
  });
  d.showModal();
  id.focus();
}

// ------------------------------------------------------------------ guardar cambios con control de concurrencia (práctica 9)
/**
 * Guarda SOLO los campos que cambiaron, con transacción. Política: se combinan cambios de distintos campos;
 * si otro dispositivo cambió el MISMO campo después de abrir el registro, se avisa del conflicto (salvo forzar).
 */
async function guardarCambios(original, cambios, forzar = false) {
  const r = ref('incidencias', original.id);
  return fb.runTransaction(fb.db, async (tx) => {
    const actual = await tx.get(r);
    if (!actual.exists()) return { tipo: 'noExiste' };
    const datos = actual.data();
    const conflictos = Object.keys(cambios).filter((c) => (datos[c] ?? null) !== (original[c] ?? null))
      .map((c) => ({ campo: c, abriste: original[c], ahora: datos[c] }));
    if (conflictos.length && !forzar) return { tipo: 'conflicto', conflictos, version: datos.version };
    const version = Number(datos.version || 0) + 1;
    tx.update(r, { ...cambios, version, actualizadoEn: fb.serverTimestamp(), actualizadoPor: perfil.uid, actualizadoPorNombre: perfil.nombre });
    return { tipo: 'guardado', version };
  });
}

// ------------------------------------------------------------------ detalle del reporte
function abrirDetalle(inicial) {
  let original = inicial;            // versión con la que se abrió el formulario
  let servidor = inicial;            // lo último que llegó de Firestore
  const d = el('dialog', 'dlg-grande detalle');
  document.body.append(d);
  const misBajas = [];
  const cerrar = () => { misBajas.forEach((f) => f()); d.close(); d.remove(); };
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); cerrar(); });

  const cab = el('div', 'cab-seccion');
  const volver = el('button', 'btn-link', '← Volver'); volver.onclick = cerrar;
  cab.append(volver, el('b', '', 'Reporte ' + inicial.id), el('span', ''));
  const info = el('div', 'tarjeta');
  const banner = el('div', 'aviso-cambio'); banner.hidden = true;

  // --- edición (se guarda al presionar Guardar)
  const edicion = el('div', 'tarjeta');
  edicion.append(el('b', '', '✏️ Editar (se guarda al presionar Guardar)'));
  const fila = el('div', 'dos-col');
  const sel = (ops) => { const s = el('select'); ops.forEach((o) => { const x = el('option', '', o); x.value = o; s.append(x); }); return s; };
  const lEstado = el('label', '', 'Estado'); const sEstado = sel(ESTADOS); lEstado.append(sEstado);
  const lPrio = el('label', '', 'Prioridad'); const sPrio = sel(PRIORIDADES); lPrio.append(sPrio);
  fila.append(lEstado, lPrio);
  const lDesc = el('label', '', 'Descripción'); const tDesc = el('textarea'); tDesc.rows = 2; tDesc.maxLength = 300; lDesc.append(tDesc);
  const errEd = el('p', 'error-general');
  const botones = el('div', 'fila-botones izq');
  const bGuardar = el('button', 'btn-principal btn-chico', '💾 Guardar (0)');
  const bDescartar = el('button', 'btn-secundario btn-chico', '↺ Descartar / recargar');
  botones.append(bGuardar, bDescartar);
  edicion.append(fila, lDesc, errEd, botones);

  const cambios = () => {
    const c = {};
    if (sEstado.value !== original.estado) c.estado = sEstado.value;
    if (sPrio.value !== original.prioridad) c.prioridad = sPrio.value;
    if (tDesc.value.trim() !== original.descripcion) c.descripcion = tDesc.value.trim();
    return c;
  };
  const refrescarBoton = () => {
    const n = Object.keys(cambios()).length;
    bGuardar.textContent = `💾 Guardar (${n})`;
    bGuardar.disabled = n === 0;
  };
  [sEstado, sPrio, tDesc].forEach((x) => x.addEventListener('input', refrescarBoton));
  const cargarFormulario = () => {
    sEstado.value = original.estado; sPrio.value = original.prioridad; tDesc.value = original.descripcion;
    banner.hidden = true; errEd.textContent = ''; refrescarBoton();
  };
  bDescartar.onclick = () => { original = servidor; cargarFormulario(); pintarInfo(); };

  const guardar = async (forzar = false) => {
    const c = cambios();
    if (c.descripcion !== undefined && (c.descripcion.length < 5 || c.descripcion.length > 300)) { errEd.textContent = 'La descripción debe tener de 5 a 300 caracteres.'; return; }
    bGuardar.disabled = true; errEd.textContent = '';
    try {
      const r = await guardarCambios(original, c, forzar);
      if (r.tipo === 'noExiste') { errEd.textContent = 'El reporte ya no existe.'; return; }
      if (r.tipo === 'conflicto') { conflicto(r); return; }
      toast(`✅ Cambios guardados (versión ${r.version})`);
    } catch (e) {
      errEd.textContent = traducir(e) + ' El cambio NO se guardó en el servidor; puedes reintentar.';
      refrescarBoton();
    }
  };
  bGuardar.onclick = () => guardar(false);

  const conflicto = ({ conflictos, version }) => {
    const c = el('dialog', 'dlg-confirmar');
    c.append(el('h3', '', '⚠️ Conflicto de edición'),
      el('p', 'nota', `Otro dispositivo cambió los mismos campos (versión ${version}):`));
    for (const x of conflictos) c.append(el('p', '', `• ${x.campo}: abriste "${x.abriste}" y ahora es "${x.ahora}"`));
    const f = el('div', 'fila-botones');
    const mio = el('button', 'btn-secundario', 'Sobrescribir con lo mío');
    const suyo = el('button', 'btn-principal', 'Quedarme con lo del servidor');
    f.append(mio, suyo); c.append(f); document.body.append(c);
    const fin = () => { c.close(); c.remove(); };
    mio.onclick = () => { fin(); guardar(true); };
    suyo.onclick = () => { fin(); original = servidor; cargarFormulario(); pintarInfo(); toast('Se conservó lo del servidor'); };
    c.showModal();
  };

  // --- asignación y baja lógica (personal; el dueño solo puede dar de baja)
  const asignacion = el('div', 'tarjeta');
  const pintarAsignacion = () => {
    asignacion.replaceChildren();
    const personal = perfil.rol === 'admin' || (perfil.rol === 'agente' && servidor.dirigidoA === 'soporte');
    if (personal) {
      const cab2 = el('div', 'cab-seccion');
      cab2.append(el('b', '', '🎧 Asignar a un agente'), el('span', 'nota', servidor.asignadoA ? 'Asignado' : 'Sin asignar'));
      asignacion.append(cab2);
      const asignado = cuentas.find((c) => c.uid === servidor.asignadoA);
      if (servidor.asignadoA) asignacion.append(el('div', 'nota', `${enLinea(asignado) ? '🟢' : '⚪'} ${servidor.asignadoNombre}${asignado?.dispositivo ? ' · ' + asignado.dispositivo : ''}`));
      const f = el('div', 'fila-botones izq');
      if (perfil.rol === 'admin') {
        const s = el('select');
        const op0 = el('option', '', 'Elegir agente…'); op0.value = ''; s.append(op0);
        cuentas.filter((c) => c.rol === 'agente').forEach((c) => { const o = el('option', '', `${enLinea(c) ? '🟢' : '⚪'} ${c.nombre}`); o.value = c.uid; s.append(o); });
        const b = el('button', 'btn-principal btn-chico', 'Asignar');
        b.onclick = async () => {
          const ag = cuentas.find((c) => c.uid === s.value);
          if (!ag) return;
          await accion({ asignadoA: ag.uid, asignadoNombre: ag.nombre }, `Asignado a ${ag.nombre}`);
        };
        f.append(s, b);
      }
      const yo = el('button', 'btn-secundario btn-chico', 'Atender yo');
      yo.onclick = () => accion({ asignadoA: perfil.uid, asignadoNombre: perfil.nombre }, 'Ahora lo atiendes tú');
      const quitar = el('button', 'btn-secundario btn-chico', 'Quitar asignación');
      quitar.disabled = !servidor.asignadoA;
      quitar.onclick = () => accion({ asignadoA: null, asignadoNombre: null }, 'Asignación quitada');
      f.append(yo, quitar);
      asignacion.append(f);
    }
    const eliminar = el('button', 'btn-link peligro', '🗑️ Eliminar reporte');
    eliminar.onclick = async () => {
      if (!await confirmar(`¿Eliminar ${servidor.id}?`, 'Dejará de aparecer como registro activo. El documento queda en Firestore como historial (activo = false).', 'Eliminar', true)) return;
      try { await guardarCambios(servidor, { activo: false }, true); toast(`🗑️ ${servidor.id} eliminado`); cerrar(); if (perfil.rol === 'usuario') pintarPrincipal(); }
      catch (e) { toast(traducir(e), 4500); }
    };
    asignacion.append(eliminar);
  };
  const accion = async (c, ok) => {
    try { await guardarCambios(servidor, c, true); toast('✅ ' + ok); } catch (e) { toast(traducir(e), 4500); }
  };

  const pintarInfo = () => {
    info.replaceChildren();
    const c1 = el('div', 'cab-seccion');
    const chips = el('span', '');
    chips.append(el('span', 'chip ' + claseEstado(servidor.estado), servidor.estado), el('span', 'chip ' + clasePrioridad(servidor.prioridad), servidor.prioridad));
    c1.append(el('b', '', servidor.titulo), chips);
    info.append(c1, el('div', 'nota', `${servidor.tipo} · ${servidor.equipo} · ${servidor.dirigidoA === 'admin' ? '🛡️ Directo al administrador' : '🎧 Mesa de ayuda'}`),
      el('p', '', servidor.descripcion),
      el('div', 'nota chico', `Creado por ${servidor.creadoPorNombre} · ${fecha(servidor.creadoEn)}`),
      el('div', 'nota chico', `Versión ${servidor.version} · última modificación ${fecha(servidor.actualizadoEn)} por ${servidor.actualizadoPorNombre || '—'}`));
    if (servidor.pendiente) info.append(el('div', 'nota aviso-pend', '⏳ Pendiente de sincronizar con el servidor'));
  };

  // --- conversación
  const chat = conversacion(inicial, misBajas);

  d.append(cab, info, banner, edicion, asignacion, chat);
  cargarFormulario(); pintarInfo(); pintarAsignacion();

  // Cambios de otros dispositivos en tiempo real
  misBajas.push(fb.onSnapshot(ref('incidencias', inicial.id), { includeMetadataChanges: true }, (s) => {
    if (!s.exists()) return;
    const nuevo = incidenciaDe(s);
    const remoto = nuevo.version > servidor.version && nuevo.actualizadoPor !== perfil.uid;
    servidor = nuevo;
    if (!servidor.activo) { toast(`${servidor.id} fue eliminado`); cerrar(); return; }
    if (Object.keys(cambios()).length === 0) { original = servidor; cargarFormulario(); }
    else if (remoto) {
      banner.textContent = `⚠️ Otro dispositivo guardó la versión ${servidor.version} mientras editabas. Al guardar se combinan los campos distintos; si cambió el mismo campo se te avisa.`;
      banner.hidden = false;
    }
    if (remoto) toast(`Cambio de otro dispositivo: v${servidor.version} por ${servidor.actualizadoPorNombre}`);
    pintarInfo(); pintarAsignacion();
  }, (e) => toast(traducir(e), 4500)));
  d.showModal();
}

/** Conversación del reporte (práctica 7): emisor, destinatario, hora, contador, archivos y limpiar historial. */
function conversacion(inc, misBajas) {
  const caja = el('div', 'tarjeta conversacion');
  const cab = el('div', 'cab-seccion');
  const limpiar = el('button', 'btn-link', '🧹 Limpiar historial');
  cab.append(el('b', '', '💬 Conversación'), limpiar);
  const participantes = el('div', 'nota');
  const contador = el('div', 'nota chico');
  const lista = el('div', 'chat');
  caja.append(cab, participantes, contador, lista);

  // Envío
  const pie = el('form', 'envio-soporte');
  const emisor = el('span', 'nota', `Emisor: ${ROLES[perfil.rol].icono} ${ROLES[perfil.rol].etiqueta}`);
  const para = el('select');
  const opciones = { admin: [['todos', 'todos'], ['agente', 'agente'], ['usuario', 'usuario']],
    agente: [['todos', 'todos'], ['admin', 'admin'], ['usuario', 'usuario']], usuario: [['todos', 'todos'], ['admin', 'admin'], ['agente', 'agente']] }[perfil.rol];
  opciones.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; para.append(o); });
  const lPara = el('label', 'chico', 'Para'); lPara.append(para);
  const archivoInput = el('input'); archivoInput.type = 'file'; archivoInput.hidden = true;
  const clip = el('button', 'icono', '📎'); clip.type = 'button'; clip.title = 'Adjuntar archivo';
  const texto = el('input'); texto.maxLength = 200; texto.placeholder = 'Escribe un mensaje…';
  const enviar = el('button', 'btn-principal btn-chico', 'Enviar'); enviar.disabled = true;
  const adjuntoTxt = el('div', 'nota chico');
  const cuenta = el('small', 'nota chico', '0/200');
  const fila1 = el('div', 'cab-seccion'); fila1.append(emisor, lPara);
  const fila2 = el('div', 'fila-envio'); fila2.append(clip, texto, enviar);
  pie.append(fila1, fila2, adjuntoTxt, cuenta, archivoInput);
  caja.append(pie);

  let adjunto = null;
  let enviando = false;
  const validar = () => {
    cuenta.textContent = `${texto.value.length}/200`;
    enviar.disabled = enviando || (!texto.value.trim() && !adjunto);   // evitar mensajes vacíos
  };
  texto.addEventListener('input', validar);
  clip.onclick = () => archivoInput.click();
  archivoInput.addEventListener('change', async () => {
    const f = archivoInput.files[0];
    archivoInput.value = '';
    if (!f) return;
    try {
      adjunto = await prepararArchivo(f);
      adjuntoTxt.textContent = `📎 ${adjunto.nombre} (${Math.round(adjunto.bytes / 1024)} KB) · tocar para quitar`;
      adjuntoTxt.onclick = () => { adjunto = null; adjuntoTxt.textContent = ''; validar(); };
    } catch (e) { toast(e.message, 4500); }
    validar();
  });

  pie.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (enviar.disabled) return;
    enviando = true; validar();
    const base = ref('incidencias', inc.id);
    const lote = fb.writeBatch(fb.db);           // archivo y mensaje juntos: todo o nada
    let archivoId = null;
    if (adjunto) {
      const a = fb.doc(fb.collection(base, 'archivos'));
      archivoId = a.id;
      lote.set(a, { nombre: adjunto.nombre, tipo: adjunto.tipo, bytes: adjunto.bytes, datos: adjunto.datos, subidoPor: perfil.uid, subidoEn: fb.serverTimestamp() });
    }
    lote.set(fb.doc(fb.collection(base, 'mensajes')), {
      emisorUid: perfil.uid, emisorNombre: perfil.nombre, emisorRol: perfil.rol, emisorDispositivo: DISPOSITIVO,
      para: para.value, texto: texto.value.trim(), archivoId, archivoNombre: adjunto?.nombre ?? null,
      archivoTipo: adjunto?.tipo ?? null, archivoBytes: adjunto?.bytes ?? 0, enviadoEn: fb.serverTimestamp()
    });
    try {
      await lote.commit();
      texto.value = ''; adjunto = null; adjuntoTxt.textContent = '';
      toast('✅ Mensaje enviado');
    } catch (e) { toast(traducir(e), 4500); }
    finally { enviando = false; validar(); }
  });

  const claveLimpio = 'soporteLimpio:' + inc.id;
  limpiar.onclick = () => {
    // Solo oculta el historial en este dispositivo; en Firestore los mensajes se conservan
    guardado.escribir(claveLimpio, Date.now());
    pintar();
    toast('🧹 Historial limpio en este dispositivo');
  };

  let mensajes = [];
  const perfiles = {};
  const pintarParticipantes = async () => {
    for (const uid of [inc.creadoPor, inc.asignadoA].filter(Boolean)) {
      if (!perfiles[uid]) {
        try { const s = await fb.getDoc(ref('usuarios', uid)); if (s.exists()) perfiles[uid] = perfilDe(s); } catch { /* sin permiso o sin red */ }
      }
    }
    participantes.replaceChildren();
    [inc.creadoPor, inc.asignadoA].filter(Boolean).forEach((uid, i) => {
      const p = perfiles[uid];
      if (p) participantes.append(el('div', '', `Dispositivo ${i + 1}: ${enLinea(p) ? '🟢' : '⚪'} ${p.nombre} (${ROLES[p.rol].etiqueta}) · 📱 ${p.dispositivo}`));
    });
  };
  const pintar = () => {
    const desde = guardado.leer(claveLimpio, 0);
    const visibles = mensajes.filter((m) => !m.enviadoEn || m.enviadoEn.getTime() > desde);
    const porDisp = {};
    mensajes.forEach((m) => { const k = `${m.emisorNombre} (${m.emisorDispositivo})`; porDisp[k] = (porDisp[k] || 0) + 1; });
    contador.textContent = 'Enviados: ' + (Object.entries(porDisp).map(([k, n]) => `${k}: ${n}`).join(' · ') || '0');
    const abajo = lista.scrollTop + lista.clientHeight >= lista.scrollHeight - 30;
    lista.replaceChildren();
    if (!visibles.length) lista.append(el('p', 'estado centro', mensajes.length ? 'Historial limpio.' : 'Aún no hay mensajes.'));
    for (const m of visibles) {
      const b = el('div', 'burbuja ' + (m.emisorUid === perfil.uid ? 'propia' : 'ajena'));
      b.append(el('div', 'quien', `${ROLES[m.emisorRol]?.icono || ''} ${m.emisorNombre} · ${m.emisorDispositivo} → ${m.para}`));
      if (m.texto) b.append(el('div', '', m.texto));
      if (m.archivoId) {
        const a = el('button', 'btn-link chico', `📎 ${m.archivoNombre} (${Math.round(m.archivoBytes / 1024)} KB) · Abrir`);
        a.type = 'button';
        a.onclick = () => abrirArchivo(inc.id, m);
        b.append(a);
      }
      b.append(el('div', 'cuando', `${hora(m.enviadoEn)} ${m.pendiente ? '⏳' : '✓'}`));
      lista.append(b);
    }
    if (abajo) lista.scrollTop = lista.scrollHeight;
  };
  pintarParticipantes();
  const q = fb.query(fb.collection(ref('incidencias', inc.id), 'mensajes'), fb.orderBy('enviadoEn', 'asc'));
  misBajas.push(fb.onSnapshot(q, { includeMetadataChanges: true }, (s) => {
    mensajes = s.docs.map((x) => {
      const d = x.data({ serverTimestamps: 'estimate' });
      return { ...d, rol: d.emisorRol, enviadoEn: d.enviadoEn?.toDate?.() || null, pendiente: x.metadata.hasPendingWrites };
    });
    pintar();
    lista.scrollTop = lista.scrollHeight;
  }, (e) => { lista.replaceChildren(el('p', 'error-general', traducir(e))); }));
  return caja;
}

/** Lee el archivo; las fotos se reducen (máx. 1280 px, JPEG) para no pasar de 700 KB. */
async function prepararArchivo(f) {
  let blob = f, nombre = f.name, tipo = f.type || 'application/octet-stream';
  if (tipo.startsWith('image/') && tipo !== 'image/gif') {
    const img = await createImageBitmap(f);
    const escala = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const calidad of [0.82, 0.7, 0.55, 0.4]) {
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', calidad));
      if (blob.size <= MAX_ARCHIVO) break;
    }
    tipo = 'image/jpeg';
    nombre = nombre.replace(/\.[^.]+$/, '') + '.jpg';
  }
  if (blob.size > MAX_ARCHIVO) throw new Error(`El archivo pesa ${Math.round(blob.size / 1024)} KB; el máximo es 700 KB.`);
  const datos = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
  return { nombre, tipo, bytes: blob.size, datos };
}

async function abrirArchivo(idInc, m) {
  try {
    const s = await fb.getDoc(fb.doc(fb.db, 'incidencias', idInc, 'archivos', m.archivoId));
    const bin = atob(s.data().datos);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: m.archivoTipo || 'application/octet-stream' }));
    if ((m.archivoTipo || '').startsWith('image/')) {
      const d = el('dialog', 'dlg-imagen');
      const img = el('img'); img.src = url; img.alt = m.archivoNombre;
      const b = el('button', 'btn-principal', 'Cerrar');
      b.onclick = () => { d.close(); d.remove(); URL.revokeObjectURL(url); };
      d.append(img, b); document.body.append(d); d.showModal();
    } else {
      const a = el('a'); a.href = url; a.download = m.archivoNombre; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  } catch (e) { toast(traducir(e), 4500); }
}

// ------------------------------------------------------------------ roles: URL preasignada e invitaciones (práctica 7)
function urlInvitacion(codigo) {
  return `${location.origin}${location.pathname}?rol=${codigo}#soporte`;
}

function pintarRoles(cont) {
  // Tengo una invitación
  const inv = el('div', 'tarjeta');
  inv.append(el('b', '', '🔗 Tengo una invitación'),
    el('p', 'nota', 'El administrador comparte una URL preasignada. Al abrirla en este dispositivo tu cuenta toma ese rol, o puedes escribir el código.'));
  const f = el('form', 'buscador');
  const codigo = el('input'); codigo.placeholder = 'Código'; codigo.autocapitalize = 'characters';
  const usar = el('button', 'btn-principal btn-chico', 'Usar');
  f.append(codigo, usar);
  f.addEventListener('submit', (ev) => { ev.preventDefault(); if (codigo.value.trim()) aceptarInvitacion(codigo.value.trim()); });
  inv.append(f);
  cont.append(inv);

  if (perfil.rol === 'admin') {
    const gen = el('div', 'tarjeta');
    gen.append(el('b', '', '🛡️ Generar URL preasignada de rol'), el('p', 'nota', 'Es de un solo uso y vence en 24 horas.'));
    const fila = el('div', 'fila-botones izq');
    const salida = el('div', '');
    for (const rol of ['agente', 'usuario', 'admin']) {
      const b = el('button', 'btn-secundario btn-chico', `${ROLES[rol].icono} ${ROLES[rol].etiqueta.split(' ')[0]}`);
      b.onclick = async () => {
        try {
          const c = await crearInvitacion(rol);
          salida.replaceChildren(el('div', 'mono chico', urlInvitacion(c)),
            el('div', 'nota chico', `En la app Android: cafeteria://rol?codigo=${c}`), el('div', 'nota', `Código: ${c} · rol ${ROLES[rol].etiqueta}`));
          const compartir = el('button', 'btn-principal btn-chico', '📤 Compartir');
          compartir.onclick = async () => {
            try {
              if (navigator.share) await navigator.share({ title: 'Invitación de rol', text: `Invitación de rol (${ROLES[rol].etiqueta}): ${urlInvitacion(c)}` });
              else { await navigator.clipboard.writeText(urlInvitacion(c)); toast('📋 URL copiada'); }
            } catch { /* cancelado */ }
          };
          salida.append(compartir);
        } catch (e) { toast(traducir(e), 4500); }
      };
      fila.append(b);
    }
    gen.append(fila, salida);
    cont.append(gen);
  }

  if (esPersonal()) {
    const lista = el('div', 'tarjeta');
    cont.append(lista);
    bajas.push(fb.onSnapshot(fb.collection(fb.db, 'usuarios'), (s) => {
      cuentas = s.docs.map(perfilDe).sort((a, b) => a.nombre.localeCompare(b.nombre));
      lista.replaceChildren(el('b', '', `Cuentas y dispositivos (${cuentas.length})`));
      for (const c of cuentas) {
        const fila = el('div', 'cuenta');
        const info = el('div', 'info');
        info.append(el('b', '', `${enLinea(c) ? '🟢' : '⚪'} ${c.nombre}${c.uid === perfil.uid ? ' (tú)' : ''}`),
          el('div', 'nota chico', `${ROLES[c.rol].icono} ${ROLES[c.rol].etiqueta} · 📱 ${c.dispositivo || '—'}`),
          el('div', 'nota chico', `Última conexión: ${fecha(c.ultimaConexion)}`));
        fila.append(info);
        if (perfil.rol === 'admin' && c.uid !== perfil.uid) {
          const s2 = el('select');
          Object.entries(ROLES).forEach(([v, r]) => { const o = el('option', '', r.etiqueta); o.value = v; s2.append(o); });
          s2.value = c.rol;
          s2.onchange = async () => {
            try { await fb.updateDoc(ref('usuarios', c.uid), { rol: s2.value }); toast(`Rol de ${c.nombre}: ${ROLES[s2.value].etiqueta}`); }
            catch (e) { toast(traducir(e), 4500); s2.value = c.rol; }
          };
          fila.append(s2);
        }
        lista.append(fila);
      }
    }, (e) => lista.replaceChildren(el('p', 'error-general', traducir(e)))));
  } else {
    cont.append(el('p', 'nota', 'La lista de cuentas y dispositivos solo la ven el administrador y los agentes.'));
  }
}

/** El admin genera un código de un solo uso, válido 24 h. */
async function crearInvitacion(rol) {
  const alfabeto = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const azar = crypto.getRandomValues(new Uint32Array(8));
  const codigo = [...azar].map((n) => alfabeto[n % alfabeto.length]).join('');
  await fb.setDoc(ref('invitaciones', codigo), {
    rol, creadaPor: perfil.uid, creadaEn: fb.serverTimestamp(),
    expira: fb.Timestamp.fromDate(new Date(Date.now() + 24 * 3600 * 1000)), usadaPor: null
  });
  return codigo;
}

/** Toma el rol de la invitación. En un solo lote: marca la invitación usada y cambia el rol. */
async function aceptarInvitacion(codigo) {
  const c = codigo.toUpperCase();
  try {
    const r = ref('invitaciones', c);
    const s = await fb.getDocFromServer(r);
    if (!s.exists()) throw { mensaje: 'La invitación no existe.' };
    const inv = s.data();
    if (inv.usadaPor) throw { mensaje: 'La invitación ya fue usada.' };
    if (inv.expira.toDate() < new Date()) throw { mensaje: 'La invitación ya venció.' };
    const lote = fb.writeBatch(fb.db);
    lote.update(r, { usadaPor: perfil.uid });
    lote.update(ref('usuarios', perfil.uid), { rol: inv.rol, invitacion: c });
    await lote.commit();
    toast(`✅ Tu cuenta ahora es ${ROLES[inv.rol].etiqueta}`, 4000);
  } catch (e) { toast('⚠️ ' + traducir(e), 4500); }
}

/** URL preasignada abierta (…?rol=CODIGO): se ofrece aceptar al tener sesión. */
function revisarInvitacionPendiente() {
  const c = sessionStorage.getItem('invitacionRol');
  if (!c) return;
  sessionStorage.removeItem('invitacionRol');
  const d = el('dialog', 'dlg-confirmar');
  d.append(el('h3', '', '🔗 Invitación de rol'),
    el('p', 'nota', `Recibiste la invitación ${c}. Al aceptarla tu cuenta toma el rol que el administrador asignó.`));
  const f = el('div', 'fila-botones');
  const no = el('button', 'btn-secundario', 'Ignorar');
  const si = el('button', 'btn-principal', 'Aceptar');
  f.append(no, si); d.append(f); document.body.append(d);
  const fin = () => { d.close(); d.remove(); };
  no.onclick = fin;
  si.onclick = () => { fin(); aceptarInvitacion(c); };
  d.showModal();
}
