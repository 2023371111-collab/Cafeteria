"""
Agrega la Práctica 9 (base de datos compartida entre dos dispositivos) al documento del proyecto,
justo antes de la Práctica 11, con el mismo formato que las prácticas 7, 8 y 11-14.
También quita las conclusiones de las prácticas 11, 12 y 13-14 (el usuario pidió documentar solo
cómo se implementó, sin preguntas ni conclusiones).
Respaldo previo: docs/respaldos/Propuesta proyecto (revisado) - respaldo antes de P9.docx
"""
import os, sys
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
DOC = r"C:\Users\panso\Desktop\Propuesta proyecto (revisado).docx"
CAP = r"D:\Cafeteria\docs\practica9\capturas"
TMP = r"D:\Cafeteria\docs\documentacion\recortes_p9"
os.makedirs(TMP, exist_ok=True)

doc = Document(DOC)
body = doc.element.body
texto_doc = "".join(body.itertext())
assert "Práctica 9:" not in texto_doc, "El documento ya tiene la práctica 9"


def texto_de(e):
    return "".join(e.itertext()).strip()


p11 = next(e for e in body.iterchildren() if e.tag == qn("w:p") and texto_de(e).startswith("Práctica 11:"))

# ---------------------------------------------------------------- quitar conclusiones de P11-P14
quitadas = 0
hijos = list(body.iterchildren())
for i in range(hijos.index(p11), len(hijos) - 1):
    e = hijos[i]
    if e.tag == qn("w:p") and texto_de(e) in ("4. Conclusión", "6. Conclusión", "3. Conclusión"):
        siguiente = hijos[i + 1]
        body.remove(e); body.remove(siguiente); quitadas += 1
print("conclusiones quitadas:", quitadas)

# ---------------------------------------------------------------- formato (igual que P11-P14)
inicio = len(list(body.iterchildren()))  # lo nuevo se agrega al final y luego se mueve


def espacio(p, despues):
    pPr = p._p.get_or_add_pPr(); s = OxmlElement("w:spacing"); s.set(qn("w:after"), str(despues)); pPr.append(s)


def texto(p, t, negrita=False, tam=None):
    for i, parte in enumerate(t.split("**")):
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


def recorte(nombre):
    """Quita la barra de estado y la de navegación del sistema para ahorrar alto."""
    img = Image.open(os.path.join(CAP, nombre + ".png")).convert("RGB")
    if img.width < img.height:      # teléfono 1080x2400
        img = img.crop((0, 120, img.width, 2340))
    else:                           # tablet 2560x1600
        img = img.crop((0, 60, img.width, 1545))
    destino = os.path.join(TMP, nombre + ".png"); img.save(destino)
    return destino


def IMGS(items, pie):
    """items: (nombre de captura, ancho en cm). Teléfono 3.1 cm; tablet más ancha."""
    p = doc.add_paragraph(); espacio(p, 40)
    for i, (nombre, ancho) in enumerate(items):
        if i:
            p.add_run(" ")
        p.add_run().add_picture(recorte(nombre), width=Cm(ancho))
    c = doc.add_paragraph(); espacio(c, 160); c.add_run(pie)


def TABLA(enc, filas, anchos):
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


TEL, TAB = 3.1, 7.0

# ================================================================ Práctica 9
TITULO("Práctica 9: Conexión y pruebas de base de datos entre dispositivos")
P("La implementé en la pestaña \"Soporte\" de Cafetería Móvil. Las incidencias se guardan en la colección "
  "incidencias de Cloud Firestore (proyecto cafeteria-movil), que es la base compartida: los pedidos y el carrito "
  "siguen guardándose localmente en el teléfono (Room y SharedPreferences), pero las incidencias viven en la nube y "
  "todos los dispositivos leen la misma colección. Se usó el mismo APK en dos emuladores: Dispositivo A, Pixel 6a "
  "con la cuenta del administrador, y Dispositivo B, Pixel Tablet con la cuenta del agente.")
SUB("1. Verificación de conectividad")
P("Al iniciar sesión cada dispositivo muestra su cuenta, el UID y el proyecto de Firebase al que está conectado. Los "
  "dos muestran \"Proyecto Firebase: cafeteria-movil\" y la misma lista en tiempo real. Estado inicial de la colección: "
  "3 incidencias activas (REP734, REP442 y REP001).")
