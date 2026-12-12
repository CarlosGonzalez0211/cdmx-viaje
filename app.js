// Trip companion. Every trip fact on screen comes from the decrypted data; none lives in this file.
import { icon } from './icons/ui.js';

const TZ = 'America/Mexico_City';
const CHECK_KEY = 'viaje.lista';
const ADDED_KEY = 'viaje.agregados';
const TABS = [
  ['hoy', 'Hoy', 'ticket'],
  ['plan', 'Plan', 'calendar'],
  ['eventos', 'Eventos', 'star'],
  ['mapa', 'Mapa', 'map'],
  ['info', 'Info', 'info'],
];
const KINDS = [
  ['todo', 'Todo', 'pin'],
  ['hospedaje', 'Hospedaje', 'bed'],
  ['concierto', 'Concierto', 'music'],
  ['actividades', 'Actividades', 'star'],
  ['aeropuertos', 'Aeropuertos', 'plane'],
];
const ADD_DEFAULT = 'quien organiza';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let trip = null;

/* ---------- small helpers ---------- */

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const safeUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

const num = (value) => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value))
  ? null : Number(value));

const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const range = (a, b) => (Math.round(a) === Math.round(b) ? money(a) : `${money(a)} a ${money(b)}`);
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const dateText = (iso, options) => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...options })
  .format(new Date(`${iso}T12:00:00Z`));
