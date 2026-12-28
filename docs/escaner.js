// Escáner de documentos con la cámara del navegador.
// Uso: const foto = await escanear(contenedor);  → { blob, ancho, alto } o null si se cancela
import { editarEsquinas } from './esquinas.js';
import { copiarFotograma, detectarRapido, detectarPreciso, enderezar } from './deteccion.js';
import { preparar, pintar } from './resaltar.js';
import { revisarCalidad } from './calidad.js';
import { ampliable } from './ampliar.js';

const LADOS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const COLOR = '#ffd23f';
// Con poca memoria se pide menos vídeo.
const POCA_MEMORIA = navigator.deviceMemory <= 4;
const VIDEO = POCA_MEMORIA ? [2560, 1440] : [3840, 2160];
// Al abrirse la cámara es cuando más móviles cierran la app que espera detrás. Si el detalle lo da la foto, que va aparte, basta con
// este vídeo para encuadrar. No vale con la luz encendida ni en Safari, que no tiene esa foto: allí el albarán sale del vídeo.
const VIDEO_PARA_ENCUADRAR = [1280, 720];
const SIN_FOTO = 'escanerSinFoto'; // marca de los móviles en que la foto ha fallado: siguen siempre con el vídeo grande
const LADO_MAXIMO = POCA_MEMORIA ? 2500 : 3000; // píxeles: más de 200 por pulgada en un A4. Más agota la memoria de algunos móviles
const LADO_SENSOR = 4000; // lo que se pide a la cámara; después se reduce, y queda más nítido
const LADO_FOTO = 2000; // para las fotos que no son documentos

const ERRORES = {
  NotAllowedError: 'El navegador no tiene permiso para usar la cámara. Actívalo en los ajustes del sitio (el icono junto a la dirección) y pulsa Reintentar.',
  NotFoundError: 'No se ha encontrado ninguna cámara en este dispositivo.',
  NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala y pulsa Reintentar.',
};

/**
 * Escanea una página, o hace una foto normal con documento: false (sin bordes, recorte ni resaltado).
 * preferencias guarda los ajustes elegidos a mano; pasando el mismo objeto se conservan entre páginas.
 * @param {HTMLElement} contenedor
 * @param {{calidad?: number, textoCancelar?: string, preferencias?: object, documento?: boolean}} [opciones]
 */
