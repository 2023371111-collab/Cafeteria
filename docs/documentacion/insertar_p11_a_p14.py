"""
Agrega las prácticas 11, 12 y 13-14 al documento del proyecto (Escritorio) con el mismo formato
que las prácticas 7 y 8: título resaltado en amarillo, subtítulos numerados en texto normal,
capturas lado a lado con su descripción debajo y tablas simples con borde gris.
Respaldo previo: docs/respaldos/Propuesta proyecto (revisado) - respaldo antes de P11-P14.docx
"""
import os, sys
from copy import deepcopy
from docx import Document
from docx.enum.text import WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from PIL import Image, ImageChops

sys.stdout.reconfigure(encoding="utf-8")
DOC = r"C:\Users\panso\Desktop\Propuesta proyecto (revisado).docx"
D = r"D:\Cafeteria\docs"
TMP = os.path.join(D, "documentacion", "recortes")
os.makedirs(TMP, exist_ok=True)

doc = Document(DOC)
body = doc.element.body
els = list(body.iterchildren())

# Ubicar el final de "Unidad 3" (la viñeta del APK) y quitar los párrafos vacíos que solo
# producían una hoja en blanco al final del documento
apk = next(e for e in els if e.tag == qn("w:p") and "Generación del archivo ejecutable" in "".join(e.itertext()))
for e in els[els.index(apk) + 1:]:
    if e.tag == qn("w:p") and not "".join(e.itertext()).strip() and not e.findall(".//" + qn("w:drawing")):
        body.remove(e)
assert "Práctica 11" not in "".join(body.itertext()), "El documento ya tiene la práctica 11"


def espacio(p, despues):
    pPr = p._p.get_or_add_pPr(); s = OxmlElement("w:spacing"); s.set(qn("w:after"), str(despues)); pPr.append(s)


def texto(p, t, negrita=False, tam=None):
    """Agrega texto; **así** queda en negritas."""
    partes = t.split("**")
    for i, parte in enumerate(partes):
        if parte:
            r = p.add_run(parte); r.bold = negrita or i % 2 == 1
            if tam:
                r.font.size = Pt(tam)
    return p


def TITULO(t):
    p = doc.add_paragraph(); r = p.add_run(t)
    rPr = r._r.get_or_add_rPr(); h = OxmlElement("w:highlight"); h.set(qn("w:val"), "yellow"); rPr.append(h)


def SUB(t):
    p = doc.add_paragraph(); espacio(p, 80); p.add_run(t)


def P(t):
    texto(doc.add_paragraph(), t)


def VIN(items):
    for t in items:
        texto(doc.add_paragraph(), "• " + t)


def SALTO_PAGINA():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def recorte(ruta, alto=None, ancho=None):
    """Quita bordes vacíos de una captura y opcionalmente la corta a 'alto'/'ancho' px."""
    img = Image.open(ruta).convert("RGB")
    fondo = Image.new("RGB", img.size, img.getpixel((img.width - 1, img.height - 1)))
    caja = ImageChops.difference(img, fondo).getbbox() or (0, 0, img.width, img.height)
    abajo = min(img.height, caja[3] + 10, alto or img.height)
    der = min(img.width, caja[2] + 10, ancho or img.width)
    destino = os.path.join(TMP, os.path.basename(ruta))
    img.crop((0, 0, der, abajo)).save(destino)
    return destino


def IMGS(rutas_anchos, pie):
    p = doc.add_paragraph(); espacio(p, 40)
    for i, (ruta, ancho) in enumerate(rutas_anchos):
        if i:
            p.add_run(" ")
        p.add_run().add_picture(ruta, width=Cm(ancho))
    c = doc.add_paragraph(); espacio(c, 160); c.add_run(pie)