const longDate = (iso) => dateText(iso, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
const dayMonth = (iso) => dateText(iso, { day: 'numeric', month: 'long' });
const weekdayShort = (iso) => dateText(iso, { weekday: 'short' }).replace('.', '');
const monthShort = (iso) => dateText(iso, { month: 'short' }).replace('.', '');
const dayNumber = (iso) => Number(iso.slice(8, 10));
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/* ---------- time: each event is read in the time zone of its own place ---------- */

function wall(epoch, zone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(epoch));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function epochOf(date, time, zone = TZ) {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  try {
    let epoch = asUtc;
    for (let i = 0; i < 2; i++) epoch = asUtc - (Date.parse(`${wall(epoch, zone)}:00Z`) - epoch);
    return epoch;
  } catch {
    return zone === TZ ? null : epochOf(date, time, TZ); // unknown zone on an old browser
  }
}

// ?hoy=YYYY-MM-DDTHH:MM (destination time) previews any moment of the trip.
function now() {
  const test = new URLSearchParams(location.search).get('hoy');
  const match = test?.match(/^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?/);
  const epoch = (match && epochOf(match[1], match[2] ?? '00:00')) ?? Date.now();
  return { epoch, date: wall(epoch, TZ).slice(0, 10) };
}

function relative(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `en ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `en ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'en 1 día' : `en ${days} días`;
}

/* ---------- model ---------- */

const placeById = (id) => trip.lugares.find((p) => p.id === id);
const hasPoint = (p) => p && num(p.lat) !== null && num(p.lng) !== null;
// A street address beats hand-placed coordinates when the place has one.
const directions = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.direccion
  ? encodeURIComponent(p.direccion) : `${num(p.lat)},${num(p.lng)}`}`;

function tripDates() {
  const dates = [];
  for (let t = Date.parse(`${trip.inicio}T12:00:00Z`); dates.length < 40; t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (iso > trip.fin) break;
    dates.push(iso);
  }
  return dates;
}

const activities = () => (trip.actividades ?? []).filter(Boolean).map((a) => ({
  titulo: a.nombre || 'Actividad',
  tipo: a.tipo,
  nota: a.nota,
  link: safeUrl(a.link),
  fecha: a.fecha || null,
  hora: /^\d{1,2}:\d\d$/.test(a.hora ?? '') ? a.hora.padStart(5, '0') : null,
  place: hasPoint(a) ? { nombre: a.nombre || 'Actividad', nota: a.nota, lat: a.lat, lng: a.lng, tipo: 'actividades' } : null,
  actividad: true,
}));

/* ---------- suggested events: what each phone adds is kept in that phone ---------- */

const stored = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
};

const suggestions = () => trip.sugerencias ?? [];

const added = () => {
  const saved = stored(ADDED_KEY);
  return suggestions().filter((s) => saved[s.id]).map((s) => ({
    id: s.id,
    titulo: s.nombre,
    tipo: s.categoria,
    nota: [s.precio && `Precio: ${s.precio}`, s.nota].filter(Boolean).join('. '),
    link: safeUrl(s.link),
    fecha: saved[s.id].fecha,
    hora: saved[s.id].hora || null,
    place: { nombre: s.recinto, nota: s.nombre, direccion: s.direccion, lat: s.lat, lng: s.lng, tipo: 'actividades' },
    actividad: true,
    agregado: true,
  }));
};

function days() {
  const extra = [...activities(), ...added()];
  return tripDates().map((fecha, index) => {
    const day = trip.dias.find((d) => d.fecha === fecha);
    const planned = (day?.eventos ?? []).map((e) => ({ ...e, fecha, place: placeById(e.lugar) }));
    const events = [...planned, ...extra.filter((a) => a.fecha === fecha)].map((e) => {
      const zone = e.place?.zona || TZ;
      const isShow = fecha === trip.concierto?.fecha && e.hora === trip.concierto?.hora && e.place?.tipo === 'concierto';
      return { ...e, fecha, zone, isShow, at: e.hora ? epochOf(fecha, e.hora, zone) : null };
    });
    events.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    return { fecha, index, titulo: day?.titulo ?? 'Día libre', events };
  });
}

const ideas = () => {
  const dates = new Set(tripDates());
  return activities().filter((a) => !dates.has(a.fecha));
};

// The concert counts as happening for a few hours after it starts; everything else passes at its start time.
const SHOW_MS = 3 * 3600000;
const isPast = (e, at) => e.at !== null && (e.isShow ? at >= e.at + SHOW_MS : at > e.at);
const isLive = (e, at) => Boolean(e?.isShow) && e.at !== null && at >= e.at && !isPast(e, at);
const upNext = (all, at) => all.flatMap((d) => d.events).find((e) => e.at !== null && !isPast(e, at));

/* ---------- shared pieces ---------- */

const button = (href, label, { kind = 'ink', glyph = 'arrow', external = true, block = false } = {}) => `
  <a class="btn btn-${kind}${block ? ' btn-block' : ''}" href="${esc(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>
    <span>${esc(label)}</span><span class="btn-dot" aria-hidden="true">${icon(glyph)}</span>
  </a>`;

const tag = (text, tone = '') => `<span class="tag ${tone}">${esc(capital(text))}</span>`;

const sectionTitle = (title, aside = '') => `
  <div class="section-head"><h2>${esc(title)}</h2>${aside ? `<span>${esc(aside)}</span>` : ''}</div>`;

const masthead = (title, eyebrow) => `
  <header class="masthead rise">
    <p class="eyebrow">${esc(eyebrow)}</p>
    <h1>${esc(title)}</h1>
  </header>`;

const placeName = (e) => (e.agregado ? `${e.place.nombre} · ${e.place.direccion}`
  : e.place && !e.actividad ? e.place.nombre : '');

function eventActions(e, kind = 'quiet') {
  const items = [];
  if (hasPoint(e.place)) items.push(button(directions(e.place), 'Cómo llegar', { kind, glyph: 'route' }));
  if (e.link) items.push(button(e.link, 'Abrir enlace', { kind, glyph: 'external' }));
  if (e.agregado) items.push(`<button type="button" class="btn btn-quiet" data-remove="${esc(e.id)}"><span>Quitar</span><span class="btn-dot" aria-hidden="true">−</span></button>`);
  return items.length ? `<div class="actions">${items.join('')}</div>` : '';
}

function eventRow(e, { past = false, next = false, live = false } = {}) {
  return `
    <li class="event${e.isShow ? ' is-show' : ''}${past ? ' is-past' : ''}${next ? ' is-next' : ''}">
      <p class="event-time">${e.hora ? `<time>${esc(e.hora)}</time>` : '<span class="no-time">Sin hora</span>'}
        ${e.zone !== TZ ? '<small>hora local</small>' : ''}</p>
      <div class="event-body">
        ${e.isShow ? tag('Concierto', 'tag-paper') : ''}
        ${e.actividad && e.tipo ? tag(e.tipo) : ''}
        ${next ? tag(live ? 'Ahora' : 'Sigue', e.isShow ? 'tag-paper' : 'tag-accent') : ''}
        <h3>${esc(e.titulo)}</h3>
        ${placeName(e) ? `<p class="event-place">${esc(placeName(e))}</p>` : ''}
        ${e.nota ? `<p class="event-note">${esc(e.nota)}</p>` : ''}
        ${eventActions(e, e.isShow ? 'paper' : 'quiet')}
      </div>
    </li>`;
}

const emptyDay = () => `
  <div class="empty">
    <p class="empty-title">Aún sin planes</p>
    <p>Para agregar algo, manda el link a ${esc(trip.encargado || ADD_DEFAULT)}.</p>
  </div>`;

/* ---------- Hoy ---------- */

function concertPoster() {
  const c = trip.concierto;
  if (!c) return '';
  const venue = placeById(c.lugar);
  return `
    <article class="poster rise" style="--i:2">
      <div class="poster-top">
        <p class="poster-kicker">El concierto</p>
        <h2 class="poster-artist">${esc(c.artista)}</h2>
        <p class="poster-when"><span>${esc(longDate(c.fecha))}</span><strong>${esc(c.hora)}</strong></p>
        <p class="poster-venue">${esc(venue?.nombre ?? c.lugar)}</p>
      </div>
      <div class="tear" aria-hidden="true"></div>
      <div class="poster-stub">
        <p>${esc(c.nota)}</p>
        ${hasPoint(venue) ? button(directions(venue), 'Cómo llegar', { kind: 'paper', glyph: 'route', block: true }) : ''}
      </div>
    </article>`;
}

const daysLeft = (n) => (n === 1 ? 'falta 1 día' : `faltan ${n} días`);

function deadlineSentence(today, date) {
  const left = daysBetween(today, date);
  if (left < 0) return `La fecha límite venció el ${dayMonth(date)}, revisen el precio`;
  if (left === 0) return `Hoy es el último día para comprar (${dayMonth(date)})`;
  return `Fecha límite ${dayMonth(date)} (${daysLeft(left)})`;
}

function chosenBag() {
  const list = trip.vuelosCosto.equipaje;
  return list.find((o) => o.elegida) ?? list[0];
}

function pendingList(today) {
  const rows = [];
  const cost = trip.vuelosCosto;
  const lodging = trip.hospedaje;
  const flights = (trip.vuelos ?? []).filter((v) => v.estado !== 'comprado');
  if (flights.length) {
    rows.push({
      href: '#/info/vuelos', glyph: 'plane', title: 'Comprar vuelos', status: flights[0].estado,
      detail: `${deadlineSentence(today, cost.fechaLimite)}. Precio visto: ${money(chosenBag().porPersona)} por persona.`,
    });
  }
  if (lodging && lodging.estado !== 'reservado') {
    rows.push({
      href: '#/info/hospedaje', glyph: 'bed', title: `Reservar ${lodgingLabel()}`, status: lodging.estado,
      detail: lodging.nombre,
    });
  }
  if (trip.concierto && trip.concierto.boletosEstado !== 'comprados') {
    rows.push({
      href: '#/info/presupuesto', glyph: 'ticket', title: `Boletos de ${trip.concierto.artista}`, status: 'por confirmar',
      detail: trip.concierto.boletos,
    });
  }
  return `
    <section class="block rise" style="--i:3">
      ${sectionTitle('Lo que falta')}
      ${rows.length ? `<ul class="pending">${rows.map((r) => `
        <li><a href="${r.href}">
          <span class="pending-icon">${icon(r.glyph)}</span>
          <span class="pending-text"><strong>${esc(r.title)}</strong><span>${esc(r.detail)}</span>${tag(r.status, 'tag-accent')}</span>
          ${icon('arrow', 'pending-arrow')}
        </a></li>`).join('')}</ul>` : '<p class="empty-title">Todo listo</p>'}
    </section>`;
}

function lodgingLabel() {
  const place = placeById(trip.hospedaje?.lugar);
  return place ? place.nombre.replace(/\s*\(.*\)\s*$/, '') : 'hospedaje';
}

function hoyBefore(today) {
  const left = daysBetween(today, trip.inicio);
  const sameMonth = trip.inicio.slice(0, 7) === trip.fin.slice(0, 7);
  const span = `${dayNumber(trip.inicio)}${sameMonth ? '' : ` ${monthShort(trip.inicio)}`} al ${dayNumber(trip.fin)} ${monthShort(trip.fin)}`;
  return `
    <header class="countdown rise">
      <p class="eyebrow">${esc(trip.titulo)}</p>
      <h1>
        <span class="countdown-label">${left === 1 ? 'Falta' : 'Faltan'}</span>
        <span class="countdown-row">
          <span class="countdown-number${left > 99 ? ' is-long' : ''}">${left}</span>
          <span class="countdown-unit"><span>${left === 1 ? 'día' : 'días'}</span><small>${esc(span)}</small></span>
        </span>
      </h1>
    </header>
    ${concertPoster()}
    ${pendingList(today)}`;
}

function hoyDuring(time) {
  const all = days();
  const current = all.find((d) => d.fecha === time.date);
  const next = upNext(all, time.epoch);
  const live = isLive(next, time.epoch);
  const when = !next || live ? '' : next.fecha === time.date ? relative(next.at - time.epoch)
    : daysBetween(time.date, next.fecha) === 1 ? 'mañana' : longDate(next.fecha);
  return `
    <header class="masthead rise">
      <p class="eyebrow">Día ${current.index + 1} de ${all.length} · ${esc(current.titulo)}</p>
      <h1>${esc(capital(weekdayShort(current.fecha)))} ${dayNumber(current.fecha)}</h1>
    </header>
    ${next ? `
      <article class="next rise${next.isShow ? ' is-show' : ''}" style="--i:1">
        <p class="next-kicker"><span>${live ? 'Ahora' : 'Lo que sigue'}</span><span>${esc(when)}</span></p>
        <p class="next-time">${esc(next.hora)}${next.zone !== TZ ? '<small>hora local</small>' : ''}</p>
        <h2>${esc(next.titulo)}</h2>
        ${placeName(next) ? `<p class="event-place">${esc(placeName(next))}</p>` : ''}
        ${next.nota ? `<p class="event-note">${esc(next.nota)}</p>` : ''}
        ${next.isShow && trip.concierto.nota ? `<p class="event-note">${esc(trip.concierto.nota)}</p>` : ''}
        ${eventActions(next, next.isShow ? 'paper' : 'accent')}
      </article>` : `
      <div class="empty rise" style="--i:1"><p class="empty-title">No quedan planes</p></div>`}
    <section class="block rise" style="--i:2">
      ${sectionTitle('El día de hoy')}
      ${current.events.length
    ? `<ol class="compact">${current.events.map((e) => `
          <li class="${isPast(e, time.epoch) ? 'is-past' : ''}${e === next ? ' is-next' : ''}">
            <span class="compact-time">${esc(e.hora ?? '')}</span><span>${esc(e.titulo)}</span>
          </li>`).join('')}</ol>`
    : emptyDay()}
      <a class="btn btn-quiet btn-block" href="#/plan/${esc(current.fecha)}"><span>Ver el día en el plan</span><span class="btn-dot" aria-hidden="true">${icon('arrow')}</span></a>
    </section>`;
}

function hoyAfter() {
  return `
    <header class="masthead masthead-big rise">
      <p class="eyebrow">${esc(trip.titulo)}</p>
      <h1>Hasta la próxima</h1>
    </header>
    <article class="poster rise" style="--i:1">
      <div class="poster-top">
        <p class="poster-kicker">El viaje terminó el ${esc(longDate(trip.fin))}</p>
        <h2 class="poster-artist">${esc(trip.concierto?.artista ?? '')}</h2>
        <p class="poster-venue">Buen regreso y gracias por el viaje.</p>
      </div>
    </article>`;
}

function renderHoy() {
  const time = now();
  if (time.date < trip.inicio) return hoyBefore(time.date);
  if (time.date > trip.fin) return hoyAfter();
  return hoyDuring(time);
}

/* ---------- Plan ---------- */

function renderPlan(arg) {
  const all = days();
  const time = now();
  const day = all.find((d) => d.fecha === arg) ?? all.find((d) => d.fecha === time.date) ?? all[0];
  const next = upNext(all, time.epoch);
  const running = time.date >= trip.inicio && time.date <= trip.fin;
  const loose = ideas();
  return `
    ${masthead('Plan', trip.titulo)}
    <div class="daystrip rise" style="--i:1" role="group" aria-label="Elegir día">
      ${all.map((d) => `
        <button type="button" data-day="${esc(d.fecha)}" aria-pressed="${d === day}"
          aria-label="${esc(longDate(d.fecha))}" class="${d.events.some((e) => e.isShow) ? 'has-show' : ''}">
          <span>${esc(weekdayShort(d.fecha))}</span><strong>${dayNumber(d.fecha)}</strong>
        </button>`).join('')}
    </div>
    <section class="block rise" style="--i:2" aria-live="polite">
      ${sectionTitle(day.titulo, longDate(day.fecha))}
      ${day.events.length ? `<ol class="timeline">${day.events.map((e) => eventRow(e, {
    past: running && isPast(e, time.epoch),
    next: running && e === next,
    live: isLive(e, time.epoch),
  })).join('')}</ol>` : emptyDay()}
    </section>
    ${loose.length ? `
      <section class="block rise" style="--i:3">
        ${sectionTitle('Ideas', 'Sin fecha')}
        <ul class="ideas">${loose.map((a) => `
          <li>
            ${a.tipo ? tag(a.tipo) : ''}
            <h3>${esc(a.titulo)}</h3>
            ${a.nota ? `<p class="event-note">${esc(a.nota)}</p>` : ''}
            ${eventActions(a)}
          </li>`).join('')}</ul>
      </section>` : ''}`;
}

/* ---------- Eventos ---------- */

const CATEGORIES = [
  ['todo', 'Todo'], ['comedia', 'Comedia'], ['concierto', 'Música'], ['bazar', 'Bazares'],
  ['teatro', 'Teatro'], ['expo', 'Museos'], ['deporte', 'Deporte'], ['experiencia', 'Experiencias'],
];
const picker = { day: 'todo', category: 'todo' };

const minutesOf = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

// Warns when the chosen day and time run into the flights or the concert.
function clash(fecha, hora) {
  const t = hora ? minutesOf(hora) : null;
  if (fecha === trip.concierto?.fecha && t !== null && t >= 16 * 60) return 'Choca con el concierto de NSQK.';
  if (fecha === trip.inicio && t !== null && t < 14 * 60) return 'Ese día apenas van llegando.';
  if (fecha === trip.fin && (t === null || t >= 15 * 60)) return 'Ojo: ese día salen al aeropuerto a las 17:30.';
  return '';
}

function suggestionCard(s, saved) {
  const mine = saved[s.id];
  const fecha = mine?.fecha ?? (s.fechas.includes(picker.day) ? picker.day : s.fechas[0]);
  const hora = mine ? mine.hora : s.hora ?? '';
  const link = safeUrl(s.link);
  const warning = clash(fecha, hora);
  return `
    <li class="idea${mine ? ' is-added' : ''}" data-event="${esc(s.id)}">
      ${tag(CATEGORIES.find((c) => c[0] === s.categoria)?.[1] ?? s.categoria)}
      ${tag(s.confirmado ? 'Verificado' : 'Por confirmar', s.confirmado ? '' : 'tag-accent')}
      <h3>${esc(s.nombre)}</h3>
      <p class="event-place">${esc(s.recinto)}</p>
      <p class="event-note">${esc(s.direccion)}</p>
      <p class="event-note">${esc(s.fechas.map((f) => `${weekdayShort(f)} ${dayNumber(f)}`).join(', '))} · ${esc(s.hora ?? 'hora sin publicar')} · ${esc(s.precio)}</p>
      ${s.nota ? `<p class="event-note">${esc(s.nota)}</p>` : ''}
      <div class="when">
        <label>Día<select data-field="fecha"${mine ? ' disabled' : ''}>${s.fechas.map((f) => `
          <option value="${esc(f)}"${f === fecha ? ' selected' : ''}>${esc(capital(weekdayShort(f)))} ${dayNumber(f)}</option>`).join('')}</select></label>
        <label>Hora<input type="time" data-field="hora" value="${esc(hora)}"${mine ? ' disabled' : ''}></label>
      </div>
      ${warning ? `<p class="callout">${esc(warning)}</p>` : ''}
      <div class="actions">
        ${mine
    ? `<button type="button" class="btn btn-ink" data-remove="${esc(s.id)}"><span>Agregado · Quitar</span><span class="btn-dot" aria-hidden="true">${icon('check')}</span></button>`
    : `<button type="button" class="btn btn-accent" data-add="${esc(s.id)}"><span>Agregar al itinerario</span><span class="btn-dot" aria-hidden="true">+</span></button>`}
        ${button(directions(s), 'Cómo llegar', { kind: 'quiet', glyph: 'route' })}
        ${link ? button(link, 'Ver fuente', { kind: 'quiet', glyph: 'external' }) : ''}
      </div>
    </li>`;
}

function renderEventos() {
  const saved = stored(ADDED_KEY);
  const list = suggestions()
    .filter((s) => picker.day === 'todo' || s.fechas.includes(picker.day))
    .filter((s) => picker.category === 'todo' || s.categoria === picker.category);
  const chip = (group, id, label) => `
    <button type="button" data-pick="${group}" data-value="${esc(id)}" aria-pressed="${picker[group] === id}">${esc(label)}</button>`;
  return `
    ${masthead('Eventos', trip.titulo)}
    <div class="chips rise" style="--i:1" role="group" aria-label="Filtrar por día">
      ${chip('day', 'todo', 'Todos')}${tripDates().map((f) => chip('day', f, `${capital(weekdayShort(f))} ${dayNumber(f)}`)).join('')}
    </div>
    <div class="chips rise" style="--i:1" role="group" aria-label="Filtrar por tipo">
      ${CATEGORIES.map(([id, label]) => chip('category', id, label)).join('')}
    </div>
    <p class="fine">Revisado el ${esc(dayMonth(trip.sugerenciasRevisado ?? trip.actualizado))}. Todavía falta que se anuncien cosas: confirmen antes de comprar. Lo que agreguen se guarda solo en este teléfono.</p>
    <ul class="ideas events-list">${list.map((s) => suggestionCard(s, saved)).join('')
    || '<li><p>No hay nada anunciado con ese filtro.</p></li>'}</ul>`;
}

// Redraws the current screen after adding or removing, keeping focus on the same card.
function changed(id) {
  painted.eventos = painted.plan = painted.hoy = null;
  if (map.leaflet) { drawMap(); }
  render();
  $(`#view-eventos [data-event="${CSS.escape(id)}"] button`)?.focus({ preventScroll: true });
}

