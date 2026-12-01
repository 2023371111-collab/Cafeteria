/*
 * Inicio de sesión y creación de cuenta (práctica 5), contra login.php y registro.php.
 * Mismas validaciones que ValidadorAcceso.kt; la contraseña NUNCA se guarda en el dispositivo,
 * solo el token de sesión que entrega el servidor (vence a las 12 h).
 */
import { $, peticion, guardado, ErrorApi, errorNombre, el } from './nucleo.js';

const MAX_USUARIO = 30, MIN_USUARIO = 4, MIN_CONTRASENA = 8, MAX_CONTRASENA = 64;
const REGEX_USUARIO = /^[A-Za-z0-9._-]+$/;
const MSG_VACIOS = 'Completa todos los campos.';
const MSG_INVALIDOS = 'Datos de acceso inválidos. Verifica e intenta de nuevo.';
const MAX_FALLOS = 3, SEGUNDOS_ESPERA = 30;

let actual = guardado.leer('sesion', null);   // { usuario, nombre, rol, token }
export const sesion = () => actual;
export const esBarista = () => actual?.rol === 'barista';

let alEntrar = () => {}, alSalir = () => {};
let fallos = 0;

/** Mismo orden que ValidadorAcceso.validar: vacíos → longitud → mínimo → caracteres. */
function validarLogin(usuario, contrasena) {
  const limpio = usuario.trim();
  if (!limpio || !contrasena) return MSG_VACIOS;
  if (limpio.length > MAX_USUARIO || contrasena.length > MAX_CONTRASENA) return MSG_INVALIDOS;
  if (contrasena.length < MIN_CONTRASENA) return MSG_INVALIDOS;
  if (!REGEX_USUARIO.test(limpio)) return MSG_INVALIDOS;
  return '';
}

function validarRegistro(nombre, usuario, contrasena, confirmacion) {
  const u = usuario.trim();
  return {
    Nombre: errorNombre(nombre),
    Usuario: !u ? 'Escribe un usuario' : u.length < MIN_USUARIO ? `Mínimo ${MIN_USUARIO} caracteres`
      : u.length > MAX_USUARIO ? `Máximo ${MAX_USUARIO} caracteres`
      : !REGEX_USUARIO.test(u) ? 'Solo letras, números, punto, guion y guion bajo' : '',
    Contrasena: !contrasena ? 'Escribe una contraseña' : contrasena.length < MIN_CONTRASENA ? `Mínimo ${MIN_CONTRASENA} caracteres`
      : contrasena.length > MAX_CONTRASENA ? `Máximo ${MAX_CONTRASENA} caracteres`
      : !/\p{L}/u.test(contrasena) || !/\d/.test(contrasena) ? 'Debe tener letras y números' : '',
    Confirmacion: !confirmacion ? 'Repite la contraseña' : confirmacion !== contrasena ? 'Las contraseñas no coinciden' : ''
  };
}

/** Mensajes genéricos: nunca se muestra la excepción ni el código técnico. */
function mensajeDe(e) {
  if (e instanceof ErrorApi) {
    if (e.status === 401 || e.status === 422) return MSG_INVALIDOS;
    if (e.status === 0) return 'No fue posible conectar. Revisa tu conexión a internet.';
    if (e.status === 409) return e.message;   // registro: el usuario ya existe (dato que la persona eligió)
  }
  return 'No fue posible procesar la solicitud. Intenta más tarde.';
}

function entrar(datos, titulo, mensaje) {
  actual = { usuario: datos.usuario, nombre: datos.nombre, rol: datos.rol || 'cliente', token: datos.token };
  guardado.escribir('sesion', actual);
  $('loginContrasena').value = '';
  ['regContrasena', 'regConfirmacion'].forEach((id) => { $(id).value = ''; });
  console.info('[AccesoSeguro] Inicio de sesión exitoso');          // solo el evento, nunca credenciales
  // "Acceso concedido" como en la app
  const d = el('dialog', 'dlg-bienvenida');
  d.append(el('div', 'grande', '✅'), el('h2', '', titulo), el('p', 'nota', mensaje));
  const b = el('button', 'btn-principal', 'Continuar');
  d.append(b);
  document.body.append(d);
  b.onclick = () => { d.close(); d.remove(); };
  alEntrar();
  d.showModal();
}

