// Escáner de documentos con la cámara del navegador.
// Uso: const foto = await escanear(contenedor);  → { blob, ancho, alto } o null si se cancela
import { createCornerEditor } from './scanic.js';
import { detectarRapido, detectarPreciso, enderezar } from './deteccion.js';

const LADOS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const COLOR = '#ffd23f';

const ERRORES = {
  NotAllowedError: 'El navegador no tiene permiso para usar la cámara. Actívalo en los ajustes del sitio (el icono junto a la dirección) y pulsa Reintentar.',
  NotFoundError: 'No se ha encontrado ninguna cámara en este dispositivo.',
  NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala y pulsa Reintentar.',
};

/**
 * @param {HTMLElement} contenedor
 * @param {{calidad?: number, textoFinal?: string, alAceptar?: (foto) => Promise<void>}} [opciones]
 */
export function escanear(contenedor, opciones = {}) {
  const { calidad = 0.9, textoFinal = 'Usar foto', alAceptar } = opciones;

  contenedor.innerHTML = `
    <div class="esc">
      <div class="esc-aviso" role="status" aria-live="polite"></div>
      <div class="esc-vista">
        <video playsinline muted autoplay></video>
        <canvas class="esc-marco"></canvas>
        <div class="esc-editor" hidden></div>
        <div class="esc-error" hidden><p></p><button class="principal">Reintentar</button></div>
      </div>
      <div class="esc-barra"></div>
    </div>`;
  const $ = (s) => contenedor.querySelector(s);
  const aviso = $('.esc-aviso'), vista = $('.esc-vista'), video = $('video'), marco = $('.esc-marco');
  const hostEditor = $('.esc-editor'), error = $('.esc-error'), barra = $('.esc-barra');

  let flujo = null, turno = 0, fase = 'camara', editor = null, terminar;
  const resultado = new Promise((r) => { terminar = r; });

  const decir = (t) => { if (aviso.textContent !== t) aviso.textContent = t; };
  const boton = (texto, accion, clase = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = clase;
    b.textContent = texto;
    b.onclick = accion;
    return b;
  };
  const hueco = () => Object.assign(document.createElement('span'), { className: 'hueco' });

  // ---------- Cámara ----------
  function parar() {
    turno++;
    if (flujo) flujo.getTracks().forEach((t) => t.stop());
    flujo = null;
    video.srcObject = null;
  }

  function mostrarError(e) {
    parar();
    limpiarMarco();
    video.hidden = true;
    error.hidden = false;
    error.querySelector('p').textContent = ERRORES[e.name] || `No se ha podido abrir la cámara (${e.name || 'error'}: ${e.message}).`;
    decir('');
    barra.replaceChildren(boton('Cancelar', () => salir(null)));
  }

  async function abrirCamara() {
    parar();
    fase = 'camara';
    const mio = turno;
    if (editor) { editor.destroy(); editor = null; }
    vista.querySelector('.esc-final')?.remove();
    hostEditor.hidden = true;
    error.hidden = true;
    video.hidden = marco.hidden = false;
    limpiarMarco();
    decir('Abriendo la cámara…');

    const disparo = boton('', capturar, 'disparo');
    disparo.setAttribute('aria-label', 'Hacer la foto');
    disparo.disabled = true;
    const derecha = hueco();
    barra.replaceChildren(boton('Cancelar', () => salir(null)), disparo, derecha);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('este navegador no la ofrece en esta página');
      }
      const nuevo = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      });
      if (mio !== turno) { nuevo.getTracks().forEach((t) => t.stop()); return; }
      flujo = nuevo;
      video.srcObject = flujo;
      await video.play();
    } catch (e) {
      if (mio === turno) mostrarError(e);
      return;
    }
    if (mio !== turno) return;
    disparo.disabled = false;

    const pista = flujo.getVideoTracks()[0];
    if (pista.getCapabilities?.().torch) {
      let encendida = false;
      const luz = boton('Luz', async () => {
        encendida = !encendida;
        try {
          await pista.applyConstraints({ advanced: [{ torch: encendida }] });
          luz.setAttribute('aria-pressed', String(encendida));
          luz.classList.toggle('principal', encendida);
        } catch { luz.disabled = true; }
      });
      derecha.replaceWith(luz);
    }
    vigilar(mio, disparo);
  }

  // Busca el albarán en el vídeo y dibuja su contorno.
  async function vigilar(mio, disparo) {
    const mini = document.createElement('canvas');
    let suave = null, fallos = 0;
    decir('Enfoca el albarán completo');
    while (mio === turno) {
      const { videoWidth: w, videoHeight: h } = video;
      if (w && !document.hidden) {
        const k = 640 / Math.max(w, h);
        mini.width = Math.round(w * k);
        mini.height = Math.round(h * k);
        mini.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, mini.width, mini.height);
        const q = await detectarRapido(mini).catch(() => null);
        if (mio !== turno) return;
        if (q) {
          fallos = 0;
          const lejos = !suave || LADOS.some((l) => Math.hypot(q[l].x - suave[l].x, q[l].y - suave[l].y) > 60);
          suave = lejos ? q : Object.fromEntries(LADOS.map((l) => [l, {
            x: suave[l].x + (q[l].x - suave[l].x) * 0.5,
            y: suave[l].y + (q[l].y - suave[l].y) * 0.5,
          }]));
        } else if (++fallos > 3) suave = null;
        pintarMarco(suave, mini.width, mini.height);
        disparo.classList.toggle('listo', !!suave);
        decir(suave ? 'Albarán detectado. Haz la foto' : 'Enfoca el albarán completo');
      }
      await new Promise((r) => setTimeout(r, 60));
    }
  }

  function limpiarMarco() { marco.width = marco.width; }

  function pintarMarco(q, w, h) {
    marco.width = w * 2;
    marco.height = h * 2;
    if (!q) return;
    const c = marco.getContext('2d');
    c.scale(2, 2);
    c.beginPath();
    LADOS.forEach((l, i) => c[i ? 'lineTo' : 'moveTo'](q[l].x, q[l].y));
    c.closePath();
    c.fillStyle = 'rgba(255,210,63,.18)';
    c.fill();
    c.lineWidth = 4;
    c.lineJoin = 'round';
    c.strokeStyle = COLOR;
    c.stroke();
  }

  // ---------- Foto y esquinas ----------
  async function capturar() {
    const foto = document.createElement('canvas');
    foto.width = video.videoWidth;
    foto.height = video.videoHeight;
    if (!foto.width) return;
    foto.getContext('2d').drawImage(video, 0, 0);
    parar();
    const mio = turno;
    barra.replaceChildren();
    decir('Buscando los bordes…');
    const esquinas = await detectarPreciso(foto).catch(() => null);
    if (mio === turno) editar(foto, esquinas, !!esquinas);
  }

  function editar(foto, esquinas, detectado) {
    fase = 'esquinas';
    video.hidden = marco.hidden = true;
    vista.querySelector('.esc-final')?.remove();
    hostEditor.hidden = false;
    if (editor) editor.destroy();
    editor = createCornerEditor({
      container: hostEditor,
      image: foto,
      corners: esquinas || undefined,
      toolbar: { enabled: false },
      magnifier: { enabled: true, size: 120, zoom: 2 },
      theme: { accent: COLOR },
    });
    decir(detectado ? 'Ajusta las esquinas si hace falta' : 'No se ven bien los bordes. Coloca tú las esquinas');
    const seguir = boton('Recortar', async () => {
      const q = editor.getCorners();
      seguir.disabled = true;
      decir('Recortando…');
      try {
        revisar(foto, q, await enderezar(foto, q));
      } catch {
        seguir.disabled = false;
        decir('Con esas esquinas no se puede recortar. Muévelas un poco');
      }
    }, 'principal');
    barra.replaceChildren(boton('Repetir', abrirCamara), seguir);
  }

  // ---------- Resultado ----------
  function revisar(foto, esquinas, documento) {
    fase = 'final';
    if (editor) { editor.destroy(); editor = null; }
    hostEditor.hidden = true;
    vista.querySelector('.esc-final')?.remove();
    documento.classList.add('esc-final');
    vista.append(documento);
    decir('Comprueba que se lee bien');
    const usar = boton(textoFinal, async () => {
      const botones = [...barra.children];
      botones.forEach((b) => { b.disabled = true; });
      try {
        const blob = await new Promise((r) => documento.toBlob(r, 'image/jpeg', calidad));
        if (!blob) throw new Error('no se ha podido crear la imagen');
        const salida = { blob, ancho: documento.width, alto: documento.height };
        if (alAceptar) await alAceptar(salida, decir);
        salir(salida);
      } catch (e) {
        decir(`No se ha podido entregar la foto: ${e.message}`);
        botones.forEach((b) => { b.disabled = false; });
      }
    }, 'principal');
    barra.replaceChildren(
      boton('Esquinas', () => editar(foto, esquinas, true)),
      boton('Girar', () => revisar(foto, esquinas, girar(documento))),
      usar,
    );
  }

  function girar(c) {
    const g = document.createElement('canvas');
    g.width = c.height;
    g.height = c.width;
    const x = g.getContext('2d');
    x.translate(g.width, 0);
    x.rotate(Math.PI / 2);
    x.drawImage(c, 0, 0);
    return g;
  }

  // Al volver de otra aplicación, el móvil suele haber cortado la cámara.
  const alVolver = () => {
    const viva = flujo?.getVideoTracks()[0]?.readyState === 'live';
    if (!document.hidden && fase === 'camara' && flujo && !viva) abrirCamara();
    else if (!document.hidden && viva) video.play().catch(() => {});
  };
  document.addEventListener('visibilitychange', alVolver);

  function salir(valor) {
    parar();
    document.removeEventListener('visibilitychange', alVolver);
    if (editor) editor.destroy();
    contenedor.replaceChildren();
    terminar(valor);
  }

  error.querySelector('button').onclick = abrirCamara;
  abrirCamara();
  return resultado;
}