IMGS([("f1_A_inicial", TEL), ("f1_B_inicial", TAB)],
     "el Dispositivo A (administrador) y el Dispositivo B (agente) conectados al mismo proyecto, con las mismas 3 incidencias.")
SUB("2. Escritura y lectura cruzada")
P("Desde A se registró PRUEBA_A_001. La app confirmó \"Reporte PRUEBA_A_001 guardado en Firestore\" y en B apareció "
  "sola, sin presionar Actualizar: el contador pasó de 3 a 4 activos en menos de 2 segundos. Después, desde B se "
  "registró PRUEBA_B_001 y A la recibió de la misma forma (5 activos). El alta se hace con una transacción: si el ID ya "
  "existe no se sobrescribe y sin conexión no se confirma.")
IMGS([("f2_A_guardado", TEL), ("f2_B_ve_A", TAB), ("f2_A_ve_B", TEL)],
     "A guarda PRUEBA_A_001; B la recibe en tiempo real; A recibe PRUEBA_B_001 creada desde B.")
SUB("3. Actualización y sincronización")
P("En A se cambió el estado de PRUEBA_A_001 de Pendiente a En proceso y se guardó (versión 2). Al revisar B ya "
  "mostraba \"En proceso · Versión 2\" sin hacer nada. Luego, desde B se cambió la prioridad a Crítica (versión 3) y A "
  "la recibió con el aviso \"Cambio de otro dispositivo: v3 por agente\". Valor final en ambos y en la consulta al "
  "servidor: En proceso, Crítica, versión 3. Cada cambio sube el número de versión y guarda quién lo hizo y cuándo.")
IMGS([("f3_A_guardado", TEL), ("f3_B_ve_estado", TAB), ("f3_A_ve_prioridad", TEL)],
     "A guarda el estado En proceso; B lo ve al instante; A recibe la prioridad Crítica que guardó B.")
SUB("4. Prueba de conflictos")
P("La edición y el guardado están separados (botón \"Guardar (n)\" con el número de campos cambiados), y al guardar "
  "se usa una transacción que solo manda los campos modificados. La política definida es: si dos dispositivos cambian "
  "campos distintos, se combinan; si cambian el mismo campo, se avisa del conflicto y la persona elige.")
VIN([
    "**Campos distintos:** con PRUEBA_B_001 abierta en los dos, A cambió el estado a En proceso sin guardar y B guardó "
    "la prioridad Alta. A mostró \"Otro dispositivo guardó la versión 2 mientras editabas\" y, al guardar, el documento "
    "quedó con En proceso (de A) y Alta (de B), versión 3. No se perdió ningún cambio.",
    "**Mismo campo:** A cambió el estado a Resuelta y B a Pendiente y guardó primero. Al guardar, A mostró \"Conflicto de "
    "edición: estado, abriste En proceso y ahora es Pendiente\" con las opciones \"Sobrescribir con lo mío\" o "
    "\"Quedarme con lo del servidor\". Se eligió la segunda y quedó Pendiente, versión 4.",
])
IMGS([("f4_A_aviso_cambio_remoto", TEL), ("f4_A_resultado_final", TEL), ("f4_A_conflicto_mismo_campo", TEL),
      ("f4_B_resultado_final", 5.6)],
     "aviso en A del cambio guardado por B; resultado combinado (En proceso y Alta); conflicto en el mismo campo; y el "
     "mismo resultado visto desde B.")
SUB("5. Persistencia y pérdida de conexión")
P("Se cerró la app por completo en los dos dispositivos y al abrirla seguían las 5 incidencias con sus últimos "
  "valores. La consulta por ID lee directamente del servidor, no de la memoria del teléfono, y devolvió PRUEBA_A_001 "
  "con En proceso, Crítica y versión 3. Con A en modo avión:")
