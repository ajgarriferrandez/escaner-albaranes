// Escáner de reserva en GitHub Pages, por si no se puede cargar EscanerMotor. Tiene que terminar en /
const ESCANER_URL = 'https://ajgarriferrandez.github.io/escaner-albaranes/';
// Carpeta de Drive donde se guardan los PDF. Si no existe, se crea.
const CARPETA = 'Albaranes';

function doGet() {
  const pagina = HtmlService.createTemplateFromFile('Index');
  pagina.escanerUrl = ESCANER_URL;
  return pagina.evaluate()
    .setTitle('Albaranes')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Lo pide EscanerUtils al abrir el escáner. */
function motorEscaner() { return incluir('EscanerMotor'); }

function incluir(archivo) {
  return HtmlService.createHtmlOutputFromFile(archivo).getContent();
}

/** Guarda en Drive el PDF de un albarán. */
function guardarAlbaran(pdfBase64) {
  const nombre = 'Albarán ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm.ss') + '.pdf';
  const pdf = Utilities.newBlob(Utilities.base64Decode(pdfBase64), 'application/pdf', nombre);
  const carpetas = DriveApp.getFoldersByName(CARPETA);
  const carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder(CARPETA);
  const archivo = carpeta.createFile(pdf);
  return { nombre: archivo.getName(), url: archivo.getUrl() };
}