def TABLA(enc, filas, anchos):
    """Tabla como la de la práctica 8: borde gris, encabezado sombreado, letra de 8 pt."""
    t = doc.add_table(rows=1, cols=len(enc))
    tblPr = t._tbl.tblPr
    for e in list(tblPr):
        if e.tag in (qn("w:tblStyle"), qn("w:tblBorders"), qn("w:tblW")):
            tblPr.remove(e)
    st = OxmlElement("w:tblStyle"); st.set(qn("w:val"), "TableNormal"); tblPr.insert(0, st)
    bordes = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{lado}"); b.set(qn("w:val"), "single"); b.set(qn("w:sz"), "4"); b.set(qn("w:space"), "0"); b.set(qn("w:color"), "808080")
        bordes.append(b)
    tblPr.append(bordes)

    def celda(c, valor, encabezado, ancho):
        c.width = Cm(ancho); c.text = ""
        par = c.paragraphs[0]; espacio(par, 0); texto(par, str(valor), negrita=encabezado, tam=8)
        if encabezado:
            tcPr = c._tc.get_or_add_tcPr(); shd = OxmlElement("w:shd")
            shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), "E7E6E6"); tcPr.append(shd)

    for i, h in enumerate(enc):
        celda(t.rows[0].cells[i], h, True, anchos[i])
    for fila in filas:
        cs = t.add_row().cells
        for i, v in enumerate(fila):
            celda(cs[i], v, False, anchos[i])
    sep = doc.add_paragraph(); espacio(sep, 0); sep.add_run().font.size = Pt(4)


CAP11 = os.path.join(D, "practica11", "capturas")
CAP12 = os.path.join(D, "practica12", "capturas")
CAP13 = os.path.join(D, "practica13", "capturas")

# =====================================================================================  P11
TITULO("Práctica 11: Auditoría de caja blanca (White Box)")
P("Revisé por dentro la app, la API PHP y la base MySQL: estructuras de control y cobertura del código, la "
  "implementación de los endpoints, la integridad de la base y la comunicación entre los tres (latencia, carga y "
  "pérdida de conexión). Las cifras salen de ejecuciones reales guardadas en docs/practica11/evidencias.")
SUB("1. Métodos críticos y cobertura")
P("Elegí un método de validación, uno de procesamiento y uno de comunicación, dibujé su grafo de flujo, calculé la "
  "complejidad ciclomática V(G) y escribí las pruebas WB01 a WB03 (67 pruebas unitarias, todas aprobadas). La "
  "cobertura se midió con JaCoCo:")
TABLA(["Método", "Instrucciones", "Ramas", "V(G)", "Resultado"], [
    ["ValidadorAcceso.validar (validación)", "100 % (61/61)", "100 % (14/14)", "7", "Pasa"],
    ["OrderRepository.parsePedido (procesamiento)", "100 % (182/182)", "100 % (14/14)", "8", "Pasa"],
    ["OrderRepository.peticion (comunicación)", "95.5 % (256/268)", "86.7 % (26/30)", "16", "Pasa"],
], [6.4, 2.8, 2.8, 1.2, 2.0])
P("El objetivo era al menos 85 % de instrucciones y 80 % de ramas. Las 4 ramas sin cubrir de peticion() no se pueden "
  "provocar sin simular la clase HttpURLConnection, así que se justificaron en lugar de forzar el 100 %.")
IMGS([(recorte(os.path.join(CAP11, "pruebas_unitarias.png")), 7.6),
      (recorte(os.path.join(CAP11, "jacoco_orderrepository.png"), alto=330), 7.6)],
     "las 67 pruebas unitarias aprobadas y la cobertura de OrderRepository por método en JaCoCo.")
