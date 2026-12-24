// Página del escáner. Abierta desde una app de GAS, le devuelve la foto;
// abierta directamente, permite probar la cámara y guardar el resultado.
import { escanear } from './escaner.js';

const CANAL = 'escaner-albaranes';
// Solo se entrega la foto a páginas de Google Apps Script.
const ORIGEN_GAS = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/;

const raiz = document.getElementById('escaner');
const app = window.opener;
let destino = null, id = null, acuse = null;

if (app) {
  addEventListener('message', (e) => {
    if (e.source !== app || e.data?.canal !== CANAL || !ORIGEN_GAS.test(e.origin)) return;
    if (e.data.tipo === 'abrir') { destino = e.origin; id = e.data.id; }
    if (e.data.tipo === 'recibido' && e.data.id === id) acuse?.();
  });
  // Saludo sin datos: la app contesta con «abrir» y así se conoce su origen.
  let intentos = 0;
  const saludar = () => app.postMessage({ canal: CANAL, tipo: 'listo' }, '*');
  const saludo = setInterval(() => {
    if (destino || ++intentos > 40) clearInterval(saludo);
    else saludar();
  }, 250);
  saludar();
}

const enviar = (datos, transferir) => app.postMessage({ canal: CANAL, id, ...datos }, destino, transferir);

async function esperarConexion() {
  for (let i = 0; app && !destino && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
}

async function entregar(foto, decir) {
  await esperarConexion();
  if (!destino) return;
  decir('Enviando…');
  const bytes = await foto.blob.arrayBuffer();
  await new Promise((bien, mal) => {
    const limite = setTimeout(() => mal(new Error('la aplicación no responde. ¿Sigue abierta su pestaña?')), 10000);
    acuse = () => { clearTimeout(limite); bien(); };
    enviar({ tipo: 'foto', bytes, mime: foto.blob.type, ancho: foto.ancho, alto: foto.alto }, [bytes]);
  });
}

function pantallaFinal(foto) {
  const url = foto && URL.createObjectURL(foto.blob);
  raiz.innerHTML = `<div class="esc"><div class="esc-aviso"></div><div class="esc-vista"></div><div class="esc-barra"></div></div>`;
  const barra = raiz.querySelector('.esc-barra');
  const otra = document.createElement('button');
  otra.textContent = foto ? 'Otra foto' : 'Abrir el escáner';
  otra.onclick = () => { if (url) URL.revokeObjectURL(url); empezar(); };
  raiz.querySelector('.esc-aviso').textContent = foto
    ? `Foto de ${foto.ancho} × ${foto.alto} píxeles, ${Math.round(foto.blob.size / 1024)} KB`
    : 'Escáner cerrado';
  barra.append(otra);
  if (foto) {
    const img = Object.assign(new Image(), { src: url, className: 'esc-final', alt: 'Albarán recortado' });
    raiz.querySelector('.esc-vista').append(img);
    const guardar = Object.assign(document.createElement('button'), { textContent: 'Guardar', className: 'principal' });
    guardar.onclick = () => Object.assign(document.createElement('a'), { href: url, download: 'albaran.jpg' }).click();
    barra.append(guardar);
  }
}

async function empezar() {
  const foto = await escanear(raiz, { alAceptar: entregar });
  if (!foto) await esperarConexion();
  if (destino) {
    if (!foto) enviar({ tipo: 'cancelado' });
    window.close();
    raiz.innerHTML = '<div class="esc"><div class="esc-aviso">Listo. Ya puedes volver a la pestaña de la aplicación.</div></div>';
  } else pantallaFinal(foto);
}

empezar();