export function cerrarSesion() {
  actual = null;
  guardado.borrar('sesion');
  alSalir();
}

/** Bloqueo de 30 s después de 3 fallos seguidos (además del bloqueo de 15 min del servidor). */
async function esperar() {
  const b = $('btnLogin');
  b.disabled = true;
  for (let s = SEGUNDOS_ESPERA; s > 0; s--) {
    b.textContent = `Demasiados intentos · espera ${s} s`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  fallos = 0;
  b.disabled = false;
  b.textContent = 'Iniciar sesión';
}

export function iniciarSesionUI(callbacks) {
  alEntrar = callbacks.alEntrar;
  alSalir = callbacks.alSalir;

  $('loginUsuario').addEventListener('input', () => {
    const n = $('loginUsuario').value.length;
    $('cuentaUsuario').textContent = n;
    $('cuentaUsuario').parentElement.classList.toggle('excedido', n > MAX_USUARIO);
  });
  document.querySelectorAll('.ojo').forEach((b) => b.addEventListener('click', () => {
    const i = $(b.dataset.para);
    i.type = i.type === 'password' ? 'text' : 'password';
  }));
  $('irRegistro').onclick = () => { $('formLogin').hidden = true; $('formRegistro').hidden = false; };
  $('irLogin').onclick = () => { $('formRegistro').hidden = true; $('formLogin').hidden = false; };

  $('formLogin').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const usuario = $('loginUsuario').value, contrasena = $('loginContrasena').value;
    console.info('[AccesoSeguro] Intento de inicio de sesión');
    const rechazo = validarLogin(usuario, contrasena);
    if (rechazo) {
      console.warn('[AccesoSeguro] Entrada rechazada antes de ir al servidor');
      $('errLogin').textContent = '⚠️ ' + rechazo;
      return;
    }
    const b = $('btnLogin');
    b.disabled = true; b.textContent = 'Verificando…';
    $('errLogin').textContent = '';
    try {
      const { json } = await peticion('login.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ usuario: usuario.trim(), contrasena })
      });
      fallos = 0;
      b.disabled = false; b.textContent = 'Iniciar sesión';
      entrar(json, 'Acceso concedido', `¡Bienvenido, ${json.nombre}!`);
    } catch (e) {
      $('loginContrasena').value = '';
      $('errLogin').textContent = '⚠️ ' + mensajeDe(e);
      b.disabled = false; b.textContent = 'Iniciar sesión';
      if (e instanceof ErrorApi && e.status === 401 && ++fallos >= MAX_FALLOS) esperar();
    }
  });

  $('formRegistro').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const datos = ['Nombre', 'Usuario', 'Contrasena', 'Confirmacion'].map((c) => $('reg' + c).value);
    const errores = validarRegistro(...datos);
    for (const [campo, err] of Object.entries(errores)) {
      $('errReg' + campo).textContent = err;
      $('reg' + campo).setAttribute('aria-invalid', err ? 'true' : 'false');
    }
    if (Object.values(errores).some(Boolean)) return;
    const b = $('btnRegistro');
    b.disabled = true; b.textContent = 'Creando cuenta…';
    $('errRegistro').textContent = '';
    try {
      const { json } = await peticion('registro.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ nombre: datos[0].trim().replace(/\s+/g, ' '), usuario: datos[1].trim(), contrasena: datos[2] })
      });
      // registro.php no entrega token: se inicia sesión con la cuenta recién creada
      const { json: login } = await peticion('login.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ usuario: datos[1].trim(), contrasena: datos[2] })
      });
      $('formRegistro').hidden = true; $('formLogin').hidden = false;
      entrar(login, 'Cuenta creada', `¡Bienvenido, ${json.nombre || login.nombre}! Ya puedes usar la app.`);
    } catch (e) {
      // En el registro sí se dice qué corregir: son datos que la persona está eligiendo
      $('errRegistro').textContent = '⚠️ ' + (e instanceof ErrorApi && (e.status === 400 || e.status === 409) ? e.message : mensajeDe(e));
    } finally {
      b.disabled = false; b.textContent = 'Crear cuenta';
    }
  });
}