VIN([
    "Alta de PRUEBA_A_002: el botón cambia a \"Guardando en Firestore…\" y después aparece \"Sin conexión con Firestore: "
    "la operación NO se confirmó\". El formulario conserva los datos para reintentar y no se crea nada.",
    "Edición de PRUEBA_A_001 a Resuelta: la app avisa \"Sin conexión: el cambio NO se guardó en el servidor\" y ofrece "
    "Reintentar o \"Guardar sin conexión\". Con la segunda opción el cambio queda en el teléfono marcado \"Pendiente de "
    "sincronizar con el servidor\". Al quitar el modo avión, Firestore lo envió solo: el servidor lo registró 6 segundos "
    "después y B pasó de En proceso a Resuelta.",
])
IMGS([("f5_A_consulta_servidor", TEL), ("f6_A_alta_sin_red", TEL), ("f6_A_edicion_sin_red", TEL),
      ("f6_A_pendiente_sincronizar", TEL)],
     "consulta al servidor después de reabrir la app; alta sin conexión que no se confirma; edición sin conexión con la "
     "opción de guardar en el teléfono; y el cambio marcado como pendiente de sincronizar.")
SUB("6. Matriz de pruebas")
TABLA(["ID", "Prueba", "Esperado", "Resultado", "Observación"], [
    ["DB-01", "Conexión compartida", "Ambos dispositivos acceden al mismo proyecto y colección.", "Pasa",
     "Los dos muestran cafeteria-movil y las mismas 3 incidencias iniciales."],
    ["DB-02", "Escritura desde A", "La incidencia creada por A aparece en la base remota.", "Pasa",
     "PRUEBA_A_001 confirmada por la transacción y encontrada al consultar al servidor."],
    ["DB-03", "Lectura desde B", "B puede recuperar la incidencia creada por A.", "Pasa",
     "Apareció sola en menos de 2 s, sin presionar Actualizar."],
    ["DB-04", "Escritura desde B", "La incidencia creada por B se almacena correctamente.", "Pasa",
     "PRUEBA_B_001 guardada con versión 1."],
    ["DB-05", "Lectura desde A", "A puede recuperar la incidencia creada por B.", "Pasa", "Llegó en tiempo real (5 activos)."],
    ["DB-06", "Actualización cruzada", "El cambio confirmado es visible en el otro dispositivo.", "Pasa",
     "Estado de A y prioridad de B visibles en ambos; final En proceso, Crítica, v3."],
    ["DB-07", "Modificación concurrente", "El resultado final cumple la política de actualización definida.", "Pasa",
     "Campos distintos se combinan (v3); el mismo campo muestra conflicto y se elige (v4)."],
    ["DB-08", "Persistencia", "Los registros confirmados permanecen tras cerrar y abrir la app.", "Pasa",
     "Las 5 incidencias siguen con sus valores al reabrir en A y en B."],
    ["DB-09", "Pérdida de conexión", "La aplicación informa o gestiona la operación sin confirmar falsamente el éxito.", "Pasa",
     "El alta no se confirma; la edición queda pendiente y se sincroniza al volver la red."],
], [1.3, 2.6, 4.3, 1.4, 6.0])
SUB("7. Riesgos de sincronización encontrados")
VIN([
    "Un cambio guardado con \"Guardar sin conexión\" se envía sin revisar la versión del servidor; si otro dispositivo "
    "cambió el mismo campo mientras tanto, gana el último en llegar. Por eso la app primero ofrece reintentar y deja "
    "esa opción como decisión de la persona.",
    "Cuando llega una incidencia nueva, la lista conserva su posición y la nueva queda arriba, fuera de la vista; el "
    "contador de activos sí cambia.",
    "Si otro dispositivo guarda mientras se edita, los campos del formulario conservan los valores con los que se "
    "abrió; la app lo indica con el aviso y la opción \"Descartar / recargar\".",
])

# ---------------------------------------------------------------- mover lo nuevo antes de la P11
nuevos = list(body.iterchildren())[inicio - 1:-1]   # sin el sectPr final
# inicio-1 porque el último hijo antes de agregar era el sectPr, que sigue siendo el último
nuevos = [e for e in nuevos if e.tag != qn("w:sectPr")]
for e in nuevos:
    p11.addprevious(e)
doc.save(DOC)
print("Práctica 9 insertada:", len(nuevos), "elementos. Guardado:", DOC)
