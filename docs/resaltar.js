// Resaltado del texto: endereza los renglones, quita sombras, blanquea el fondo y sube el contraste.
// Conserva el color, para que se distingan sellos y firmas.

const PAPEL = 200; // Nivel que representa el blanco del papel en los datos preparados

/** Analiza el documento recortado. El resultado se pasa a pintar(), que es rápido y se puede repetir. */
export function preparar(origen) {
  const w = origen.width, h = origen.height, n = w * h;
  const recto = enderezarRenglones(origen);
  const px = recto.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const { datos: f, ancho: fw, alto: fh } = estimarFondo(recto);

  // Divide cada píxel entre el color del papel en ese punto: el papel queda en 1 y las sombras desaparecen.
  const luz = new Float32Array(n);
  const color = new Uint8ClampedArray(n * 3);
  for (let y = 0, i = 0; y < h; y++) {
    const gy = Math.max(0, Math.min(fh - 1.001, ((y + 0.5) * fh) / h - 0.5));
    const y0 = gy | 0, ty = gy - y0;
    for (let x = 0; x < w; x++, i++) {
      const gx = Math.max(0, Math.min(fw - 1.001, ((x + 0.5) * fw) / w - 0.5));
      const x0 = gx | 0, tx = gx - x0;
      const a = (y0 * fw + x0) * 3, b = a + fw * 3;
      for (let c = 0; c < 3; c++) {
        const base = (f[a + c] * (1 - tx) + f[a + 3 + c] * tx) * (1 - ty) + (f[b + c] * (1 - tx) + f[b + 3 + c] * tx) * ty;
        const v = Math.min(1.1, px[i * 4 + c] / base);
        color[i * 3 + c] = v * PAPEL;
        luz[i] += v * (c === 0 ? 0.3 : c === 1 ? 0.59 : 0.11);
      }
    }
  }
  const { negro, blanco } = niveles(luz);
  const suave = desenfocar(luz, w, h, Math.max(1, Math.round(Math.min(w, h) / 700)));
  const nitida = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) nitida[i] = (luz[i] + (luz[i] - suave[i]) * 0.8) * PAPEL;
  return { w, h, color, nitida, negro, blanco };
}

/**
 * Dibuja el documento resaltado y devuelve un canvas.
 * contraste: de -1 (texto más claro) a 1 (más oscuro). grises: sin color.
 */
export function pintar({ w, h, color, nitida, negro, blanco }, { contraste = 0, grises = false } = {}) {
  const sal = document.createElement('canvas');
  sal.width = w;
  sal.height = h;
  const ctx = sal.getContext('2d');
  const img = ctx.createImageData(w, h), px = img.data;
  const n0 = negro + contraste * 0.2, b0 = Math.max(n0 + 0.12, blanco + contraste * (contraste > 0 ? 0.08 : 0.2));
  const curva = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = Math.max(0, Math.min(1, (i / PAPEL - n0) / (b0 - n0)));
    curva[i] = v * v * (3 - 2 * v);
  }
  const claro = new Uint8Array(w * h);
  for (let i = 0; i < claro.length; i++) {
    const v = curva[nitida[i]], j = i * 3, k = i * 4;
    claro[i] = v > 0.97 ? 1 : 0;
    // El tinte se conserva solo donde hay tinta.
    const t = grises ? 0 : (1.4 * (1 - v)) / PAPEL;
    const l = color[j] * 0.3 + color[j + 1] * 0.59 + color[j + 2] * 0.11;
    px[k] = (v + (color[j] - l) * t) * 255;
    px[k + 1] = (v + (color[j + 1] - l) * t) * 255;
    px[k + 2] = (v + (color[j + 2] - l) * t) * 255;
    px[k + 3] = 255;
  }
  limpiarBordes(px, claro, w, h);
  ctx.putImageData(img, 0, 0);
  return sal;
}