export function escanear(contenedor, opciones = {}) {
  const { calidad = 0.9, textoCancelar = 'Cancelar', preferencias = {}, documento: esDocumento = true } = opciones;
  const ajustes = (preferencias.camara ??= {}); // zoom, brillo y luz
  const aspecto = (preferencias.aspecto ??= { modo: 'color', contraste: 0 });

  contenedor.innerHTML = `
    <div class="esc">
      <div class="esc-aviso" role="status" aria-live="polite"></div>
      <div class="esc-vista">
        <video playsinline muted autoplay></video>
        <canvas class="esc-marco"></canvas>
        <div class="esc-editor" hidden></div>
        <div class="esc-error" hidden><p></p><button class="principal">Reintentar</button></div>
      </div>
      <div class="esc-controles"></div>
      <div class="esc-barra"></div>
    </div>`;
  const $ = (s) => contenedor.querySelector(s);
  const aviso = $('.esc-aviso'), vista = $('.esc-vista'), video = $('video'), marco = $('.esc-marco');
  const hostEditor = $('.esc-editor'), error = $('.esc-error'), barra = $('.esc-barra'), controles = $('.esc-controles');

  const sinFoto = () => { try { return !!localStorage.getItem(SIN_FOTO); } catch { return false; } };
  const alcanza = () => esDocumento && POCA_MEMORIA && !!window.ImageCapture && !ajustes.torch && !preferencias.videoGrande && !sinFoto();
  let paraEncuadrar = false; // si el vídeo de ahora solo sirve para encuadrar

  let flujo = null, turno = 0, fase = 'camara', editor = null, terminar;
  let alLimpiar = () => {}; // retira los gestos de ampliar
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
  const deslizador = (texto, { min, max, step, valor }, alMover) => {
    const l = document.createElement('label');
    const i = Object.assign(document.createElement('input'), { type: 'range', min, max, step: step || 'any' });
    i.value = valor;
    i.oninput = () => alMover(Number(i.value));
    l.append(texto, i);
    return l;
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
    controles.replaceChildren();
    video.hidden = true;
    error.hidden = false;
    error.querySelector('p').textContent = ERRORES[e.name] || `No se ha podido abrir la cámara (${e.name || 'error'}: ${e.message}).`;
    decir('');
    barra.replaceChildren(boton(textoCancelar, () => salir(null)));
  }

  async function abrirCamara(motivo) {
    parar();
    paraEncuadrar = alcanza();
    const [anchoVideo, altoVideo] = paraEncuadrar ? VIDEO_PARA_ENCUADRAR : VIDEO;
    dejarRevision();
    fase = 'camara';
    const mio = turno;
    if (editor) { editor.quitar(); editor = null; }
    vista.querySelector('.esc-final')?.remove();
    hostEditor.hidden = true;
    error.hidden = true;
    video.hidden = marco.hidden = false;
    limpiarMarco();
    controles.replaceChildren();
    decir('Abriendo la cámara…');

    const disparo = boton('', capturar, 'disparo');
    disparo.setAttribute('aria-label', 'Hacer la foto');
    disparo.disabled = true;
    const derecha = hueco();
    barra.replaceChildren(boton(textoCancelar, () => salir(null)), disparo, derecha);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('este navegador no la ofrece en esta página');
      }
      const nuevo = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: anchoVideo }, height: { ideal: altoVideo } },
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
    preferencias.video = [video.videoWidth, video.videoHeight]; // para el registro de escaneos

    prepararControles(mio, flujo.getVideoTracks()[0], derecha);
    if (esDocumento) vigilar(mio, disparo, typeof motivo === 'string' ? motivo : '');
    else decir('Encuadra y haz la foto');
  }

  // Chrome en Android tarda un poco en decir qué permite la cámara: se le vuelve a preguntar.
  async function prepararControles(mio, pista, derecha) {
    for (const espera of [0, 300, 700, 1500]) {
      await new Promise((r) => setTimeout(r, espera));
      if (mio !== turno) return;
      const c = pista.getCapabilities?.() || {};
      if (c.zoom || c.torch || c.exposureCompensation) break;
    }
    ponerControles(pista, derecha);
  }

  // Cada móvil y navegador permite unos ajustes distintos: solo se muestran los que funcionan.
  function ponerControles(pista, derecha) {
    const puede = pista.getCapabilities?.() || {}, actual = pista.getSettings?.() || {};
    // Todo va en un único bloque porque cada llamada sustituye a la anterior.
    const aplicar = (extra) => pista.applyConstraints({ advanced: [{ ...ajustes, ...extra }] });
    let pendiente = false, ocupado = false;
    const mover = async (clave, valor) => {
      ajustes[clave] = valor;
      if (ocupado) { pendiente = true; return; }
      ocupado = true;
      do { pendiente = false; await aplicar().catch(() => {}); } while (pendiente);
      ocupado = false;
    };
    const rango = (clave, texto, tope = Infinity) => {
      const c = puede[clave];
      if (!c || !(c.max > c.min)) return;
      controles.append(deslizador(texto, {
        min: c.min, max: Math.min(c.max, tope), step: c.step, valor: ajustes[clave] ?? actual[clave] ?? Math.max(c.min, 0),
      }, (v) => mover(clave, v)));
    };
    rango('zoom', 'Zoom', 5);
    rango('exposureCompensation', 'Brillo');

    if (puede.torch) {
      const luz = boton('Luz', () => {
        if (paraEncuadrar) { ajustes.torch = true; return abrirCamara(); } // con luz, el albarán sale del vídeo: se abre el grande
        mover('torch', !ajustes.torch);
        marcar();
      });
      const marcar = () => {
        luz.setAttribute('aria-pressed', String(!!ajustes.torch));
        luz.classList.toggle('principal', !!ajustes.torch);
      };
      marcar();
      derecha.replaceWith(luz);
    }
    if (Object.keys(ajustes).length) aplicar().catch(() => {});

    const modos = puede.focusMode || [];
    vista.onclick = !modos.includes('single-shot') ? null : async (e) => {
      if (fase !== 'camara' || !flujo) return;
      const r = video.getBoundingClientRect();
      const k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
      const x = (e.clientX - r.left - r.width / 2) / (video.videoWidth * k) + 0.5;
      const y = (e.clientY - r.top - r.height / 2) / (video.videoHeight * k) + 0.5;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      vista.querySelector('.esc-foco')?.remove();
      const foco = Object.assign(document.createElement('div'), { className: 'esc-foco' });
      foco.style.left = `${e.clientX - r.left}px`;
      foco.style.top = `${e.clientY - r.top}px`;
      vista.append(foco);
      await aplicar({ focusMode: 'single-shot', pointsOfInterest: [{ x, y }] }).catch(() => {});
      setTimeout(() => {
        foco.remove();
        if (modos.includes('continuous') && pista.readyState === 'live' && !vista.querySelector('.esc-foco')) {
          aplicar({ focusMode: 'continuous' }).catch(() => {});
        }
      }, 4000);
    };
  }

  // Busca el albarán en el vídeo y dibuja su contorno.
  async function vigilar(mio, disparo, motivo) {
    const mini = document.createElement('canvas');
    let directa = true; // si el navegador deja copiar el vídeo sin dibujarlo
    let suave = null, fallos = 0, quieto = 0;
    decir(motivo || 'Enfoca el albarán completo');
    if (motivo) await new Promise((r) => setTimeout(r, 2500)); // que dé tiempo a leerlo
    while (mio === turno) {
      const inicio = performance.now();
      const { videoWidth: w, videoHeight: h } = video;
      if (w && !document.hidden) {
        const k = 640 / Math.max(w, h), ancho = Math.round(w * k), alto = Math.round(h * k);
        directa = directa && await copiarFotograma(video, mini).catch(() => false);
        if (mio !== turno) return;
        preferencias.copiaDirecta = directa; // para el registro de escaneos
        if (!directa) {
          medir(mini, ancho, alto);
          mini.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, ancho, alto);
        }
        const q = await detectarRapido(mini).catch(() => null);
        if (mio !== turno) return;
        for (const l of q ? LADOS : []) q[l] = { x: (q[l].x * ancho) / mini.width, y: (q[l].y * alto) / mini.height };
        if (q) {
          fallos = 0;
          const salto = suave ? Math.max(...LADOS.map((l) => Math.hypot(q[l].x - suave[l].x, q[l].y - suave[l].y))) : Infinity;
          // Quieto se suaviza el temblor; en movimiento se sigue al papel sin retraso.
          const peso = Math.max(0.35, Math.min(1, salto / 14));
          suave = !suave ? q : Object.fromEntries(LADOS.map((l) => [l, {
            x: suave[l].x + (q[l].x - suave[l].x) * peso,
            y: suave[l].y + (q[l].y - suave[l].y) * peso,
          }]));
          quieto = salto < 12 ? quieto + 1 : 0;
        } else if (++fallos > 3) { suave = null; quieto = 0; }
        pintarMarco(suave, ancho, alto);
        disparo.classList.toggle('listo', quieto > 1);
        const parte = suave ? ocupa(suave, ancho, alto) : 0;
        decir(!suave ? 'Enfoca el albarán completo'
          : parte < 0.75 ? 'Acércate más para que se lea mejor'
            : quieto > 1 ? 'Albarán detectado. Haz la foto' : 'Mantén el móvil quieto');
      }
      await new Promise((r) => setTimeout(r, Math.max(10, 60 - (performance.now() - inicio))));
    }
  }

  // Parte de la imagen que llena el papel, a lo ancho o a lo alto.
  function ocupa(q, w, h) {
    const xs = LADOS.map((l) => q[l].x), ys = LADOS.map((l) => q[l].y);
    return Math.max((Math.max(...xs) - Math.min(...xs)) / w, (Math.max(...ys) - Math.min(...ys)) / h);
  }

  // Cambiar el tamaño de un canvas, aunque sea al mismo, reserva memoria nueva. En el vídeo serían decenas de veces por segundo.
  function medir(lienzo, ancho, alto) {
    if (lienzo.width !== ancho) lienzo.width = ancho;
    if (lienzo.height !== alto) lienzo.height = alto;
  }

  function limpiarMarco() { marco.getContext('2d').clearRect(0, 0, marco.width, marco.height); }

  function pintarMarco(q, w, h) {
    medir(marco, w * 2, h * 2);
    const c = marco.getContext('2d');
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!q) return;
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
    if (!video.videoWidth) return;
    fase = 'foto';
    const mio = ++turno; // detiene la búsqueda en el vídeo
    vista.querySelector('.esc-foco')?.remove();
    controles.replaceChildren();
    barra.replaceChildren();
    limpiarMarco();
    decir('Haciendo la foto. No muevas el móvil…');
    const fotograma = aLienzo(video, video.videoWidth, video.videoHeight);
    video.pause();
    const fija = await fotoFija(fotograma).catch(() => null);
    if (mio !== turno) return;
    if (!fija && paraEncuadrar) {
      // Este móvil no da una foto mejor que el vídeo: se repite con el vídeo grande, y así en adelante.
      soltar(fotograma);
      preferencias.videoGrande = true;
      try { localStorage.setItem(SIN_FOTO, '1'); } catch { /* solo hasta cerrar el escáner */ }
      return abrirCamara('La foto no ha salido con detalle. Hazla otra vez');
    }
    const foto = fija || fotograma;
    parar();
    if (foto !== fotograma) soltar(fotograma);
    if (!esDocumento) return mirar(foto);
    const actual = turno;
    decir('Buscando los bordes…');
    const esquinas = await detectarPreciso(foto).catch(() => null);
    if (actual === turno) editar(foto, esquinas, !!esquinas, { giros: 0, ...aspecto });
  }

  // Foto del sensor, con más detalle que el vídeo. No existe en todos los navegadores.
  async function fotoFija(fotograma) {
    // Con la luz encendida el flash puede apagarla a mitad de foto: se usa el vídeo.
    if (!esDocumento || !window.ImageCapture || ajustes.torch) return null;
    const captura = new ImageCapture(flujo.getVideoTracks()[0]);
    const plazo = (promesa, ms) => Promise.race([promesa, new Promise((_, mal) => setTimeout(() => mal(new Error('plazo')), ms))]);
    const puede = await plazo(captura.getPhotoCapabilities(), 1500);
    const pedido = {};
    if (puede.imageWidth?.max && puede.imageHeight?.max) {
      const k = Math.min(1, LADO_SENSOR / Math.max(puede.imageWidth.max, puede.imageHeight.max));
      pedido.imageWidth = Math.round(puede.imageWidth.max * k);
      pedido.imageHeight = Math.round(puede.imageHeight.max * k);
    }
    if (puede.fillLightMode?.includes('off')) pedido.fillLightMode = 'off';
    const mapa = await createImageBitmap(await plazo(captura.takePhoto(pedido), 5000));
    const k = Math.min(1, LADO_MAXIMO / Math.max(mapa.width, mapa.height));
    const ancho = Math.round(mapa.width * k), alto = Math.round(mapa.height * k);
    // Solo compensa si trae bastante más detalle, y no si viene girada respecto a lo que se veía.
    const mejora = mapa.width * mapa.height > (paraEncuadrar ? VIDEO[0] * VIDEO[1] : fotograma.width * fotograma.height * 1.2);
    const mismaPosicion = ancho > alto === fotograma.width > fotograma.height;
    const lienzo = mejora && mismaPosicion ? aLienzo(mapa, ancho, alto) : null;
    mapa.close();
    return lienzo;
  }

  function aLienzo(imagen, ancho, alto) {
    const c = document.createElement('canvas');
    c.width = ancho;
    c.height = alto;
    c.getContext('2d').drawImage(imagen, 0, 0, ancho, alto);
    return c;
  }

  // Los lienzos grandes se vacían en cuanto sobran: el navegador puede tardar en liberar su memoria.
  function soltar(lienzo) { if (lienzo) lienzo.width = lienzo.height = 0; }

  // Foto que no es un documento: se ve y se acepta.
  function mirar(foto) {
    fase = 'final';
    const k = Math.min(1, LADO_FOTO / Math.max(foto.width, foto.height));
    const final = aLienzo(foto, Math.round(foto.width * k), Math.round(foto.height * k));
    soltar(foto);
    video.hidden = marco.hidden = true;
    final.classList.add('esc-final');
    vista.append(final);
    const ampliacion = ampliable(vista);
    ampliacion.aplicar(final);
    alLimpiar = ampliacion.quitar;
    decir('¿Se ve bien? Amplía con dos dedos');
    const usar = boton('Usar foto', async () => {
      usar.disabled = true;
      const blob = await new Promise((r) => final.toBlob(r, 'image/jpeg', 0.85));
      if (blob) return salir({ blob, ancho: final.width, alto: final.height });
      usar.disabled = false;
      decir('No se ha podido guardar la foto. Repítela');
    }, 'principal');
    barra.replaceChildren(boton('Repetir', abrirCamara), usar);
  }

  function editar(foto, esquinas, detectado, estado) {
    dejarRevision();
    fase = 'esquinas';
    controles.replaceChildren();
    video.hidden = marco.hidden = true;
    vista.querySelector('.esc-final')?.remove();
    hostEditor.hidden = false;
    if (editor) editor.quitar();
    editor = editarEsquinas({ contenedor: hostEditor, foto, esquinas, color: COLOR });
    decir(detectado ? 'Ajusta las esquinas si hace falta' : 'No se ven bien los bordes. Coloca tú las esquinas');
    const seguir = boton('Recortar', async () => {
      const q = editor.leer();
      seguir.disabled = true;
      decir('Recortando y resaltando el texto…');
      await new Promise((r) => setTimeout(r, 30)); // deja que se vea el aviso
      try {
        await revisar(foto, q, await enderezar(foto, q), estado);
      } catch {
        seguir.disabled = false;
        decir('Con esas esquinas no se puede recortar. Muévelas un poco');
      }
    }, 'principal');
    barra.replaceChildren(boton('Repetir', abrirCamara), seguir);
  }

  // ---------- Resultado ----------
  async function revisar(foto, esquinas, recorteBase, estado) {
    const mio = turno;
    let recorte = recorteBase;
    for (let i = 0; i < estado.giros; i++) recorte = girar(recorte);
    // Se prepara antes de cambiar de pantalla: si falla, se sigue en la de esquinas.
    const datos = await preparar(recorte);
    const problema = revisarCalidad(recorte);
    if (mio !== turno) return; // entretanto se ha vuelto a la cámara
    dejarRevision();
    fase = 'final';
    if (editor) { editor.quitar(); editor = null; }
    hostEditor.hidden = true;
    let documento;
    const ampliacion = ampliable(vista);
    alLimpiar = ampliacion.quitar;

    const refrescar = () => {
      const { modo, contraste } = estado;
      if (documento !== recorte) soltar(documento);
      documento = modo === 'original' ? recorte : pintar(datos, { contraste, grises: modo === 'grises' });
      vista.querySelector('.esc-final')?.remove();
      documento.classList.add('esc-final');
      vista.append(documento);
      ampliacion.aplicar(documento);
      for (const b of modos.children) b.setAttribute('aria-pressed', String(b.dataset.modo === modo));
      nivel.hidden = modo === 'original';
    };
    const modos = Object.assign(document.createElement('div'), { className: 'esc-modos' });
    for (const [modo, texto] of [['original', 'Original'], ['color', 'Color'], ['grises', 'Grises']]) {
      const b = boton(texto, () => { estado.modo = modo; refrescar(); });
      b.dataset.modo = modo;
      modos.append(b);
    }
    let espera = 0;
    const nivel = deslizador('Contraste', { min: -1, max: 1, step: 0.1, valor: estado.contraste }, (v) => {
      estado.contraste = v;
      cancelAnimationFrame(espera);
      espera = requestAnimationFrame(refrescar);
    });
    controles.replaceChildren(nivel, modos);
    refrescar();
    aviso.classList.toggle('esc-alerta', !!problema);
    decir(problema || 'Comprueba que se lee bien. Amplía con dos dedos');

    const usar = boton('Usar foto', async () => {
      const botones = [...barra.children, ...controles.querySelectorAll('button,input')];
      botones.forEach((b) => { b.disabled = true; });
      try {
        const blob = await new Promise((r) => documento.toBlob(r, 'image/jpeg', calidad));
        if (!blob) throw new Error('no se ha podido crear la imagen');
        aspecto.modo = estado.modo;
        aspecto.contraste = estado.contraste;
        const { width: ancho, height: alto } = documento;
        [foto, recorteBase, recorte, documento].forEach(soltar);
        salir({ blob, ancho, alto });
      } catch (e) {
        decir(`No se ha podido guardar la foto: ${e.message}`);
        botones.forEach((b) => { b.disabled = false; });
      }
    }, 'principal');
    barra.replaceChildren(
      boton('Repetir', abrirCamara),
      boton('Esquinas', () => editar(foto, esquinas, true, estado)),
      boton('Girar', () => {
        estado.giros = (estado.giros + 1) % 4;
        for (const b of barra.children) b.disabled = true;
        decir('Girando…');
        revisar(foto, esquinas, recorteBase, estado);
      }),
      usar,
    );
  }

  function dejarRevision() {
    alLimpiar();
    alLimpiar = () => {};
    aviso.classList.remove('esc-alerta');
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
    dejarRevision();
    document.removeEventListener('visibilitychange', alVolver);
    if (editor) editor.quitar();
    contenedor.replaceChildren();
    terminar(valor);
  }

  error.querySelector('button').onclick = abrirCamara;
  abrirCamara();
  return resultado;
}
