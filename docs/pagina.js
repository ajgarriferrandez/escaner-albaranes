// Página del escáner: reúne las páginas de un albarán y crea el PDF, o hace fotos sueltas.
// Puede abrirse de tres formas:
//   - desde la propia app de GAS (EscanerUtils escribe esta página en una pestaña): la app deja en window.ESCANER cómo devolverle todo;
//   - desde una app de GAS, en esta dirección: habla con ella por mensajes;
//   - directamente: permite guardar o compartir el PDF.
import { escanear } from './escaner.js';
import { crearPdf } from './pdf.js';

const CANAL = 'escaner-albaranes';
// Solo se entregan albaranes a páginas de Google Apps Script.
const ORIGEN_GAS = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/;

const raiz = document.getElementById('escaner');
const directo = window.ESCANER || null; // { modo, maximo, paginas, contexto, direccion, formulario, vuelve, alCambiar, entregar, cancelar }
const opciones = directo || Object.fromEntries(new URLSearchParams(location.search));
const deFotos = opciones.modo === 'fotos';
const maximo = Number(opciones.maximo) || Infinity;
const NOMBRES = deFotos ? ['foto', 'fotos'] : ['página', 'páginas'];
const cuantas = (n) => `${n} ${NOMBRES[n === 1 ? 0 : 1]}`;

// ---------- Conexión con la app ----------
const app = window.opener;
const appViva = () => { try { return !!app && !app.closed; } catch { return false; } };
// La pestaña de la app. Sigue siendo la misma aunque el móvil la descargue por falta de memoria y se vuelva a cargar.
let pestana = directo && app ? app.top : null;
// Cuándo ha cerrado el móvil la pestaña de la app, en segundos desde que se abrió el escáner. Sirve para saber por qué ocurre.
const segundos = () => Math.round(performance.now() / 1000);
let cerradaA = null;
if (directo && app) { const mirar = setInterval(() => { if (!appViva()) { cerradaA = segundos(); clearInterval(mirar); } }, 1000); }
let destino = null, id = null;
let acuse = null, alConectar = null; // qué hacer cuando la app confirma y cuando se da a conocer

if (app && !directo) {
  addEventListener('message', (e) => {
    if (e.source !== app || e.data?.canal !== CANAL || !ORIGEN_GAS.test(e.origin)) return;
    if (e.data.tipo === 'abrir') { destino = e.origin; id = e.data.id; const accion = alConectar; alConectar = null; accion?.(); }
    if (e.data.tipo === 'recibido' && e.data.id === id) acuse?.();
  });
  // Saludo sin datos: la app contesta con «abrir» y así se conoce su origen.
  // Se insiste hasta que conteste, porque el móvil puede dejar parada la pestaña de la app mientras no se ve.
  let intentos = 0;
  const saludar = () => {
    if (destino) return;
    app.postMessage({ canal: CANAL, tipo: 'listo' }, '*');
    setTimeout(saludar, ++intentos < 40 ? 250 : 2000);
  };
  saludar();
}

const enviar = (datos, transferir) => app.postMessage({ canal: CANAL, id, ...datos }, destino, transferir);

