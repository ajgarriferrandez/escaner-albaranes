// Detección del documento: localiza las cuatro esquinas del papel en una imagen.
import { Scanner, extractDocument } from './scanic.js';

// Los pesos del detector van dentro de la página si es la de Apps Script (EscanerMotor.html); si no, en un archivo aparte.
const ml = { minScore: 0.6, ...(document.getElementById('pesos') ? { modelBytes: leerPesos(), modelUrl: 'pesos' } : { assetBaseUrl: new URL('./', import.meta.url).href }) };
const LADOS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

const neuronal = new Scanner({ mode: 'detect', detector: 'ml', ml });
const clasico = new Scanner({ mode: 'detect' });

/** Detección rápida para el vídeo en directo. Devuelve las esquinas o null. */
export async function detectarRapido(imagen) {
  try {
    const r = await neuronal.scan(imagen);
    return r.success ? r.corners : null;
  } catch {
    // Si el modelo no carga (red, navegador antiguo) sigue el detector clásico.
    const r = await clasico.scan(imagen, { minDetectionConfidence: 0.5 });
    return r.success ? r.corners : null;
  }
}

// Lo que mira el detector. Dándoselo ya a esta medida no tiene que reducir nada.
const LADO_RED = 224;
let copiado = null; // siempre la misma memoria, para no pedirla en cada fotograma

/**
 * Pone el fotograma de ahora en un canvas de 224 x 224, listo para detectarRapido, sin dibujar el vídeo.
 * Al dibujar un vídeo en un canvas, Chrome guarda cada fotograma entero: en unos segundos son cientos de MB.
 * Devuelve false si el navegador no sabe hacerlo; entonces hay que dibujarlo.
 */
export async function copiarFotograma(video, destino) {
  if (!window.VideoFrame) return false;
  const w = video.videoWidth, h = video.videoHeight, formato = { format: 'RGBA' };
  const fotograma = new VideoFrame(video);
  let salto, desde;
  try {
    const { width, height } = fotograma.visibleRect;
    // Si viene girado o no sabe convertirlo a RGBA, no vale.
    if (width !== w || height !== h || fotograma.rotation || fotograma.flip || fotograma.allocationSize(formato) !== w * h * 4) return false;
    if (!copiado || copiado.length < w * h * 4) copiado = new Uint8Array(w * h * 4);
    [{ stride: salto, offset: desde }] = await fotograma.copyTo(copiado, formato);
  } finally { fotograma.close(); }

  if (destino.width !== LADO_RED) destino.width = LADO_RED;
  if (destino.height !== LADO_RED) destino.height = LADO_RED;
  const ctx = destino.getContext('2d', { willReadFrequently: true }), salida = ctx.createImageData(LADO_RED, LADO_RED), { data } = salida;
  // Cada punto es la media de 16 repartidos por su zona.
  const xs = Array.from({ length: LADO_RED * 4 }, (_, i) => Math.floor(((i + 0.5) * w) / (LADO_RED * 4)) * 4);
  for (let y = 0, d = 0; y < LADO_RED; y++) {
    const filas = [0, 1, 2, 3].map((i) => desde + Math.floor(((y * 4 + i + 0.5) * h) / (LADO_RED * 4)) * salto);
    for (let x = 0; x < LADO_RED * 4; x += 4, d += 4) {
      let rojo = 0, verde = 0, azul = 0;
      for (const fila of filas) {
        for (let i = x; i < x + 4; i++) {
          const p = fila + xs[i];
          rojo += copiado[p];
          verde += copiado[p + 1];
          azul += copiado[p + 2];
        }
      }
      data[d] = rojo >> 4;
      data[d + 1] = verde >> 4;
      data[d + 2] = azul >> 4;
      data[d + 3] = 255;
    }
  }
  ctx.putImageData(salida, 0, 0);
  return true;
}