/* ---------- Mapa ---------- */

const map = { leaflet: null, layer: null, markers: [], filter: 'todo', tilesFailed: false };

const kindOf = (tipo) => (tipo === 'hospedaje' || tipo === 'concierto' ? tipo
  : tipo === 'aeropuerto' ? 'aeropuertos' : 'actividades');
const glyphOf = (kind) => KINDS.find((k) => k[0] === kind)[2];

function points() {
  return [...trip.lugares.filter(hasPoint), ...[...activities(), ...added()].map((a) => a.place).filter(hasPoint)]
    .map((p) => ({ ...p, kind: kindOf(p.tipo) }));
}

const visiblePoints = () => points().filter((p) => map.filter === 'todo' || p.kind === map.filter);

// Fitting stays on the destination: points far from the venue (the home airport) are left out.
// "Todo" uses a tighter area so one far airport does not zoom out until the other pins cover each other.
function nearby(list) {
  const span = map.filter === 'todo' ? 0.2 : 1.5;
  const all = points();
  const anchor = all.find((p) => p.kind === 'concierto') ?? all.find((p) => p.kind === 'hospedaje') ?? all[0];
  const close = list.filter((p) => Math.abs(p.lat - anchor.lat) < span && Math.abs(p.lng - anchor.lng) < span);
  return close.length ? close : list;
}

