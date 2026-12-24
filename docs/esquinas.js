// Editor de esquinas: arrastrar cada esquina con el dedo, con una lupa que muestra el punto exacto.
const LADOS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const NOMBRES = ['superior izquierda', 'superior derecha', 'inferior derecha', 'inferior izquierda'];
const AUMENTO = 2.5; // respecto a lo que se ve en pantalla, no respecto a los píxeles de la foto
const LUPA = 130;
const MARGEN = 22; // deja sitio para agarrar esquinas pegadas al borde de la foto

/**
 * @param {{contenedor: HTMLElement, foto: HTMLCanvasElement, esquinas?: object, color?: string}} opciones
 */
export function editarEsquinas({ contenedor, foto, esquinas, color = '#ffd23f' }) {
  const W = foto.width, H = foto.height;
  const q = LADOS.map((l, i) => (esquinas
    ? { x: Math.max(0, Math.min(W, esquinas[l].x)), y: Math.max(0, Math.min(H, esquinas[l].y)) }
    : { x: W * (i === 0 || i === 3 ? 0.1 : 0.9), y: H * (i < 2 ? 0.1 : 0.9) }));

  const lienzo = document.createElement('canvas');
  lienzo.className = 'esc-lienzo';
  const ctx = lienzo.getContext('2d');
  contenedor.replaceChildren(lienzo);

  // La foto se reduce una sola vez: redibujarla entera en cada movimiento va a tirones.
  const mini = document.createElement('canvas');
  let ancho = 0, alto = 0, escala = 1, ox = 0, oy = 0, dpr = 1, activa = -1, agarre = null;

  function medir() {
    ancho = contenedor.clientWidth;
    alto = contenedor.clientHeight;
    if (!ancho || !alto) return;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    lienzo.width = Math.round(ancho * dpr);
    lienzo.height = Math.round(alto * dpr);
    escala = Math.min((ancho - 2 * MARGEN) / W, (alto - 2 * MARGEN) / H);
    ox = (ancho - W * escala) / 2;
    oy = (alto - H * escala) / 2;
    mini.width = Math.max(1, Math.round(W * escala * dpr));
    mini.height = Math.max(1, Math.round(H * escala * dpr));
    const m = mini.getContext('2d');
    m.imageSmoothingQuality = 'high';
    m.drawImage(foto, 0, 0, mini.width, mini.height);
    dibujar();
  }

  const aPantalla = (p) => ({ x: ox + p.x * escala, y: oy + p.y * escala });
  const trazar = (puntos) => {
    ctx.beginPath();
    puntos.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y));
    ctx.closePath();
  };

  function dibujar() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);
    ctx.drawImage(mini, ox, oy, W * escala, H * escala);
    const p = q.map(aPantalla);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, W * escala, H * escala);
    p.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](v.x, v.y));
    ctx.closePath();
    ctx.fillStyle = 'rgba(10,12,14,.5)';
    ctx.fill('evenodd');
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    trazar(p);
    ctx.stroke();
    p.forEach((v, i) => {
      ctx.beginPath();
      ctx.arc(v.x, v.y, 11, 0, 2 * Math.PI);
      // La esquina que se mueve queda hueca para no tapar el papel.
      if (i !== activa) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill(); }
      ctx.stroke();
    });
    if (activa >= 0) lupa(p[activa]);
  }

  function lupa(v) {
    const r = LUPA / 2;
    // Siempre arriba, en el lado contrario al dedo.
    const cx = v.x < ancho / 2 ? ancho - r - 10 : r + 10, cy = r + 10;
    const k = escala * AUMENTO, c = q[activa];
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.fillStyle = '#101214';
    ctx.fill();
    ctx.clip();
    // Solo el trozo de foto que cabe en la lupa.
    const lado = LUPA / k;
    const x0 = Math.max(0, c.x - lado / 2), y0 = Math.max(0, c.y - lado / 2);
    const x1 = Math.min(W, c.x + lado / 2), y1 = Math.min(H, c.y + lado / 2);
    if (x1 > x0 && y1 > y0) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(foto, x0, y0, x1 - x0, y1 - y0, cx + (x0 - c.x) * k, cy + (y0 - c.y) * k, (x1 - x0) * k, (y1 - y0) * k);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    trazar(q.map((p) => ({ x: cx + (p.x - c.x) * k, y: cy + (p.y - c.y) * k })));
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, 2 * Math.PI);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function valido() {
    // Cuadrilátero convexo y sin cruces.
    let signo = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(z) < 1 || (signo && Math.sign(z) !== signo)) return false;
      signo = Math.sign(z);
    }
    return true;
  }

  function mover(i, x, y) {
    const antes = q[i];
    q[i] = { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)) };
    if (!valido()) q[i] = antes;
    dibujar();
  }

  const punto = (e) => {
    const r = lienzo.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  lienzo.onpointerdown = (e) => {
    if (activa >= 0) return;
    const t = punto(e);
    const d = q.map((c) => { const p = aPantalla(c); return Math.hypot(p.x - t.x, p.y - t.y); });
    const cerca = d.indexOf(Math.min(...d));
    if (d[cerca] > 70) return;
    e.preventDefault();
    lienzo.setPointerCapture(e.pointerId);
    activa = cerca;
    const p = aPantalla(q[cerca]);
    // La esquina no salta al dedo: conserva la distancia con la que se agarró y se mueve igual que él.
    agarre = { id: e.pointerId, dx: p.x - t.x, dy: p.y - t.y };
    dibujar();
  };
  lienzo.onpointermove = (e) => {
    if (activa < 0 || e.pointerId !== agarre.id) return;
    const t = punto(e);
    mover(activa, (t.x + agarre.dx - ox) / escala, (t.y + agarre.dy - oy) / escala);
  };
  lienzo.onpointerup = lienzo.onpointercancel = (e) => {
    if (activa < 0 || e.pointerId !== agarre.id) return;
    activa = -1;
    dibujar();
  };

  // Con teclado: un botón por esquina y flechas.
  const teclas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  NOMBRES.forEach((nombre, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'esc-oculto';
    b.setAttribute('aria-label', `Esquina ${nombre}. Muévela con las flechas`);
    b.onfocus = () => { activa = i; dibujar(); };
    b.onblur = () => { activa = -1; dibujar(); };
    b.onkeydown = (e) => {
      const t = teclas[e.key];
      if (!t) return;
      e.preventDefault();
      const paso = (e.shiftKey ? 10 : 1) / escala;
      mover(i, q[i].x + t[0] * paso, q[i].y + t[1] * paso);
    };
    contenedor.append(b);
  });

  const observador = new ResizeObserver(medir);
  observador.observe(contenedor);
  medir();

  return {
    leer: () => Object.fromEntries(LADOS.map((l, i) => [l, { ...q[i] }])),
    quitar() { observador.disconnect(); contenedor.replaceChildren(); },
  };
}