async function hayConexion() {
  for (let i = 0; app && !destino && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
  return !!destino;
}

async function entregar(pdf) {
  const datos = {
    tipo: 'albaran',
    pdf: pdf ? await pdf.arrayBuffer() : null,
    paginas: await Promise.all(paginas.map(async (p) => ({
      bytes: await p.blob.arrayBuffer(), mime: p.blob.type, ancho: p.ancho, alto: p.alto,
    }))),
  };
  enviar(datos, [datos.pdf, ...datos.paginas.map((p) => p.bytes)].filter(Boolean));
}

/** Cómo ha ido este escaneo, sin nada de lo escaneado. enviado: la hora, para medir cuánto tarda en verse en la app. */
const parte = (viva) => ({ modo: deFotos ? 'fotos' : 'documento', paginas: paginas.length, segundos: segundos(), viva, cerradaA: viva ? null : cerradaA ?? segundos(), memoria: navigator.deviceMemory || null, videoAncho: preferencias.video?.[0] ?? null, videoAlto: preferencias.video?.[1] ?? null, sinFoto: !!preferencias.videoGrande, copiaDirecta: !!preferencias.copiaDirecta, enviado: Date.now() });

// ---------- Páginas del albarán ----------
const preferencias = {};
let paginas = [];
const conVista = (p) => ({ ...p, url: URL.createObjectURL(p.blob) });

const sueltas = () => paginas.map(({ blob, ancho, alto }) => ({ blob, ancho, alto }));

/** La app guarda una copia por si el móvil cierra el navegador a mitad. Si no puede, se sigue igual. */
function avisarCambio() {
  try { directo?.alCambiar?.(sueltas()); } catch (e) { console.warn(e); }
}

addEventListener('beforeunload', (e) => { if (paginas.length) e.preventDefault(); });

const crear = (etiqueta, propiedades = {}, ...hijos) => {
  const e = Object.assign(document.createElement(etiqueta), propiedades);
  e.append(...hijos);
  return e;
};
const boton = (texto, onclick, className = '') => crear('button', { type: 'button', textContent: texto, onclick, className });

function pantalla(texto, contenido, ...botones) {
  const aviso = crear('div', { className: 'esc-aviso', textContent: texto });
  aviso.setAttribute('role', 'status');
  const barra = crear('div', { className: 'esc-barra' }, ...botones);
  raiz.replaceChildren(crear('div', { className: 'esc' }, aviso, contenido, barra));
  return { aviso, barra };
}

async function anadir() {
  dejarDeEsperar();
  const foto = await escanear(raiz, { textoCancelar: paginas.length ? 'Volver' : 'Cancelar', preferencias, documento: !deFotos });
  if (foto) { paginas.push(conVista(foto)); avisarCambio(); }
  if (foto && maximo === 1) finalizar();
  else if (paginas.length) lista();
  else cancelar();
}

function lista() {
  dejarDeEsperar();
  const fichas = paginas.map((p, i) => {
    const antes = boton('Antes', () => {
      [paginas[i - 1], paginas[i]] = [paginas[i], paginas[i - 1]];
      avisarCambio();
      lista();
    });
    antes.disabled = i === 0;
    antes.setAttribute('aria-label', `Poner antes la ${NOMBRES[0]} ${i + 1}`);
    const borrar = boton('Borrar', () => {
      if (borrar.dataset.seguro) {
        URL.revokeObjectURL(p.url);
        paginas.splice(i, 1);
        avisarCambio();
        if (paginas.length) lista(); else anadir();
      } else {
        borrar.dataset.seguro = '1';
        borrar.textContent = '¿Seguro?';
        borrar.className = 'principal';
      }
    });
    borrar.setAttribute('aria-label', `Borrar la ${NOMBRES[0]} ${i + 1}`);
    return crear('li', {}, crear('img', { src: p.url, alt: '' }), crear('span', { textContent: `${deFotos ? 'Foto' : 'Página'} ${i + 1}` }),
      crear('div', {}, antes, borrar));
  });
  const n = paginas.length;
  const terminar = boton('Terminar', finalizar, 'principal');
  pantalla(deFotos ? cuantas(n) : `Albarán de ${cuantas(n)}`,
    crear('ol', { className: 'esc-lista' }, ...fichas), ...(n < maximo ? [boton(`Añadir ${NOMBRES[0]}`, anadir)] : []), terminar);
}

async function finalizar() {
  entrega = Date.now().toString(36) + Math.random().toString(36).slice(2);
  const { aviso, barra } = pantalla(deFotos ? 'Guardando…' : 'Creando el PDF…', crear('div', { className: 'esc-vista' }));
  let pdf = null;
  try {
    if (!deFotos) pdf = await crearPdf(paginas);
  } catch (e) {
    aviso.textContent = `No se ha podido crear el PDF: ${e.message}`;
    barra.append(boton('Volver', lista));
    return;
  }
  if (directo) {
    // La app recoge todo en el momento, aunque su pestaña esté parada: esta se puede cerrar ya.
    try {
      if (appViva()) { directo.entregar(pdf, sueltas(), parte(true)); return despedir(); }
    } catch (e) { console.warn(e); }
    return directo.vuelve ? volverALaApp(pdf) : guardarAMano(pdf);
  }
  if (!app || app.closed) return guardarAMano(pdf);

  aviso.textContent = 'Enviando a la aplicación…';
  // La app confirma cuando recibe el albarán. En el móvil su pestaña puede estar parada hasta que se vuelve a ella,
  // así que tardar en confirmar no es un error: el albarán ya está en camino.
  const recibido = new Promise((bien) => { acuse = () => bien(true); });
  recibido.then(() => {
    dejarDeEsperar();
    despedir();
  });
  const mandar = () => entregar(pdf).catch(() => { dejarDeEsperar(); guardarAMano(pdf); });
  if (destino) mandar(); else alConectar = mandar;
  if (await Promise.race([recibido, new Promise((r) => setTimeout(r, 2500))]) || !acuse) return;

  pantalla(deFotos ? 'Fotos listas' : 'Albarán listo', crear('div', { className: 'esc-texto' },
    crear('p', { className: 'esc-grande', textContent: 'Vuelve a la pestaña de la aplicación' }),
    crear('p', { textContent: `${deFotos ? 'Las fotos aparecen' : 'El albarán aparece'} allí al abrirla, y esta pestaña se cierra sola.` }),
    ...(pdf ? [boton('No aparece: guardar el PDF', () => guardarAMano(pdf))] : [])));
}

// El móvil ha descargado la pestaña de la app. Se abre otra vez, delante, con lo escaneado dentro: así no hay que buscarla.
// Esta se queda detrás hasta que la app confirma que lo tiene, por si no hubiera cobertura, y entonces se cierra sola.
let buscando = null;
let entrega = ''; // distinta en cada envío: así la app no recoge dos veces la misma
async function volverALaApp(pdf) {
  esperarApp(pdf);
  if (!directo.direccion || !navigator.onLine) return;
  if (!directo.formulario) { pestana = window.open(directo.direccion, '_blank') || pestana; return; }
  // Un formulario llega a la app aunque el navegador no deje hablar a las dos pestañas.
  const datos = await aBase64(pdf || await crearPdf(paginas));
  const nombre = `app${Date.now()}`, nueva = window.open('', nombre);
  if (!nueva) return; // sin permiso para abrirla sola: queda el botón
  pestana = nueva;
  const campos = { entrega, modo: opciones.modo, contexto: JSON.stringify(directo.contexto), pdf: datos.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''), parte: JSON.stringify(parte(false)) };
  const formulario = crear('form', { method: 'post', action: directo.direccion, target: nombre, hidden: true },
    ...Object.entries(campos).map(([name, value]) => crear('input', { type: 'hidden', name, value })));
  document.body.append(formulario);
  formulario.submit();
  formulario.remove();
}
const aBase64 = (blob) => new Promise((bien, mal) => {
  const l = new FileReader();
  l.onload = () => bien(l.result.split(',')[1]);
  l.onerror = () => mal(l.error);
  l.readAsDataURL(blob);
});