const popup = (p) => `
  <h3>${esc(p.nombre)}</h3>
  ${p.nota ? `<p>${esc(p.nota)}</p>` : ''}
  <a class="btn btn-accent" href="${esc(directions(p))}" target="_blank" rel="noopener noreferrer">
    <span>Abrir en Google Maps</span><span class="btn-dot" aria-hidden="true">${icon('external')}</span>
  </a>`;

function buildMapView(root) {
  root.innerHTML = `
    ${masthead('Mapa', trip.titulo)}
    <div class="filters rise" style="--i:1" role="group" aria-label="Filtrar lugares">
      ${KINDS.map(([id, label, glyph]) => `
        <button type="button" data-filter="${id}" aria-pressed="${id === map.filter}">${icon(glyph)}<span>${label}</span></button>`).join('')}
    </div>
    <p class="notice" id="map-notice" role="status" hidden>${icon('wifi')}<span>Sin conexión: el mapa no carga, pero la lista sí funciona.</span></p>
    <div id="map" class="map" role="region" aria-label="Mapa de lugares"></div>
    <ul class="places" id="places"></ul>`;
}

function mapNotice() {
  const notice = $('#map-notice');
  if (notice) notice.hidden = navigator.onLine && !map.tilesFailed;
}

function createMap() {
  const L = window.L;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.leaflet = L.map('map', {
    zoomControl: false, zoomAnimation: !still, fadeAnimation: !still, markerZoomAnimation: !still,
    inertia: !still, scrollWheelZoom: false,
  });
  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map.leaflet);
  map.leaflet.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  })
    .on('tileerror', () => { map.tilesFailed = true; mapNotice(); })
    .on('tileload', () => { map.tilesFailed = false; mapNotice(); })
    .addTo(map.leaflet);
  map.leaflet.on('popupopen', (event) => {
    event.popup.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Cerrar ficha');
  });
  map.layer = L.layerGroup().addTo(map.leaflet);
}

