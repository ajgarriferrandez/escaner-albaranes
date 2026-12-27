// Junta todo el escáner (docs/) en un solo archivo para Apps Script: gas/EscanerMotor.html
// Uso: npm install && npm run empaquetar
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const docs = new URL('../docs/', import.meta.url).pathname, gas = new URL('../gas/', import.meta.url).pathname;

const { outputFiles } = await build({
  entryPoints: [`${docs}pagina.js`], bundle: true, write: false, format: 'iife', minify: true, charset: 'utf8', target: 'es2021',
  lineLimit: 500, // las líneas larguísimas atascan el editor de Apps Script
  legalComments: 'none',
  define: { 'import.meta.url': '""' },
  // El detector trae tres versiones de su código compilado. La sencilla vale para todos los navegadores.
  plugins: [{ name: 'un-solo-wasm', setup: (b) => b.onResolve({ filter: /wasm_nn_(st|mt)_relaxed_base64/ }, () => ({ path: `${docs}scanic-wasm_nn_st_simd_base64.js` })) }],
});
const codigo = outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const estilo = (await readFile(`${docs}escaner.css`, 'utf8')).trim();
const licencia = (await readFile(`${docs}LICENCIA-scanic.txt`, 'utf8')).trim();
const pesos = enCorto(await readFile(`${docs}doccornernet_lean.bin`)).toString('base64').replace(/.{500}/g, '$&\n');

const cuerpo = `<style>
${estilo}
</style>
</head>
<body>
<main id="escaner"></main>
<script type="text/plain" id="pesos">
${pesos}
</script>
<script>
${codigo.trim()}
</script>
</body>
</html>
`;
const version = createHash('sha256').update(cuerpo).digest('hex').slice(0, 10);
await writeFile(`${gas}EscanerMotor.html`, `<!DOCTYPE html>
<html lang="es" data-version="${version}">
<!--
Escáner de albaranes. Este archivo se genera: no lo edites. Código legible: https://github.com/ajgarriferrandez/escaner-albaranes
Incluye Scanic 2.0.0 y los pesos de scanic-ml 0.3.0:
${licencia}
-->
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Escáner</title>
${cuerpo}`);

// La versión que espera EscanerUtils: así sabe si la copia guardada en el móvil sigue valiendo.
const utiles = `${gas}EscanerUtils.html`;
await writeFile(utiles, (await readFile(utiles, 'utf8')).replace(/const VERSION = '[^']*'/, `const VERSION = '${version}'`));
console.log(`EscanerMotor.html, versión ${version}`);

// De 32 a 16 bits por número: la mitad de tamaño y las esquinas cambian menos de una décima de píxel.
function enCorto(archivo) {
  const largos = new Float32Array(archivo.buffer.slice(archivo.byteOffset, archivo.byteOffset + archivo.length));
  const bits = new Uint32Array(1), numero = new Float32Array(bits.buffer);
  return Buffer.from(Uint16Array.from(largos, (v) => {
    numero[0] = v;
    const signo = (bits[0] >>> 16) & 32768, exponente = ((bits[0] >>> 23) & 255) - 127;
    if (exponente > 15) throw new Error('Peso demasiado grande para 16 bits');
    const m = Math.abs(v);
    // El redondeo puede subir de exponente; al sumar, eso sale solo.
    return signo | (exponente < -14 ? Math.round(m * 2 ** 24) : ((exponente + 15) << 10) + Math.round((m / 2 ** exponente - 1) * 1024));
  }).buffer);
}