SUB("2. Servicios, base de datos y red")
VIN([
    "**API:** se probaron 31 casos a los endpoints. Todos validan otra vez en el servidor, usan consultas preparadas "
    "y distinguen 401 (sin sesión) de 403 (sin permiso).",
    "**Base de datos:** en Docker con 5 000 pedidos. Las restricciones UNIQUE, FK y las transacciones protegen la "
    "integridad y las consultas tardan menos de 1 ms. Con 20 baristas cambiando el mismo pedido solo uno lo logra.",
    "**Red y carga:** con 10 y 20 usuarios al mismo tiempo, el 33 % y el 58 % de las lecturas fallaron con HTTP 500, "
    "porque el hosting limita las conexiones a MySQL. Al cortar la red después de enviar un pedido y reintentar, se "
    "creó un pedido duplicado.",
    "**Interfaz (emulador):** 13.9 % de cuadros con retraso al desplazar el menú, 114 MB de memoria y arranque en "
    "frío de 1.5 a 1.9 s.",
])
IMGS([(os.path.join(CAP11, "net05_sin_conexion.png"), 3.0), (os.path.join(CAP11, "net06_recuperacion.png"), 3.0)],
     "sin conexión la app avisa y conserva el formulario; al volver la red el pedido se envía y se muestra la comanda.")
SUB("3. Defectos encontrados")
TABLA(["ID", "Componente", "Severidad", "Defecto", "Estado"], [
    ["DEF-01", "db.php", "Alta", "Usuario y contraseña de MySQL escritos en el código.", "Corregido (P12 y P13)"],
    ["DEF-02", "test_conexion.php", "Media", "Script de diagnóstico público que mostraba la base y el host.", "Corregido (se borró)"],
    ["DEF-03", "pedidos.php / app", "Alta", "Reintentar después de perder la respuesta duplicaba el pedido.", "Corregido (P12)"],
    ["DEF-04", "db.php / hosting", "Alta", "HTTP 500 con 10 o más usuarios por el límite de conexiones.", "Corregido (P12)"],
    ["DEF-05", "pedidos.php, barista.php", "Media", "Un folio que no existe responde 200 vacío o 409 en lugar de 404.", "Pendiente"],
    ["DEF-06", "pedidos.php", "Alta", "Consultar por teléfono sin sesión devuelve datos de otra persona.", "Pendiente"],
    ["DEF-07", "OrderRepository.kt", "Baja", "Un JSON incompleto salía como error inesperado.", "Corregido (P12)"],
    ["DEF-08", "OrderRepository.kt", "Baja", "Los valores de la URL no se codificaban (un & agregaba parámetros).", "Corregido (P12)"],
    ["DEF-09", "Base de datos", "Media", "Acepta un estado o producto inexistente en inserciones directas.", "Pendiente"],
    ["DEF-10", "Base de datos", "Baja", "La pantalla del barista recorría toda la tabla de pedidos.", "Corregido (P12)"],
    ["DEF-11", "CartViewModel.kt", "Baja", "Un carrito guardado dañado cerraba la app; fuga de Context.", "Corregido (P12)"],
], [1.4, 3.0, 1.6, 6.6, 3.0])
SUB("4. Conclusión")
P("Por dentro la app valida y procesa bien los datos y los tres métodos críticos superan la cobertura pedida. Los "
  "defectos importantes no aparecieron usando la app normalmente, sino al medir y forzar la comunicación: pedidos "
  "duplicados, errores 500 con varios usuarios y credenciales en el código. Aprendí que una prueba de caja blanca "
  "sirve para encontrar los caminos que el uso normal casi nunca recorre.")

# =====================================================================================  P12
TITULO("Práctica 12: Optimización, pruebas de estrés y resiliencia")
P("A partir de los defectos de la práctica 11 medí la app con profiling, puse la API bajo carga, analicé la base, "
  "provoqué fallas de red y de servidor, apliqué optimizaciones reales en producción y comparé el antes y el después "
  "en las mismas condiciones.")
SUB("1. Pruebas de estrés (antes de optimizar)")
P("Con un script propio se mandaron 60 lecturas (GET productos.php) y 40 escrituras (POST pedidos.php) con 1, 5, 10, "
  "20 y 30 usuarios a la vez contra producción. Hasta 5 usuarios todo respondió bien. Con 10 usuarios falló el 31.7 % "
  "de las lecturas y el 20 % de las escrituras, y con 20 usuarios el 33.3 % y el 37.5 %, siempre con HTTP 500 \"Error "
  "de conexión con la base de datos\". El problema no estaba en el código ni en las consultas, sino en el límite de "
  "conexiones a MySQL del hosting.")
