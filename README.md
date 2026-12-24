# Escáner de albaranes para Google Apps Script

Google Apps Script no permite usar la cámara dentro de sus páginas. Por eso el escáner es una página aparte, en GitHub Pages. Tu app de GAS la abre en otra pestaña y recibe un PDF con todas las páginas ya recortadas.

- `docs/`: el escáner (cámara, detección de bordes, ajuste de esquinas, perspectiva y resaltado del texto).
- `gas/`: los tres archivos que se copian en Apps Script.

Las fotos pasan directamente del escáner a tu app dentro del navegador. No se suben a GitHub.

## Publicar el escáner

1. Sube este contenido a un repositorio público llamado `escaner-albaranes`.
2. En **Settings > Pages**, elige **Deploy from a branch**, rama `main`, carpeta `/docs`, y guarda.
3. En un par de minutos el escáner estará en `https://ajgarriferrandez.github.io/escaner-albaranes/`. Ábrelo en el móvil para probar la cámara sin GAS.

## Conectarlo con Apps Script

1. En [script.new](https://script.new), pega `gas/Codigo.gs`.
2. Crea dos archivos HTML, `Index` y `EscanerCliente`, y pega su contenido.
3. **Implementar > Nueva implementación > Aplicación web**. Con **Ejecutar como: yo**, todos los PDF van a tu Drive. En quién tiene acceso, elige solo a quien deba usarla.
4. La primera vez, Google pide permiso para acceder a Drive.

Los PDF se guardan en una carpeta de Drive llamada `Albaranes`, que se crea sola.

## Insertarlo en un Google Site

En el Site, **Insertar > Incorporar** y pega la dirección de la aplicación web. El escáner se abre en otra pestaña. Si el Site no recibiera el PDF, el escáner permite guardarlo en el móvil y la app tiene la opción **Subir un PDF ya guardado**.

## Usarlo en otra app

Añade `EscanerCliente` al proyecto, inclúyelo en tu página como hace `Index` y llama desde un clic:

```js
const albaran = await Escaner.escanear(ESCANER_URL); // null si se cancela
// albaran.pdf, albaran.pdfBase64 y albaran.paginas, con las imágenes sueltas
```

## Software de terceros

[Scanic](https://github.com/marquaye/scanic) 2.0.0 y los pesos de `scanic-ml` 0.3.0, ambos con licencia MIT (`docs/LICENCIA-scanic.txt`).