function esperarApp(pdf) {
  const sinRed = !navigator.onLine;
  pantalla(deFotos ? 'Foto lista' : 'Albarán listo', crear('div', { className: 'esc-texto' },
    crear('p', { className: 'esc-grande', textContent: sinRed ? 'No hay conexión' : directo.direccion ? 'Abriendo la aplicación…' : 'Vuelve a la pestaña de la aplicación' }),
    crear('p', { textContent: `${sinRed ? 'Cuando la recuperes, pulsa el botón.' : directo.direccion ? 'Si no se abre, pulsa el botón.' : 'Se abrirá otra vez y lo recogerá sola.'} Aquí ${paginas.length > 1 ? 'siguen guardadas' : 'sigue guardada'} ${deFotos ? 'la foto' : paginas.length > 1 ? `las ${cuantas(paginas.length)}` : 'la página'}.` }),
    ...(directo.direccion ? [boton('Volver a la aplicación', () => volverALaApp(pdf), 'principal')] : []),
    ...(maximo > 1 ? [boton('Seguir escaneando', () => { dejarDeBuscar(); lista(); })] : []),
    boton(pdf ? 'Guardar el PDF en el móvil' : 'Guardar en el móvil', () => { dejarDeBuscar(); guardarAMano(pdf); })));

  const marcos = (w) => [w, ...Array.from({ length: w.length }, (_, i) => marcos(w[i])).flat()];
  const alContestar = (e) => {
    if (e.origin !== origin || e.data?.canal !== CANAL) return;
    if (e.data.tipo === 'recojo') e.source.postMessage({ canal: CANAL, tipo: 'entrega', entrega, modo: opciones.modo, contexto: directo.contexto, pdf, paginas: sueltas(), parte: parte(false) }, origin);
    if (e.data.tipo === 'recogido') { dejarDeBuscar(); despedir(); }
  };
  const buscar = () => {
    // Solo le llega a una página de la misma app: las demás son de otro origen.
    try { marcos(pestana).forEach((w) => w.postMessage({ canal: CANAL, tipo: 'pendiente', entrega, contexto: directo.contexto }, origin)); } catch { /* se está cargando */ }
  };
  dejarDeBuscar();
  addEventListener('message', alContestar);
  const reloj = setInterval(buscar, 700);
  // Mientras tenga este bloqueo, Chrome no congela la pestaña al dejar de verla.
  let soltarBloqueo = () => {};
  navigator.locks?.request('escaner-esperando', { mode: 'shared' }, () => new Promise((r) => { soltarBloqueo = r; })).catch(() => {});
  buscando = () => { clearInterval(reloj); soltarBloqueo(); removeEventListener('message', alContestar); };
  buscar();
}
function dejarDeBuscar() { buscando?.(); buscando = null; }

