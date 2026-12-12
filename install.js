// "Add to home screen" card. It never shows once the app runs from its icon,
// after Android reports the install, or after the person taps "Ya la agregué".
import { icon } from './icons/ui.js';

const KEY = 'viaje.instalada';
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const inApp = /FBAN|FBAV|Instagram|Line\/|; wv\)/.test(ua);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const shareIcon = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M8 10H6v11h12V10h-2"/></svg>';

const dot = (glyph) => `<span class="btn-dot" aria-hidden="true">${icon(glyph)}</span>`;

let prompt = null; // Chrome's saved install dialog, usable once

function content() {
  if (inApp) {
    return `<p>Abriste el enlace dentro de otra app. Ábrelo en ${isIOS ? 'Safari' : 'Chrome'} para poder instalarla.</p>`;
  }
  if (prompt) {
    return `<p>Queda con su ícono en tu celular y abre sin internet.</p>
      <button type="button" class="btn btn-accent btn-block" data-install-now><span>Instalar app</span>${dot('arrow')}</button>`;
  }
  const steps = isIOS
    ? [`Toca <strong>Compartir</strong> ${shareIcon} (si no lo ves, está dentro de <strong>···</strong>).`,
      'Elige <strong>Agregar a inicio</strong>.',
      'Abre <strong>Viaje</strong> desde el ícono.']
    : ['Abre el menú <strong>⋮</strong> del navegador.',
      'Elige <strong>Instalar app</strong> o <strong>Agregar a la pantalla principal</strong>.'];
  return `<ol>${steps.map((step) => `<li>${step}</li>`).join('')}</ol>
    <button type="button" class="btn btn-quiet btn-block" data-install-done><span>Ya la agregué</span>${dot('check')}</button>`;
}

function paint() {
  const show = (isIOS || isAndroid) && !standalone() && !localStorage.getItem(KEY);
  for (const slot of document.querySelectorAll('[data-install]')) {
    slot.hidden = !show;
    slot.innerHTML = show ? `<h2>Úsala como app</h2>${content()}` : '';
  }
}

function done() {
  localStorage.setItem(KEY, '1');
  paint();
}

document.addEventListener('click', async (event) => {
  if (event.target.closest('[data-install-done]')) done();
  if (event.target.closest('[data-install-now]') && prompt) {
    const dialog = prompt;
    prompt = null;
    await dialog.prompt();
    const { outcome } = await dialog.userChoice;
    if (outcome === 'accepted') done();
    else paint();
  }
});

// Chrome only fires this while the app is not installed, so an old "installed" mark is stale.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  prompt = event;
  localStorage.removeItem(KEY);
  paint();
});
window.addEventListener('appinstalled', done);

// Android shares storage between the installed app and Chrome, so remember it for the browser too.
if (standalone()) localStorage.setItem(KEY, '1');
paint();
