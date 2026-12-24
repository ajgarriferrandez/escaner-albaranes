// Ampliar y mover una imagen con los dedos: pellizco, arrastre y doble toque.
export function ampliable(zona) {
  let escala = 1, dx = 0, dy = 0, elemento = null, toque = 0;
  const dedos = new Map();

  const pintar = () => {
    const mx = (zona.clientWidth * (escala - 1)) / 2, my = (zona.clientHeight * (escala - 1)) / 2;
    dx = Math.max(-mx, Math.min(mx, dx));
    dy = Math.max(-my, Math.min(my, dy));
    if (elemento) elemento.style.transform = `translate(${dx}px,${dy}px) scale(${escala})`;
  };
  // Cambia la escala dejando quieto el punto (x, y), medido desde el centro de la zona.
  const escalar = (nueva, x, y) => {
    nueva = Math.max(1, Math.min(8, nueva));
    dx = x - ((x - dx) * nueva) / escala;
    dy = y - ((y - dy) * nueva) / escala;
    escala = nueva;
  };
  const punto = (e) => {
    const r = zona.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const medir = () => {
    const [a, b] = [...dedos.values()];
    return b
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
      : { x: a.x, y: a.y, d: 0 };
  };

  let movido = 0;
  const bajar = (e) => {
    if (dedos.size >= 2) return;
    if (!dedos.size) movido = 0; else movido = 99;
    dedos.set(e.pointerId, punto(e));
    zona.setPointerCapture?.(e.pointerId);
  };
  const mover = (e) => {
    if (!dedos.has(e.pointerId)) return;
    const antes = medir();
    dedos.set(e.pointerId, punto(e));
    const ahora = medir();
    movido += Math.hypot(ahora.x - antes.x, ahora.y - antes.y);
    dx += ahora.x - antes.x;
    dy += ahora.y - antes.y;
    if (antes.d > 0 && ahora.d > 0) escalar((escala * ahora.d) / antes.d, ahora.x, ahora.y);
    pintar();
  };
  const subir = (e) => {
    if (!dedos.delete(e.pointerId) || dedos.size || e.type !== 'pointerup' || movido > 10) return;
    const t = performance.now();
    if (t - toque < 350) {
      const p = punto(e);
      escalar(escala > 1 ? 1 : 3, p.x, p.y);
      pintar();
      toque = 0;
    } else toque = t;
  };
  const rueda = (e) => {
    e.preventDefault();
    const p = punto(e);
    escalar(escala * Math.exp(-e.deltaY / 400), p.x, p.y);
    pintar();
  };

  const eventos = [['pointerdown', bajar], ['pointermove', mover], ['pointerup', subir], ['pointercancel', subir], ['wheel', rueda]];
  eventos.forEach(([n, f]) => zona.addEventListener(n, f, { passive: false }));
  zona.style.touchAction = 'none';
  return {
    aplicar(e) { elemento = e; pintar(); },
    quitar() {
      eventos.forEach(([n, f]) => zona.removeEventListener(n, f));
      zona.style.touchAction = '';
      if (elemento) elemento.style.transform = '';
    },
  };
}