SUB("2. Optimizaciones aplicadas")
TABLA(["Optimización", "Archivo", "Problema que resuelve"], [
    ["Caché de 30 s de la lista de productos", "productos.php", "Conexiones a MySQL innecesarias en la lectura más frecuente"],
    ["Reintento de la conexión MySQL con espera progresiva y 503 si sigue saturado", "db.php", "HTTP 500 por el límite del hosting (DEF-04)"],
    ["Clave de idempotencia (Idempotency-Key + columna UNIQUE)", "pedidos.php, p12_optimizacion.sql", "Pedidos duplicados al reintentar (DEF-03)"],
    ["Índice (estado, id)", "p12_optimizacion.sql", "Recorrido completo en la pantalla del barista (DEF-10)"],
    ["Reintento en la app con espera 0.5 s, 1 s, 2 s y aviso \"Reintentando (n de 3)\"", "Reintentos.kt, OrderRepository.kt", "Fallas temporales de red y servidor"],
    ["Codificación de la URL, JSON inválido controlado, carrito dañado descartado", "OrderRepository.kt, CartViewModel.kt", "DEF-07, DEF-08 y DEF-11"],
], [6.4, 4.0, 5.2])
SUB("3. Comparación antes y después")
TABLA(["Métrica (producción, 20 usuarios)", "Antes", "Después", "Diferencia"], [
    ["Errores en los 9 escenarios de carga", "17.8 %", "0 %", "-17.8 puntos"],
    ["Latencia promedio de lectura", "545.9 ms", "354.8 ms", "-35 %"],
    ["Lecturas exitosas por segundo", "18.3", "44.6", "+144 %"],
    ["Consulta de la pantalla del barista (base)", "15.1 ms", "0.36 ms", "-98 %"],
    ["Enviar pedido en la app", "172.8 ms", "154.7 ms", "-11 %"],
    ["RAM máxima / CPU promedio de la app", "113.2 MB / 7.8 %", "110.2 MB / 6.2 %", "Sin costo extra"],
], [6.4, 3.0, 3.0, 3.2])
SUB("4. Resiliencia")
P("En el emulador con modo avión y con un servidor falso (MockWebServer) se probaron 8 escenarios y todos pasaron. "
  "Sin red, la app avisa en 1.4 a 1.6 s después de 3 intentos. Las lecturas y los pedidos se reintentan solos; un "
  "error 4xx no se repite. Al reenviar después de una falla, mandar 10 envíos simultáneos o tocar 3 veces seguidas "
  "\"Enviar pedido\" se crea un solo pedido.")
IMGS([(os.path.join(CAP12, "res02_reintentando.png"), 3.0), (os.path.join(CAP12, "res07_reenvio_un_pedido.png"), 3.0),
      (os.path.join(CAP12, "res08_doble_toque.png"), 3.0), (os.path.join(CAP12, "res05_lista_con_sesion_vencida.png"), 3.0)],
     "envío sin red con el aviso de reintento; al volver la red el reenvío crea un solo pedido; tres toques seguidos "
     "generan un solo pedido; y el aviso de sesión vencida que ahora se ve con la lista cargada.")
SUB("5. Defectos encontrados en esta práctica")
VIN([
    "Con la lista del barista cargada, una sesión vencida no mostraba ningún aviso. Se corrigió mostrándolo encima de la lista.",
    "Al desplegar, la API se conectó a la base de otro proyecto del mismo hosting porque las dos usaban variables DB_*. "
    "Se cambiaron a CAFETERIA_DB_* y se verificó en producción.",
])
SUB("6. Conclusión")
P("La optimización más efectiva no fue hacer el código más rápido, sino dejar de pedir conexiones que no hacían falta y "
  "esperar un poco antes de fallar: los errores bajaron de 17.8 % a 0 %. También aprendí que reintentar sin idempotencia "
  "empeora las cosas, porque duplica registros.")

