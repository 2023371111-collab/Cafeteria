/*
 * Práctica 4 en la web: registrar, consultar, modificar y eliminar usuarios en una base de datos
 * DENTRO del dispositivo. En Android es SQLite con Room; en la PWA es IndexedDB (la base de datos
 * del navegador). Al ser local funciona sin internet y los datos siguen al cerrar la app.
 *   Base "cafeteria" · versión 2 · almacén "usuarios" { id (autoincrement), nombre, edad, profesion, correo }
 *   La versión 2 agregó el campo correo sin borrar los registros (igual que MIGRACION_1_2).
 */
import { $, el, toast, confirmar } from './nucleo.js';

const REGEX_CORREO = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;
let editando = null;           // usuario que se está modificando, o null = registrar

// ------------------------------------------------------------------ "DAO" sobre IndexedDB
let conexion = null;
function abrir() {
  if (conexion) return conexion;
  conexion = new Promise((resolver, rechazar) => {
    const pet = indexedDB.open('cafeteria', 2);
    pet.onupgradeneeded = (ev) => {
      const db = pet.result;
      if (ev.oldVersion < 1) db.createObjectStore('usuarios', { keyPath: 'id', autoIncrement: true });
      if (ev.oldVersion < 2) {
        // Migración 1 → 2: los registros anteriores reciben correo = ""
        const almacen = pet.transaction.objectStore('usuarios');
        almacen.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (c) { if (c.value.correo == null) c.update({ ...c.value, correo: '' }); c.continue(); }
        };
      }
    };
    pet.onsuccess = () => resolver(pet.result);
    pet.onerror = () => { conexion = null; rechazar(pet.error); };
  });
  return conexion;
}

async function operacion(modo, fn) {
  const db = await abrir();
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction('usuarios', modo);
    const pet = fn(tx.objectStore('usuarios'));
    tx.oncomplete = () => resolver(pet?.result);
    tx.onerror = () => rechazar(tx.error);
  });
}

const dao = {
  insertar: (u) => operacion('readwrite', (s) => s.add(u)),                     // devuelve el id asignado
  obtenerTodos: () => operacion('readonly', (s) => s.getAll()),                  // SELECT * ORDER BY id
  actualizar: (u) => operacion('readwrite', (s) => s.put(u)),
  eliminar: (id) => operacion('readwrite', (s) => s.delete(id))
};

// ------------------------------------------------------------------ formulario
function errores() {
  const edad = Number($('usEdad').value);
  return {
    Nombre: !$('usNombre').value.trim() ? 'Escribe el nombre' : '',
    Edad: !$('usEdad').value.trim() || !Number.isInteger(edad) ? 'Escribe la edad' : edad < 1 || edad > 120 ? 'Edad entre 1 y 120' : '',
    Profesion: !$('usProfesion').value.trim() ? 'Escribe la carrera' : '',
    Correo: !REGEX_CORREO.test($('usCorreo').value.trim()) ? 'Correo no válido (ej. ana@uteq.edu.mx)' : ''
  };
}

function limpiarFormulario() {
  editando = null;
  ['usNombre', 'usEdad', 'usProfesion', 'usCorreo'].forEach((id) => { $(id).value = ''; $(id).removeAttribute('aria-invalid'); });
  ['Nombre', 'Edad', 'Profesion', 'Correo'].forEach((c) => { $('errUs' + c).textContent = ''; });
  $('tituloUsuario').textContent = 'Registrar usuario';
  $('usGuardar').textContent = 'Guardar';
  $('usCancelar').hidden = true;
}

$('usEdad').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 3); });
$('usCancelar').addEventListener('click', () => { limpiarFormulario(); pintar(); });

$('formUsuario').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const e = errores();
  for (const [c, err] of Object.entries(e)) {
    $('errUs' + c).textContent = err;
    $('us' + c).setAttribute('aria-invalid', err ? 'true' : 'false');
  }
  if (Object.values(e).some(Boolean)) return;
  const datos = {
    nombre: $('usNombre').value.trim(), edad: Number($('usEdad').value),
    profesion: $('usProfesion').value.trim(), correo: $('usCorreo').value.trim()
  };
  try {
    if (editando) {
      await dao.actualizar({ ...datos, id: editando.id });
      toast(`✏️ ${datos.nombre} actualizado`);
    } else {
      await dao.insertar(datos);
      toast(`✅ ${datos.nombre} registrado`);
    }
    limpiarFormulario();
    await verUsuarios();
  } catch {
    toast('⚠️ No se pudo guardar en la base de datos del dispositivo.');
  }
});

// ------------------------------------------------------------------ lista
let lista = null;   // null mientras no se presione "VER usuarios"

async function verUsuarios() {
  try {
    lista = await dao.obtenerTodos();
    pintar();
  } catch {
    $('estadoUsuarios').textContent = '⚠️ Este navegador no permite guardar datos (por ejemplo, en modo privado).';
  }
}
$('btnVerUsuarios').addEventListener('click', verUsuarios);

function pintar() {
  const cont = $('listaUsuarios');
  cont.replaceChildren();
  if (lista === null) return;
  $('estadoUsuarios').textContent = `${lista.length} usuario(s) registrado(s)`;
  for (const u of lista) {
    const t = el('div', 'usuario' + (editando?.id === u.id ? ' editando' : ''));
    const av = el('div', 'avatar', (u.nombre[0] || '?').toUpperCase());
    const info = el('div', 'info');
    info.append(el('b', '', u.nombre), el('div', 'nota', `🎓 ${u.profesion} · ${u.edad} años`));
    if (u.correo) info.append(el('div', 'nota', '✉️ ' + u.correo));
    info.append(el('div', 'nota chico', 'id ' + u.id));
    const lapiz = el('button', 'icono', '✏️'); lapiz.title = 'Modificar';
    const bote = el('button', 'icono', '🗑️'); bote.title = 'Eliminar';
    lapiz.onclick = () => {
      editando = u;
      $('usNombre').value = u.nombre; $('usEdad').value = u.edad; $('usProfesion').value = u.profesion; $('usCorreo').value = u.correo || '';
      $('tituloUsuario').textContent = `Modificar usuario #${u.id}`;
      $('usGuardar').textContent = 'Actualizar';
      $('usCancelar').hidden = false;
      pintar();
      $('formUsuario').scrollIntoView({ behavior: 'smooth' });
    };
    bote.onclick = async () => {
      if (!await confirmar('¿Eliminar usuario?', `Se borrará a ${u.nombre} de la base de datos del dispositivo.`, 'Eliminar', true)) return;
      await dao.eliminar(u.id);
      if (editando?.id === u.id) limpiarFormulario();
      toast(`🗑️ ${u.nombre} eliminado`);
      await verUsuarios();
    };
    t.append(av, info, lapiz, bote);
    cont.append(t);
  }
}

export function entrarUsuarios() { if (lista !== null) verUsuarios(); }
