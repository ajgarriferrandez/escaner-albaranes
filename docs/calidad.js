// Avisa de fotos que probablemente no se lean bien.

/** Mide la foto recortada: nitidez (0 a 1, o null si apenas hay texto), nivel del papel (0 a 255) y parte quemada por reflejos. */
export function medirCalidad(lienzo) {
  // Siempre al mismo tamaño, para que la nitidez dependa del documento y no de la cámara.
  const k = Math.min(1, 1000 / Math.min(lienzo.width, lienzo.height));
  const w = Math.round(lienzo.width * k), h = Math.round(lienzo.height * k);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(lienzo, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h), hist = new Uint32Array(256);
  let quemados = 0;
  for (let i = 0; i < g.length; i++) {
    const j = i * 4;
    g[i] = d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11;
    hist[g[i] | 0]++;
    if (d[j] > 250 && d[j + 1] > 250 && d[j + 2] > 250) quemados++;
  }
  let papel = 0;
  for (let s = 0; papel < 255 && s < g.length / 2; papel++) s += hist[papel];

  // Nitidez: qué parte del salto entre papel y tinta ocurre de un píxel al siguiente.
  const bordes = [];
  const R = 6, minimo = papel * 0.25;
  const mx = Math.round(w * 0.05), my = Math.round(h * 0.05);
  for (let y = my; y < h - my; y += 3) for (let i = mx; i < w - mx; i += 2) {
    const p = y * w + i;
    for (const paso of [1, w]) {
      const salto = Math.abs(g[p + paso] - g[p]);
      if (salto < 6 || salto < Math.abs(g[p] - g[p - paso]) || salto < Math.abs(g[p + 2 * paso] - g[p + paso])) continue;
      let a = 255, b = 0;
      for (let q = -R; q <= R; q++) { const v = g[p + q * paso]; if (v < a) a = v; if (v > b) b = v; }
      if (b - a > minimo) bordes.push(salto / (b - a));
    }
  }
  bordes.sort((a, b) => a - b);
  const nitidez = bordes.length > 200 ? bordes[Math.floor(bordes.length * 0.7)] : null;
  // En un papel ya muy claro, rozar el blanco no indica reflejo.
  return { nitidez, papel, quemado: papel < 200 ? quemados / g.length : 0 };
}

/** Devuelve un aviso para la persona, o null si la foto parece buena. */
export function revisarCalidad(lienzo) {
  const { nitidez, papel, quemado } = medirCalidad(lienzo);
  if (papel < 70) return 'Ha salido oscura. Repítela con más luz';
  if (nitidez === null) return 'Apenas se distingue texto. Comprueba la foto';
  if (nitidez < NITIDEZ_MINIMA) return 'Parece movida o desenfocada. Mejor repítela';
  if (quemado > 0.015) return 'Hay un reflejo. Comprueba que no tape ningún dato';
  return null;
}

const NITIDEZ_MINIMA = 0.24;