# =====================================================================================  P13-14
TITULO("Prácticas 13 y 14: Automatización de pruebas y validación continua")
P("Automaticé las pruebas de la app y configuré integración continua en GitHub Actions para que se ejecuten solas en "
  "cada push y pull request. Repositorio: https://github.com/2023371111-collab/Cafeteria.")
SUB("1. Pruebas automatizadas")
P("Elegí tres componentes: el inicio de sesión y la captura del pedido (función crítica), los servicios login.php y "
  "pedidos.php (comunicación) y Room, el carrito y MySQL (persistencia). Cada prueba previene un defecto ya "
  "encontrado en las prácticas 11 y 12.")
TABLA(["ID", "Tipo", "Qué prueba", "Casos", "Estado"], [
    ["AUT-01", "Unitarias", "Validación de inicio de sesión y registro: válido, vacío, límites 30/31 y 7/64/65, inyección", "9", "Aprobada"],
    ["AUT-02", "Unitarias", "Validación del pedido: teléfono de 9/11 dígitos, notas de 151, coordenadas fuera de rango y NaN", "7", "Aprobada"],
    ["AUT-03", "Unitarias", "Reintentos y excepciones: 0 intentos, 4xx no se reintenta, 5xx sí, esperas con tope", "8", "Aprobada"],
    ["AUT-04", "Integración", "App con login.php/registro.php en un servidor de pruebas: 200, 401, 409, 500, servidor caído o sin respuesta", "7", "Aprobada"],
    ["AUT-05", "Integración", "App con la API PHP y MySQL reales en Docker: códigos HTTP, pedido guardado, sin duplicados", "5", "Aprobada"],
    ["AUT-06", "Persistencia", "Room (alta, consulta, cambio, baja y migración 1 a 2) y carrito guardado o dañado", "6", "Aprobada"],
    ["AUT-07", "CI", "Job \"Pruebas unitarias + Lint\" en cada push y pull request", "-", "Aprobada"],
    ["AUT-08", "CI", "Job \"Integración con API PHP + MySQL\" y nueva ejecución tras otro push", "-", "Aprobada"],
], [1.4, 2.0, 9.4, 1.2, 1.6])
SUB("2. Pipeline y resultados")
P("El archivo .github/workflows/ci.yml tiene dos jobs: uno ejecuta ./gradlew testDebugUnitTest y lintDebug, y el otro "
  "levanta la API y MySQL en Docker para las pruebas contra el backend real. Antes del primer push se sacaron del "
  "repositorio db.php y las llaves de Firebase. En mi computadora pasaron las 123 pruebas (42 nuevas y 81 de "
  "prácticas anteriores) en 2 min 27 s con Lint.")
TABLA(["Ejecución", "Cambio", "Resultado", "Duración"], [
    ["#1", "Pruebas y pipeline", "Verde: los dos jobs aprobados", "4 min 54 s"],
    ["#2", "Error a propósito: aceptar teléfonos de 8 a 10 dígitos", "Rojo: AUT-02 detectó el teléfono de 9 dígitos (2 pruebas fallidas)", "2 min 23 s"],
    ["#3", "Corrección y acciones actualizadas a v5", "Verde otra vez", "3 min 38 s"],
], [1.8, 5.8, 5.8, 2.2])
IMGS([(recorte(os.path.join(CAP13, "01_actions_lista.png"), alto=505, ancho=1390), 7.6),
      (recorte(os.path.join(CAP13, "03_run2_rojo.png"), alto=830), 7.6)],
     "las ejecuciones automáticas en GitHub Actions (verde, rojo y verde) y el detalle de la ejecución #2, donde el "
     "job de pruebas falla por el error introducido.")
SUB("3. Conclusión")
P("Con la automatización, los defectos que ya se corrigieron no pueden regresar sin que alguien se dé cuenta: cada push "
  "ejecuta 123 pruebas en menos de cinco minutos. El error de prueba de una sola línea, que en producción habría hecho "
  "que el servidor rechazara pedidos, se marcó en rojo de inmediato con la prueba y el valor exactos que fallaban.")

doc.save(DOC)
print("Guardado:", DOC)