function despedir() {
  vaciar();
  window.close();
  pantalla('Enviado', crear('div', { className: 'esc-texto' }, crear('p', { textContent: 'Ya puedes volver a la pestaña de la aplicación.' })));
}

function dejarDeEsperar() { acuse = alConectar = null; }

// Salida cuando no hay app que lo reciba: guardar o compartir desde el móvil.
function guardarAMano(pdf) {
  const d = new Date(), dos = (v) => String(v).padStart(2, '0');
  const base = `${deFotos ? 'Foto' : 'Albaran'} ${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}${dos(d.getMinutes())}`;
  const archivos = pdf ? [new File([pdf], `${base}.pdf`, { type: 'application/pdf' })]
    : paginas.map((p, i) => new File([p.blob], `${base} ${i + 1}.jpg`, { type: 'image/jpeg' }));
  const urls = archivos.map((a) => URL.createObjectURL(a)), soltar = () => urls.forEach((u) => URL.revokeObjectURL(u));
  const acciones = [boton('Volver', () => { soltar(); lista(); })];
  if (navigator.canShare?.({ files: archivos })) {
    acciones.push(boton('Compartir', () => navigator.share({ files: archivos }).catch(() => {})));
  }
  acciones.push(boton('Guardar', () => archivos.forEach((a, i) => crear('a', { href: urls[i], download: a.name }).click()), 'principal'));
  const n = paginas.length, peso = archivos.reduce((t, a) => t + a.size, 0);
  const texto = crear('div', { className: 'esc-texto' },
    crear('p', { textContent: `${cuantas(n)}, ${Math.max(1, Math.round(peso / 1024))} KB` }),
    ...(app ? [crear('p', { textContent: 'La aplicación no contesta. Guarda aquí el archivo y súbelo después desde ella.' })] : []),
    boton(deFotos ? 'Empezar de nuevo' : 'Empezar otro albarán', () => { soltar(); vaciar(); anadir(); }));
  pantalla(pdf ? 'PDF listo' : 'Fotos listas', texto, ...acciones);
}

function vaciar() {
  paginas.forEach((p) => URL.revokeObjectURL(p.url));
  paginas = [];
}

async function cancelar() {
  if (directo) {
    try { directo.cancelar(); } catch { /* la app ya no está: se cierra igual */ }
    window.close();
  } else if (await hayConexion()) {
    enviar({ tipo: 'cancelado' });
    window.close();
  }
  pantalla('Escáner cerrado', crear('div', { className: 'esc-vista' }), boton('Abrir el escáner', anadir, 'principal'));
}

if (directo?.paginas?.length) {
  paginas = directo.paginas.map(conVista);
  lista();
} else anadir();