function fitMap() {
  const list = visiblePoints();
  if (!list.length) return;
  const bounds = window.L.latLngBounds(nearby(list).map((p) => [p.lat, p.lng]));
  map.leaflet.fitBounds(bounds, { paddingTopLeft: [32, 60], paddingBottomRight: [32, 28], maxZoom: 14, animate: false });
}

function drawMap() {
  const list = visiblePoints();
  $('#places').innerHTML = list.length ? list.map((p, i) => `
    <li>
      <button type="button" class="place" data-place="${i}">
        <span class="pin-mini kind-${p.kind}">${icon(glyphOf(p.kind))}</span>
        <span><strong>${esc(p.nombre)}</strong>${p.nota ? `<span>${esc(p.nota)}</span>` : ''}</span>
      </button>
      <a class="place-go" href="${esc(directions(p))}" target="_blank" rel="noopener noreferrer"
        aria-label="Cómo llegar: ${esc(p.nombre)}">${icon('route')}</a>
    </li>`).join('') : `<li class="places-empty">${emptyDay()}</li>`;

  if (!map.leaflet) return;
  map.leaflet.closePopup();
  map.layer.clearLayers();
  map.markers = list.map((p) => window.L.marker([p.lat, p.lng], {
    title: p.nombre,
    zIndexOffset: p.kind === 'concierto' ? 500 : 0,
    icon: window.L.divIcon({
      className: `pin kind-${p.kind}`,
      html: `<span>${icon(glyphOf(p.kind))}</span>`,
      iconSize: [44, 48], iconAnchor: [22, 48], popupAnchor: [0, -46],
    }),
  }).bindPopup(popup(p), { maxWidth: 260, minWidth: 220, autoPanPadding: [16, 16] }).addTo(map.layer));
}