// Color del papel en una rejilla pequeña: un cierre morfológico salta por encima del texto y respeta las sombras.
function estimarFondo(c) {
  const k = 200 / Math.min(c.width, c.height);
  const ancho = Math.max(2, Math.round(c.width * k)), alto = Math.max(2, Math.round(c.height * k));
  const m = document.createElement('canvas');
  m.width = ancho;
  m.height = alto;
  const x = m.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, ancho, alto);
  const d = x.getImageData(0, 0, ancho, alto).data;
  const datos = new Float32Array(ancho * alto * 3);
  for (let c3 = 0; c3 < 3; c3++) {
    let p = new Float32Array(ancho * alto);
    for (let i = 0; i < p.length; i++) p[i] = d[i * 4 + c3];
    const ordenado = Float32Array.from(p).sort();
    // Sin este mínimo, una franja negra impresa se tomaría por papel y saldría blanca.
    const minimo = ordenado[Math.floor(p.length * 0.9)] * 0.45;
    p = extremo(extremo(p, ancho, alto, 6, Math.max), ancho, alto, 6, Math.min);
    p = desenfocar(p, ancho, alto, 2);
    for (let i = 0; i < p.length; i++) datos[i * 3 + c3] = Math.max(minimo, p[i], 1);
  }
  return { datos, ancho, alto };
}

// Punto negro y punto blanco según la tinta y el grano de esta foto.
function niveles(luz) {
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < luz.length; i += 3) { hist[Math.max(0, Math.min(255, (luz[i] * 230) | 0))]++; total++; }
  const percentil = (p) => {
    let s = 0;
    for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= total * p) return i / 230; }
    return 1;
  };
  const papel = percentil(0.5);
  const tinta = percentil(0.01);
  const negro = Math.max(0.1, Math.min(papel - 0.3, tinta + 0.05));
  const blanco = Math.max(negro + 0.2, papel - 0.06);
  return { negro, blanco };
}

// Borra lo oscuro que entra desde el borde (mesa, tela), sin pasar de un margen estrecho.
function limpiarBordes(px, claro, w, h) {
  const margen = Math.round(Math.min(w, h) * 0.025);
  const visto = new Uint8Array(w * h);
  const pila = [];
  const probar = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    if (Math.min(x, y, w - 1 - x, h - 1 - y) > margen) return;
    const i = y * w + x;
    if (visto[i] || claro[i]) return;
    visto[i] = 1;
    pila.push(i);
  };
  for (let x = 0; x < w; x++) for (let g = 0; g < 3; g++) { probar(x, g); probar(x, h - 1 - g); }
  for (let y = 0; y < h; y++) for (let g = 0; g < 3; g++) { probar(g, y); probar(w - 1 - g, y); }
  while (pila.length) {
    const i = pila.pop(), x = i % w, y = (i / w) | 0;
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) probar(x + dx, y + dy);
  }
}

// ---------- Renglones ----------

// Mide la inclinación de los renglones arriba y abajo y la corrige columna a columna.
function enderezarRenglones(c) {
  const w = c.width, h = c.height;
  const sal = document.createElement('canvas');
  sal.width = w;
  sal.height = h;
  const x = sal.getContext('2d', { willReadFrequently: true });
  const [arriba, abajo] = inclinaciones(c);
  x.drawImage(c, 0, 0);
  if (Math.abs(arriba) < 0.003 && Math.abs(abajo) < 0.003) return sal;

  const o = x.getImageData(0, 0, w, h), d = x.createImageData(w, h);
  const a = o.data, b = d.data;
  for (let y = 0; y < h; y++) {
    const pend = arriba + (abajo - arriba) * Math.max(0, Math.min(1, (y / h - 0.25) / 0.5));
    for (let i = 0; i < w; i++) {
      const sy = Math.max(0, Math.min(h - 1.001, y + (i - w / 2) * pend));
      const y0 = sy | 0, t = sy - y0, p = (y0 * w + i) * 4, q = p + w * 4, r = (y * w + i) * 4;
      b[r] = a[p] * (1 - t) + a[q] * t;
      b[r + 1] = a[p + 1] * (1 - t) + a[q + 1] * t;
      b[r + 2] = a[p + 2] * (1 - t) + a[q + 2] * t;
      b[r + 3] = 255;
    }
  }
  x.putImageData(d, 0, 0);
  return sal;
}

