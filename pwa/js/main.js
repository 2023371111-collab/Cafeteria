/*
 * Cafetería Móvil — versión PWA. Une las secciones, igual que MainActivity en la app Android:
 * sin sesión aparece el inicio de sesión; con sesión, las pestañas Menú, Carrito, Pedidos,
 * Usuarios, Consulta, Soporte y (solo para baristas) Barista.
 */
import { $, toast, cuandoVenzaSesion } from './nucleo.js';
import { sesion, esBarista, iniciarSesionUI, cerrarSesion } from './sesion.js';
import { cargarMenu, iniciarCarrito, validarFormulario, rellenarCliente } from './menu.js';
import { entrarPedidos } from './pedidos.js';
import { entrarUsuarios } from './usuarios.js';
import { iniciarConsulta } from './consulta.js';
import { entrarBarista, salirBarista } from './barista.js';

const VISTAS = ['menu', 'carrito', 'pedidos', 'usuarios', 'consulta', 'soporte', 'barista'];
let soporte = null;           // el módulo de Soporte (Firebase) se carga solo cuando se abre

// URL preasignada de rol (…?rol=CODIGO): se guarda para ofrecerla al entrar a Soporte
const parametros = new URLSearchParams(location.search);
if (parametros.get('rol')) {
  sessionStorage.setItem('invitacionRol', parametros.get('rol').toUpperCase());
  parametros.delete('rol');
  history.replaceState(null, '', location.pathname + (parametros.toString() ? '?' + parametros : '') + '#soporte');
}

// ------------------------------------------------------------------ sesión
function mostrarApp() {
  const s = sesion();
  $('pantallaLogin').hidden = !!s;
  $('app').hidden = !s;
  if (!s) { $('formLogin').hidden = false; $('formRegistro').hidden = true; return; }
  $('tabBarista').hidden = !esBarista();
  rellenarCliente(s.nombre);
  mostrarVista();
  cargarMenu();
}

iniciarSesionUI({
  alEntrar: mostrarApp,
  alSalir: () => { salirBarista(); soporte?.salirSoporte(); location.hash = '#menu'; mostrarApp(); }
});
cuandoVenzaSesion(() => { toast('Tu sesión expiró. Vuelve a iniciar sesión.', 5000); cerrarSesion(); });
$('btnSalir').addEventListener('click', () => { cerrarSesion(); toast('Sesión cerrada'); });

// ------------------------------------------------------------------ navegación por pestañas
async function mostrarVista() {
  if (!sesion()) return;
  let vista = (location.hash || '#menu').slice(1);
  if (!VISTAS.includes(vista) || (vista === 'barista' && !esBarista())) vista = 'menu';
  document.querySelectorAll('.vista').forEach((s) => { s.hidden = s.id !== vista; });
  document.querySelectorAll('.pestanas a').forEach((a) => a.classList.toggle('activa', a.dataset.vista === vista));
  if (vista !== 'barista') salirBarista();
  window.scrollTo(0, 0);
  if (vista === 'pedidos') entrarPedidos();
  if (vista === 'usuarios') entrarUsuarios();
  if (vista === 'barista') entrarBarista();
  if (vista === 'soporte') {
    try {
      soporte ||= await import('./soporte.js');
      soporte.entrarSoporte();
    } catch {
      $('soporteContenido').textContent = '⚠️ No se pudo abrir Soporte. Revisa tu conexión.';
    }
  }
}
window.addEventListener('hashchange', mostrarVista);

// ------------------------------------------------------------------ conexión
function estadoRed() {
  $('avisoRed').hidden = navigator.onLine;
  validarFormulario(false);
}
window.addEventListener('online', () => { estadoRed(); if (sesion()) cargarMenu(); });
window.addEventListener('offline', estadoRed);

// ------------------------------------------------------------------ instalación (PWA)
let eventoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();                        // se muestra nuestro propio botón
  eventoInstalar = e;
  $('btnInstalar').hidden = false;
});
// iPhone/iPad: Safari no tiene beforeinstallprompt; se instala con Compartir → "Agregar a inicio"
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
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
      // Solo se recarga al cambiar de una versión a otra; la primera instalación no interrumpe nada
      const habiaControlador = !!navigator.serviceWorker.controller;
      let recargado = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (habiaControlador && !recargado) { recargado = true; location.reload(); }
      });
    } catch (e) {
      console.warn('No se pudo registrar el Service Worker', e);
    }
  });
}

// ------------------------------------------------------------------ inicio
iniciarCarrito();
iniciarConsulta();
estadoRed();
mostrarApp();