function showMap() {
  const root = $('#view-mapa');
  if (!root.firstElementChild) buildMapView(root);
  if (!map.leaflet && window.L) {
    createMap();
    drawMap();
    fitMap();
  } else if (map.leaflet) {
    map.leaflet.invalidateSize();
  } else {
    drawMap(); // Leaflet unavailable: the list still works
  }
  mapNotice();
}

function focusPlace(index) {
  const p = visiblePoints()[index];
  const marker = map.markers[index];
  if (!p || !marker) return;
  $('#map').scrollIntoView({ block: 'center' });
  map.leaflet.setView([p.lat, p.lng], 14, { animate: false });
  marker.openPopup();
}

/* ---------- Info ---------- */

const airportCode = (text) => text.match(/\(([A-Z]{3})\)/)?.[1] ?? text.match(/\b[A-Z]{3}\b/)?.[0] ?? text;

function flightCard(v) {
  const link = safeUrl(trip.vuelosCosto.link);
  const end = (label, name, time, side) => `
    <div class="pass-end ${side}">
      <span class="pass-label">${label}</span>
      <strong class="pass-code">${esc(airportCode(name))}</strong>
      <span class="pass-airport">${name === airportCode(name) ? '' : esc(name)}</span>
      <time>${esc(time)}</time>
    </div>`;
  return `
    <article class="pass">
      <div class="pass-head">
        <h3>${v.id === 'ida' ? 'Ida' : v.id === 'regreso' ? 'Regreso' : esc(v.id)} · ${esc(v.aerolinea)}</h3>
        <span>${esc(longDate(v.fecha))}</span>
      </div>
      <div class="pass-route">
        ${end('Sale', v.desde, v.sale, 'from')}
        <div class="pass-mid">${icon('plane')}<span>${esc(v.duracion)}</span></div>
        ${end('Llega', v.hacia, v.llega, 'to')}
      </div>
      <div class="tear" aria-hidden="true"></div>
      <div class="pass-stub">
        <div>${tag(v.estado, v.estado === 'comprado' ? '' : 'tag-accent')}<p>Tarifa base <strong>${money(v.precio)}</strong><small>sin TUA ni maleta</small></p></div>
        ${link && v.estado !== 'comprado' ? button(link, 'Comprar', { kind: 'accent', glyph: 'external' }) : ''}
      </div>
    </article>`;
}

