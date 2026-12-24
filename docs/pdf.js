// Crea un PDF con una imagen JPEG por página. Sin dependencias.
const A4 = [595.28, 841.89];

/** @param {{blob: Blob, ancho: number, alto: number}[]} paginas  @returns {Promise<Blob>} */
export async function crearPdf(paginas) {
  const partes = [], posiciones = [];
  let total = 0;
  const texto = new TextEncoder();
  const poner = (d) => {
    const b = typeof d === 'string' ? texto.encode(d) : d;
    partes.push(b);
    total += b.length;
  };
  const objeto = (n, cuerpo) => {
    posiciones[n] = total;
    poner(`${n} 0 obj\n${cuerpo}\nendobj\n`);
  };
  const flujo = (n, dic, datos) => {
    posiciones[n] = total;
    poner(`${n} 0 obj\n<< ${dic} /Length ${datos.length} >>\nstream\n`);
    poner(datos);
    poner('\nendstream\nendobj\n');
  };

  poner('%PDF-1.4\n');
  poner(new Uint8Array([37, 226, 227, 207, 211, 10])); // marca de archivo binario
  objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);

  for (let i = 0; i < paginas.length; i++) {
    const { blob, ancho, alto } = paginas[i];
    const n = 3 + i * 3;
    const [w, h] = medida(ancho, alto).map((v) => v.toFixed(2));
    objeto(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /F ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    flujo(n + 1, `/Type /XObject /Subtype /Image /Width ${ancho} /Height ${alto} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      new Uint8Array(await blob.arrayBuffer()));
    flujo(n + 2, '', texto.encode(`q ${w} 0 0 ${h} 0 0 cm /F Do Q`));
  }

  const inicio = total, cantidad = posiciones.length;
  poner(`xref\n0 ${cantidad}\n0000000000 65535 f \n`);
  for (let n = 1; n < cantidad; n++) poner(`${String(posiciones[n]).padStart(10, '0')} 00000 n \n`);
  poner(`trailer\n<< /Size ${cantidad} /Root 1 0 R >>\nstartxref\n${inicio}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}

// Si la proporción es casi la de un A4 se usa A4 exacto; si no (tickets, medias hojas), la de la imagen.
function medida(ancho, alto) {
  const tumbada = ancho > alto;
  const [corto, largo] = tumbada ? [alto, ancho] : [ancho, alto];
  const proporcion = largo / corto;
  const c = Math.abs(proporcion - Math.SQRT2) < 0.06 ? A4[0] : Math.min(A4[0], A4[1] / proporcion);
  const l = c === A4[0] && Math.abs(proporcion - Math.SQRT2) < 0.06 ? A4[1] : c * proporcion;
  return tumbada ? [l, c] : [c, l];
}
