// Dirección de tu escáner en GitHub Pages. Tiene que terminar en /
const ESCANER_URL = 'https://ajgarriferrandez.github.io/escaner-albaranes/';

function doGet() {
  const pagina = HtmlService.createTemplateFromFile('Index');
  pagina.escanerUrl = ESCANER_URL;
  return pagina.evaluate()
    .setTitle('Albaranes')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function incluir(archivo) {
  return HtmlService.createHtmlOutputFromFile(archivo).getContent();
}

/** Recibe la foto del albarán. De momento solo confirma que ha llegado bien. */
function recibirAlbaran(foto) {
  const blob = Utilities.newBlob(Utilities.base64Decode(foto.base64), foto.mime, 'albaran.jpg');
  return { kb: Math.round(blob.getBytes().length / 1024), ancho: foto.ancho, alto: foto.alto };
}