function inclinaciones(c) {
  const k = Math.min(1, 600 / c.width);
  const w = Math.round(c.width * k), h = Math.round(c.height * k);
  const m = document.createElement('canvas');
  m.width = w;
  m.height = h;
  const x = m.getContext('2d', { willReadFrequently: true });
  x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  // Solo la tinta: lo que es más oscuro que su entorno. Se dejan fuera los bordes.
  const s = desenfocar(g, w, h, 8);
  const mx = Math.round(w * 0.05), my = Math.round(h * 0.03);
  const tinta = [];
  for (let y = my; y < h - my; y++) for (let i = mx; i < w - mx; i++) {
    const v = s[y * w + i] - g[y * w + i];
    if (v > 12) tinta.push(i - w / 2, y, Math.min(v, 60));
  }
  const nota = (pend, y0, y1) => {
    const filas = new Float32Array(h + 2 * w);
    for (let i = 0; i < tinta.length; i += 3) {
      if (tinta[i + 1] < y0 || tinta[i + 1] > y1) continue;
      filas[Math.round(tinta[i + 1] - tinta[i] * pend) + w] += tinta[i + 2];
    }
    let t = 0;
    for (let i = 1; i < filas.length; i++) t += (filas[i] - filas[i - 1]) ** 2;
    return t;
  };
  const medir = (y0, y1, centro, radio) => {
    let mejor = centro, maxima = nota(centro, y0, y1);
    const inicial = maxima;
    for (let p = centro - radio; p <= centro + radio; p += 0.002) {
      const v = nota(p, y0, y1);
      if (v > maxima) { maxima = v; mejor = p; }
    }
    return maxima > inicial * 1.08 ? mejor : centro;
  };
  const global = medir(0, h, 0, 0.09);
  return [medir(0, h / 2, global, 0.025), medir(h / 2, h, global, 0.025)];
}

// ---------- Filtros ----------

function desenfocar(p, w, h, r) {
  return cajas(cajas(p, w, h, r), w, h, r);
}

function cajas(p, w, h, r) {
  const t = new Float32Array(p.length), s = new Float32Array(p.length), l = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const f = y * w;
    let a = p[f] * (r + 1);
    for (let i = 1; i <= r; i++) a += p[f + Math.min(w - 1, i)];
    for (let x = 0; x < w; x++) {
      t[f + x] = a / l;
      a += p[f + Math.min(w - 1, x + r + 1)] - p[f + Math.max(0, x - r)];
    }
  }
  const a = new Float32Array(w);
  for (let x = 0; x < w; x++) a[x] = t[x] * (r + 1);
  for (let i = 1; i <= r; i++) { const f = Math.min(h - 1, i) * w; for (let x = 0; x < w; x++) a[x] += t[f + x]; }
  for (let y = 0; y < h; y++) {
    const f = y * w, e = Math.min(h - 1, y + r + 1) * w, q = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) { s[f + x] = a[x] / l; a[x] += t[e + x] - t[q + x]; }
  }
  return s;
}

// Máximo o mínimo en una ventana cuadrada de radio r.
function extremo(p, w, h, r, elegir) {
  const t = new Float32Array(p.length), s = new Float32Array(p.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = p[y * w + x];
    for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) m = elegir(m, p[y * w + i]);
    t[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = t[y * w + x];
    for (let i = Math.max(0, y - r); i <= Math.min(h - 1, y + r); i++) m = elegir(m, t[i * w + x]);
    s[y * w + x] = m;
  }
  return s;
}
