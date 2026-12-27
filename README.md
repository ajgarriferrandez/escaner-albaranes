# Escáner de albaranes para Google Apps Script

Escanea documentos con la cámara del navegador: busca los bordes, recorta, endereza, resalta el texto y crea un PDF. También hace fotos normales.

Google Apps Script no permite usar la cámara dentro de sus páginas, porque las mete en un marco sin ese permiso. La solución es abrirla en otra pestaña, y hay dos formas:

- **Dentro de tu proyecto (recomendada)**: la app escribe el escáner en una pestaña vacía que abre ella misma. No depende de ninguna página externa.
- **Desde GitHub Pages**: la app abre esta página alojada y recibe el resultado por mensajes. Puede servir de reserva.

Las fotos no salen del navegador hasta que tu app las guarda.

## Carpetas

- `docs/`: el código del escáner, y lo que publica GitHub Pages.
- `gas/EscanerUtils.html` y `gas/EscanerMotor.html`: lo que se copia en Apps Script. `EscanerMotor` se genera a partir de `docs/`.
- `gas/Codigo.gs` y `gas/Index.html`: una app de ejemplo.
- `empaquetar/`: genera `EscanerMotor.html`. Después de cambiar algo en `docs/`: `cd empaquetar && npm install && npm run empaquetar`.

## Usarlo en una app

1. Crea dos archivos HTML, `EscanerUtils` y `EscanerMotor`, y pega su contenido.
2. En un archivo `.gs`:

```js
function motorEscaner() { return HtmlService.createHtmlOutputFromFile('EscanerMotor').getContent(); }
```

3. En tu página, que tiene que ser una plantilla, incluye solo `EscanerUtils`:

```html
<?!= HtmlService.createHtmlOutputFromFile('EscanerUtils').getContent() ?>
```

4. Llama siempre desde un clic, o el navegador no deja abrir la pestaña:

```js
const a = await Escaner.escanear();                // null si se cancela
// a.pdf, a.pdfBase64 y a.paginas: [{ blob, ancho, alto }]
const fotos = await Escaner.fotos({ maximo: 5 });  // [{ blob, ancho, alto }] o null
```

El resto de opciones están explicadas al principio de `EscanerUtils.html`. Al actualizar, cambia los dos archivos a la vez.

## Publicarlo en GitHub Pages, como reserva

1. En **Settings > Pages**, elige **Deploy from a branch**, rama `main`, carpeta `/docs`, y guarda.
2. En la app: `Escaner.configurar({ reserva: 'https://ajgarriferrandez.github.io/escaner-albaranes/' })`. Se usa si no se puede cargar `EscanerMotor`, o siempre con `Escaner.escanear({ soloReserva: true })`.

## Software de terceros

[Scanic](https://github.com/marquaye/scanic) 2.0.0 y los pesos de `scanic-ml` 0.3.0, ambos con licencia MIT (`docs/LICENCIA-scanic.txt`).