/** Detección para la foto: compara los dos detectores y elige el contorno con mejor borde. */
export async function detectarPreciso(lienzo) {
  const k = Math.min(1, 1000 / Math.max(lienzo.width, lienzo.height));
  const c = document.createElement('canvas');
  c.width = Math.round(lienzo.width * k);
  c.height = Math.round(lienzo.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(lienzo, 0, 0, c.width, c.height);

  const [a, b] = [await neuronal.scan(c).catch(() => null), await clasico.scan(c).catch(() => null)];
  const candidatos = [];
  if (a && a.success) candidatos.push(a.corners);
  if (b && b.success && b.isValid) candidatos.push(b.corners);
  if (!candidatos.length) return null;

  let mejor = candidatos[0];
  if (candidatos.length === 2) {
    const px = ctx.getImageData(0, 0, c.width, c.height);
    const [na, nb] = candidatos.map((q) => apoyo(px, q));
    // Un contorno bastante menor suele ser una tabla dentro del propio albarán.
    if (nb > na + 0.1 && area(candidatos[1]) > 0.85 * area(candidatos[0])) mejor = candidatos[1];
  }
  return Object.fromEntries(LADOS.map((l) => [l, { x: mejor[l].x / k, y: mejor[l].y / k }]));
}

function area(q) {
  return Math.abs(LADOS.reduce((t, l, i) => {
    const p = q[l], s = q[LADOS[(i + 1) % 4]];
    return t + p.x * s.y - s.x * p.y;
  }, 0)) / 2;
}

// Fracción del contorno, en su lado más débil, que coincide con un salto de brillo.
function apoyo({ data, width, height }, q) {
  const gris = (x, y) => {
    x = Math.max(0, Math.min(width - 1, Math.round(x)));
    y = Math.max(0, Math.min(height - 1, Math.round(y)));
    const i = (y * width + x) * 4;
    return data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
  };
  let minimo = 1;
  for (let l = 0; l < 4; l++) {
    const p = q[LADOS[l]], s = q[LADOS[(l + 1) % 4]];
    const largo = Math.hypot(s.x - p.x, s.y - p.y) || 1;
    const nx = -(s.y - p.y) / largo, ny = (s.x - p.x) / largo;
    let aciertos = 0;
    for (let i = 1; i < 40; i++) {
      const x = p.x + ((s.x - p.x) * i) / 40, y = p.y + ((s.y - p.y) * i) / 40;
      let salto = 0;
      for (let d = -4; d <= 4; d++) {
        salto = Math.max(salto, Math.abs(gris(x + nx * (d + 2), y + ny * (d + 2)) - gris(x + nx * (d - 2), y + ny * (d - 2))));
      }
      if (salto > 10) aciertos++;
    }
    minimo = Math.min(minimo, aciertos / 39);
  }
  return minimo;
}

/** Recorta el documento y corrige la perspectiva. Devuelve un canvas. */
export async function enderezar(lienzo, esquinas) {
  const r = await extractDocument(lienzo, esquinas, { output: 'canvas' });
  if (!r.success || !r.output) throw new Error(r.message || 'No se ha podido recortar el documento');
  return r.output;
}

// Los pesos vienen en base64 y con 16 bits por número, para que ocupen la mitad. El detector los quiere de 32.
function leerPesos() {
  const nodo = document.getElementById('pesos');
  const bytes = Uint8Array.from(atob(nodo.textContent), (c) => c.charCodeAt(0));
  nodo.remove(); // más de 1 MB de texto que ya no hace falta
  const cortos = new Uint16Array(bytes.buffer), largos = new Float32Array(cortos.length);
  for (let i = 0; i < cortos.length; i++) {
    const v = cortos[i], exponente = (v >> 10) & 31, resto = v & 1023;
    largos[i] = (v & 32768 ? -1 : 1) * (exponente ? 2 ** (exponente - 15) * (1 + resto / 1024) : (2 ** -14 * resto) / 1024);
  }
  return new Uint8Array(largos.buffer);
}