function priceBlock(today) {
  const c = trip.vuelosCosto;
  const marks = [
    ['goal', 'Meta', c.metaPorPersona],
    ['buy', 'Comprar si baja a', c.comprarSiBajaA],
    ['current', 'Precio actual', chosenBag().porPersona],
  ];
  const values = marks.map((m) => m[2]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const at = (value) => (high === low ? 50 : ((value - low) / (high - low)) * 100);
  const left = daysBetween(today, c.fechaLimite);
  const pending = trip.vuelos.some((v) => v.estado !== 'comprado');
  const state = !pending ? '' : left < 0 ? 'ya venció, revisen el precio' : left === 0 ? 'hoy es el último día' : daysLeft(left);
  return `
    <div class="price">
      <p class="price-label">Precio actual por persona, con ${esc(chosenBag().nombre.toLowerCase())}</p>
      <p class="price-now">${money(chosenBag().porPersona)}</p>
      <div class="track" aria-hidden="true">
        ${marks.map(([id, , value]) => `<span class="mark mark-${id}" style="left:${at(value).toFixed(1)}%"></span>`).join('')}
      </div>
      <dl class="rows">
        <div><dt><i class="key key-buy"></i>Comprar si baja a</dt><dd>${money(c.comprarSiBajaA)}</dd></div>
        <div><dt><i class="key key-goal"></i>Meta</dt><dd>${money(c.metaPorPersona)}</dd></div>
        <div><dt>Fecha límite</dt><dd>${esc(dateText(c.fechaLimite, { day: 'numeric', month: 'long', year: 'numeric' }))}${state ? `<small>${state}</small>` : ''}</dd></div>
        <div><dt>TUA incluida en el precio</dt><dd>${money(c.tua)}</dd></div>
      </dl>
      <h3 class="bags-title">Según el equipaje</h3>
      <ul class="bags">
        ${c.equipaje.map((o) => `
          <li${o.elegida ? ' class="bag-on"' : ''}>
            <div><strong>${esc(o.nombre)}</strong><small>${esc(o.detalle)} · ${esc(o.tarifa)}</small></div>
            <p>${money(o.porPersona)}<small>Los ${esc(trip.viajerosVuelo ?? trip.viajeros)}: ${money(o.grupo)}</small></p>
          </li>`).join('')}
      </ul>
      <p class="fine">Por persona, ida y vuelta, con TUA. Precio revisado el ${esc(dayMonth(c.revisado))}.</p>
    </div>`;
}

function lodgingCard() {
  const h = trip.hospedaje;
  if (!h) return '';
  const link = safeUrl(h.link);
  const booked = h.estado === 'reservado';
  return `
    <article class="stay">
      <div class="stay-head">${tag(h.estado, booked ? '' : 'tag-accent')}<h3>${esc(h.nombre)}</h3></div>
      <p class="stay-price">${range(h.totalVisto, h.totalVistoSinSesion)}</p>
      <p class="fine">${booked ? '' : 'Precio sin confirmar. '}${esc(h.noches)} noches. Con sesión iniciada: ${money(h.totalVisto)}. Sin sesión: ${money(h.totalVistoSinSesion)}.</p>
      <dl class="rows">
        <div><dt>Llegada</dt><dd>${esc(longDate(h.llegada))}</dd></div>
        <div><dt>Salida</dt><dd>${esc(longDate(h.salida))}</dd></div>
        <div><dt>Anfitrión</dt><dd>${esc(h.anfitrion)}</dd></div>
        <div><dt>Calificación</dt><dd>${esc(h.calificacion)}</dd></div>
        <div><dt>Capacidad</dt><dd>${esc(h.capacidad)}</dd></div>
      </dl>
      ${h.nota ? `<p class="callout">${esc(h.nota)}</p>` : ''}
      ${link ? button(link, 'Ver anuncio', { glyph: 'external', block: true }) : ''}
    </article>`;
}

function budgetBlock() {
  const c = trip.vuelosCosto;
  const h = trip.hospedaje;
  const people = trip.viajeros;
  const bag = chosenBag();
  const flight = bag.porPersona;
  const sheet = (title, total, flights) => `
    <div class="sheet">
      <h3>${title}</h3>
      <dl class="rows">
        <div><dt>Vuelos con ${esc(bag.nombre.toLowerCase())}</dt><dd>${money(flights)}</dd></div>
        <div><dt>Hospedaje</dt><dd>${range(total(h.totalVisto), total(h.totalVistoSinSesion))}</dd></div>
      </dl>
      <p class="sheet-total"><span>Total</span><strong>${range(flights + total(h.totalVisto), flights + total(h.totalVistoSinSesion))}</strong></p>
    </div>`;
  return `
    <div class="budget">
      ${sheet('Por persona', (v) => v / people, flight)}
      ${sheet('Total del grupo', (v) => v, bag.grupo)}
      <p class="callout"><strong>Todavía no incluye los boletos.</strong> ${esc(trip.concierto?.boletos)}</p>
      <p class="fine">Solo suma vuelos y hospedaje. Los vuelos son para ${esc(trip.viajerosVuelo ?? people)}; el hospedaje se divide entre ${esc(people)}.</p>
    </div>`;
}

const checks = () => {
  try {
    return JSON.parse(localStorage.getItem(CHECK_KEY)) ?? {};
  } catch {
    return {};
  }
};

function checklistCount() {
  const saved = checks();
  const keys = trip.checklist.flatMap((g) => g.items.map((item) => `${g.grupo}|${item}`));
  return `${keys.filter((k) => saved[k]).length} de ${keys.length}`;
}

function checklist() {
  const saved = checks();
  return `
    ${trip.checklist.map((g) => `
      <fieldset class="checks">
        <legend>${esc(g.grupo)}</legend>
        ${g.items.map((item) => {
    const key = `${g.grupo}|${item}`;
    return `<label><input type="checkbox" data-check="${esc(key)}"${saved[key] ? ' checked' : ''}>
            <span class="box" aria-hidden="true">${icon('check')}</span><span class="check-text">${esc(item)}</span></label>`;
  }).join('')}
      </fieldset>`).join('')}
    <p class="fine">Las marcas se guardan solo en este teléfono.</p>`;
}

function useful() {
  return `<ul class="useful">${trip.utiles.map((u) => {
    const numbers = u.texto.split(/\s+o\s+/).filter((part) => /^\*?\d[\d ]{2,}$/.test(part.trim()));
    return `
      <li>
        <h3>${esc(u.titulo)}</h3>
        ${numbers.length
    ? `<div class="actions">${numbers.map((n) => `
            <a class="btn btn-quiet" href="tel:${esc(n.replace(/\s/g, ''))}"><span>${esc(n.trim())}</span><span class="btn-dot" aria-hidden="true">${icon('phone')}</span></a>`).join('')}</div>`
    : `<p>${esc(u.texto)}</p>`}
      </li>`;
  }).join('')}</ul>`;
}

function renderInfo() {
  const today = now().date;
  const block = (id, title, body, i, aside) => `
    <section class="block rise" id="${id}" style="--i:${i}">
      ${sectionTitle(title, aside)}
      ${body}
    </section>`;
  return `
    ${masthead('Info', trip.titulo)}
    ${block('vuelos', 'Vuelos', `
      ${trip.vuelos.map(flightCard).join('')}
      <p class="fine">${esc(trip.vuelosCosto.nota)}</p>
      ${priceBlock(today)}`, 1)}
    ${block('hospedaje', lodgingLabel(), lodgingCard(), 2)}
    ${block('presupuesto', 'Presupuesto', budgetBlock(), 3)}
    ${block('lista', 'Lista', checklist(), 4, checklistCount())}
    ${block('utiles', 'Útiles', useful(), 5)}
    <footer class="foot">
      <p>Datos actualizados el ${esc(dayMonth(trip.actualizado))}.</p>
    </footer>`;
}

/* ---------- routing ---------- */

const route = () => {
  const [, view, arg] = location.hash.split('/');
  return { view: TABS.some((t) => t[0] === view) ? view : 'hoy', arg };
};

let shownView = null;
const painted = {};

// Only touches the DOM when the markup changes, so clock ticks do not replay or reset anything.
function paint(view, html) {
  const root = $(`#view-${view}`);
  if (painted[view] === html) return;
  painted[view] = html;
  root.innerHTML = html;
}

function render() {
  if (!trip) return;
  const { view, arg } = route();
  const entering = view !== shownView;
  for (const [id] of TABS) {
    const section = $(`#view-${id}`);
    section.hidden = id !== view;
    section.classList.toggle('enter', id === view && entering);
  }
  $$('#tabs a').forEach((a) => {
    if (a.dataset.tab === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (view === 'hoy') paint(view, renderHoy());
  if (view === 'plan') {
    paint(view, renderPlan(arg));
    if (!entering) $('#view-plan .daystrip button[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  if (view === 'mapa') showMap();
  if (view === 'info') paint(view, renderInfo());
  if (view === 'eventos') paint(view, renderEventos());

  const target = view === 'info' && arg ? document.getElementById(arg) : null;
  if (target) target.scrollIntoView({ block: 'start' });
  else if (entering) window.scrollTo(0, 0);
  shownView = view;
}

// Refresh time-dependent screens without moving the reader.
function tick() {
  if (!trip || document.hidden) return;
  const { view, arg } = route();
  $(`#view-${view}`).classList.remove('enter'); // a refresh must not replay the entrance
  if (view === 'hoy') paint(view, renderHoy());
  if (view === 'plan') paint(view, renderPlan(arg));
}

function start() {
  $('#tabs').innerHTML = TABS.map(([id, label, glyph]) => `
    <a href="#/${id}" data-tab="${id}"><span class="tab-icon">${icon(glyph)}</span><span>${label}</span></a>`).join('');

  $('#app').addEventListener('click', (event) => {
    const day = event.target.closest('[data-day]');
    if (day) location.replace(`#/plan/${day.dataset.day}`);

    const filter = event.target.closest('[data-filter]');
    if (filter) {
      map.filter = filter.dataset.filter;
      $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === filter)));
      drawMap();
      if (map.leaflet) fitMap();
    }

    const place = event.target.closest('[data-place]');
    if (place) focusPlace(Number(place.dataset.place));

    const pick = event.target.closest('[data-pick]');
    if (pick) {
      const { pick: group, value } = pick.dataset;
      picker[group] = value;
      paint('eventos', renderEventos());
      $(`#view-eventos [data-pick="${group}"][data-value="${value}"]`)?.focus({ preventScroll: true });
      $('#view-eventos').classList.remove('enter');
    }

    const add = event.target.closest('[data-add]');
    if (add) {
      const card = add.closest('[data-event]');
      const saved = stored(ADDED_KEY);
      saved[add.dataset.add] = { fecha: $('[data-field="fecha"]', card).value, hora: $('[data-field="hora"]', card).value };
      localStorage.setItem(ADDED_KEY, JSON.stringify(saved));
      $('#view-eventos').classList.remove('enter');
      changed(add.dataset.add);
    }

    const remove = event.target.closest('[data-remove]');
    if (remove) {
      const saved = stored(ADDED_KEY);
      delete saved[remove.dataset.remove];
      localStorage.setItem(ADDED_KEY, JSON.stringify(saved));
      $(`#view-${route().view}`).classList.remove('enter');
      changed(remove.dataset.remove);
    }
  });

  $('#app').addEventListener('change', (event) => {
    // The clash warning follows the day and time being chosen.
    const field = event.target.closest('[data-field]');
    if (field) {
      const card = field.closest('[data-event]');
      const text = clash($('[data-field="fecha"]', card).value, $('[data-field="hora"]', card).value);
      let note = $('.callout', card);
      if (!note) {
        note = document.createElement('p');
        note.className = 'callout';
        $('.when', card).after(note);
      }
      note.textContent = text;
      note.hidden = !text;
      painted.eventos = null;
      return;
    }
    const box = event.target.closest('[data-check]');
    if (!box) return;
    const saved = checks();
    if (box.checked) saved[box.dataset.check] = true;
    else delete saved[box.dataset.check];
    localStorage.setItem(CHECK_KEY, JSON.stringify(saved));
    $('#lista .section-head span').textContent = checklistCount();
    painted.info = null;
  });

  window.addEventListener('hashchange', render);
  window.addEventListener('online', () => { map.tilesFailed = false; mapNotice(); });
  window.addEventListener('offline', mapNotice);
  document.addEventListener('visibilitychange', tick);
  setInterval(tick, 30000);
}

/* ---------- load ---------- */

async function load() {
  try {
    const response = await fetch('viaje.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    trip = await response.json();
  } catch {
    $('#boot').textContent = 'No se pudo cargar el viaje. Conéctate a internet y vuelve a intentar.';
    return;
  }
  $('#boot').hidden = true;
  $('#app').hidden = false;
  start();
  render();
}

localStorage.removeItem('viaje.codigo'); // left over from when the app asked for a code
load();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the app still works online */ });
}
