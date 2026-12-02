// ---------------------------------------------------------------
// Datos del local: cambia aquí horarios, mesas y enlace de Maps.
// ---------------------------------------------------------------
const LOCAL = {
    mapsUrl: '', // Pega aquí el enlace de Google Maps y aparecerá el botón.
    // Horario por día de la semana: 0 = domingo ... 6 = sábado. null = cerrado.
    hours: {
        0: null,
        1: ['08:00', '20:00'],
        2: ['08:00', '20:00'],
        3: ['08:00', '20:00'],
        4: ['08:00', '20:00'],
        5: ['08:00', '20:00'],
        6: ['09:00', '18:00'],
    },
    slotMinutes: 30,
    durations: [60, 120, 180, 240],
    daysAhead: 14,
};

// min/max: cuántas personas pueden reservar la mesa.
// La posición de cada mesa en el plano está en styles.css (.plan).
const TABLES = [
    { id: 'v1', zone: 'Junto al ventanal', min: 1, max: 1, has: ['enchufe'] },
    { id: 'v2', zone: 'Junto al ventanal', min: 1, max: 1, has: ['enchufe'] },
    { id: 'v3', zone: 'Junto al ventanal', min: 1, max: 1, has: ['enchufe'] },
    { id: 'v4', zone: 'Junto al ventanal', min: 1, max: 1, has: [] },
    { id: 'd1', zone: 'Sala', min: 1, max: 2, has: ['enchufe'] },
    { id: 'd2', zone: 'Sala', min: 1, max: 2, has: ['enchufe'] },
    { id: 'd3', zone: 'Sala', min: 1, max: 2, has: [] },
    { id: 'g1', zone: 'Sala', min: 2, max: 4, has: ['enchufe'] },
    { id: 's1', zone: 'Zona de silencio', min: 1, max: 1, has: ['enchufe', 'silencio'] },
    { id: 's2', zone: 'Zona de silencio', min: 1, max: 1, has: ['enchufe', 'silencio'] },
    { id: 's3', zone: 'Zona de silencio', min: 1, max: 1, has: ['enchufe', 'silencio'] },
    { id: 'g2', zone: 'Mesa de equipo', min: 3, max: 6, has: ['enchufe', 'pantalla'] },
];

// ---------------------------------------------------------------
// Almacén. Ahora guarda solo en este navegador; para compartir las
// reservas entre clientes hay que conectar aquí un servidor.
// ---------------------------------------------------------------
const STORE_KEY = 'coffe-break:reservas';

function loadBookings() {
    try {
        const data = JSON.parse(localStorage.getItem(STORE_KEY));
        return Array.isArray(data) ? data : [];
    } catch {
        return [];
    }
}

function saveBookings(bookings) {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(bookings));
        return true;
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------
// Fechas, horas y disponibilidad
// ---------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const toTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const longDay = (key) => fromKey(key).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const peopleText = (n) => plural(n, 'persona', 'personas');
const tableName = (id) => `Mesa ${id.toUpperCase()}`;
const whenText = (b) => `${longDay(b.day)}, de ${toTime(b.start)} a ${toTime(b.end)}`;

function nowParts() {
    const now = new Date();
    return { day: toKey(now), minutes: now.getHours() * 60 + now.getMinutes() };
}

// Horas de llegada posibles: dentro del horario y que no hayan pasado.
function slotsFor(day, duration) {
    const hours = LOCAL.hours[fromKey(day).getDay()];
    if (!hours) return [];
    const now = nowParts();
    const slots = [];
    for (let t = toMinutes(hours[0]); t + duration <= toMinutes(hours[1]); t += LOCAL.slotMinutes) {
        if (day > now.day || (day === now.day && t > now.minutes)) slots.push(t);
    }
    return slots;
}

// Dos reservas chocan si son de la misma mesa y sus horarios se pisan.
function findClash(bookings, tableId, { day, start, end }) {
    return bookings.find((b) => b.table === tableId && b.day === day && b.start < end && b.end > start);
}

function fits(table, { people, needs }) {
    return people >= table.min && people <= table.max && needs.every((n) => table.has.includes(n));
}

// ---------------------------------------------------------------
// Interfaz
// ---------------------------------------------------------------
let selected = null;
let pendingCancel = null;

function currentSearch() {
    const start = $('start').value === '' ? null : Number($('start').value);
    return {
        day: document.querySelector('input[name="day"]:checked')?.value,
        start,
        end: start === null ? null : start + Number($('duration').value),
        people: Number($('people').value),
        needs: [...document.querySelectorAll('input[name="need"]:checked')].map((i) => i.value),
    };
}

const shortMonth = (date) => date.toLocaleDateString('es-ES', { month: 'short' });
const shortWeekday = (date) => date.toLocaleDateString('es-ES', { weekday: 'short' });

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function buildDays() {
    const today = new Date();
    let checked = false;
    for (let i = 0; i < LOCAL.daysAhead; i++) {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
        const key = toKey(date);
        const open = slotsFor(key, Math.min(...LOCAL.durations)).length > 0;

        const label = el('label', 'day');
        const input = el('input');
        input.type = 'radio';
        input.name = 'day';
        input.value = key;
        input.disabled = !open;
        input.setAttribute('aria-label', longDay(key) + (open ? '' : ', cerrado'));
        if (open && !checked) {
            input.checked = true;
            checked = true;
        }

        const text = el('span');
        text.append(i === 0 ? 'Hoy' : shortWeekday(date), el('b', '', date.getDate()), open ? shortMonth(date) : 'Cerrado');
        label.append(input, text);
        $('days').append(label);
    }
}

function buildSelects() {
    LOCAL.durations.forEach((d) => $('duration').add(new Option(plural(d / 60, 'hora', 'horas'), d)));
    $('duration').value = LOCAL.durations[1] ?? LOCAL.durations[0];
    const biggest = Math.max(...TABLES.map((t) => t.max));
    for (let n = 1; n <= biggest; n++) $('people').add(new Option(peopleText(n), n));
}

function buildPlan() {
    TABLES.forEach((table) => {
        const button = el('button', 'table', table.id.toUpperCase());
        button.type = 'button';
        button.dataset.id = table.id;
        button.style.gridArea = table.id;
        const seats = el('span', 'seats');
        for (let i = 0; i < table.max; i++) seats.append(el('i'));
        button.append(seats);
        button.addEventListener('click', () => selectTable(table.id));
        $('plan').append(button);
    });
}

function buildHours() {
    const { day, minutes } = nowParts();
    const today = fromKey(day).getDay();
    [1, 2, 3, 4, 5, 6, 0].forEach((weekday) => {
        const hours = LOCAL.hours[weekday];
        // El 4 de enero de 2026 fue domingo.
        const name = new Date(2026, 0, 4 + weekday).toLocaleDateString('es-ES', { weekday: 'long' });
        const row = el('div', weekday === today ? 'is-today' : '');
        row.append(el('dt', '', name), el('dd', '', hours ? `${hours[0]} a ${hours[1]}` : 'Cerrado'));
        $('hours').append(row);
    });

    const hours = LOCAL.hours[today];
    if (!hours) $('open-now').textContent = 'Hoy está cerrado.';
    else if (minutes < toMinutes(hours[0])) $('open-now').textContent = `Hoy abre a las ${hours[0]}.`;
    else if (minutes < toMinutes(hours[1])) $('open-now').textContent = `Abierto ahora, hasta las ${hours[1]}.`;
    else $('open-now').textContent = 'Ya ha cerrado por hoy.';
}

function updateStartOptions() {
    const { day, start: previous } = currentSearch();
    const slots = day ? slotsFor(day, Number($('duration').value)) : [];
    $('start').replaceChildren(...slots.map((t) => new Option(toTime(t), t)));
    if (slots.includes(previous)) $('start').value = previous;
    if (!slots.length) $('start').add(new Option('Sin horas', ''));
    $('start').disabled = !slots.length;
}

function renderPlan() {
    const search = currentSearch();
    const bookings = loadBookings();
    let free = 0;

    TABLES.forEach((table) => {
        const button = document.querySelector(`.table[data-id="${table.id}"]`);
        const mine = search.start !== null && Boolean(findClash(bookings, table.id, search));
        const unfit = search.start === null || !fits(table, search);
        const available = !mine && !unfit;
        if (available) free++;

        button.disabled = !available;
        button.classList.toggle('is-mine', mine);
        button.classList.toggle('is-unfit', !mine && unfit);
        button.classList.toggle('is-selected', available && selected === table.id);
        const state = mine ? 'tu reserva' : unfit ? 'no encaja con lo que buscas' : 'libre';
        button.setAttribute('aria-label',
            `${tableName(table.id)}, ${table.zone}, ${plural(table.max, 'plaza', 'plazas')}, ${state}`);
    });

    if (search.start === null) {
        $('availability').textContent = 'No quedan horas para esa duración. Prueba con menos tiempo u otro día.';
    } else if (!free) {
        $('availability').textContent = 'Ninguna mesa libre encaja. Prueba otra hora o quita algún requisito.';
    } else {
        $('availability').textContent =
            `${plural(free, 'mesa libre', 'mesas libres')} de ${toTime(search.start)} a ${toTime(search.end)}. Toca una para reservar.`;
    }
}

function renderMine() {
    const now = nowParts();
    const upcoming = loadBookings()
        .filter((b) => b.day > now.day || (b.day === now.day && b.end > now.minutes))
        .sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);

    $('mine-empty').hidden = upcoming.length > 0;
    $('mine-count').hidden = upcoming.length === 0;
    $('mine-count').textContent = upcoming.length;
    $('mine-list').replaceChildren(...upcoming.map((b) => {
        const date = fromKey(b.day);
        const ticket = el('li', 'ticket');
        const day = el('div', 'ticket-day');
        day.append(shortWeekday(date), el('b', '', date.getDate()), shortMonth(date));
        const body = el('div', 'ticket-body');
        const cancel = el('button', 'link', 'Cancelar');
        cancel.type = 'button';
        cancel.setAttribute('aria-label', `Cancelar ${tableName(b.table)}, ${whenText(b)}`);
        cancel.addEventListener('click', () => askCancel(b));
        body.append(
            el('strong', '', `${toTime(b.start)} a ${toTime(b.end)}`),
            el('p', '', `${tableName(b.table)}, ${peopleText(b.people)}`),
            el('p', '', `A nombre de ${b.name}`),
            cancel,
        );
        ticket.append(day, body);
        return ticket;
    }));
}

function refresh() {
    updateStartOptions();
    renderPlan();
}

function selectTable(id) {
    selected = id;
    renderPlan();
    const table = TABLES.find((t) => t.id === id);
    const search = currentSearch();
    $('table-name').textContent = tableName(id);
    $('table-info').textContent = `${table.zone}, ${plural(table.max, 'plaza', 'plazas')}. `
        + (table.has.length ? `Con ${table.has.join(' y ')}.` : 'Sin enchufe.');
    $('sum-day').textContent = longDay(search.day);
    $('sum-time').textContent = `${toTime(search.start)} a ${toTime(search.end)}`;
    $('sum-people').textContent = search.people;
    $('form-error').textContent = '';
    $('sheet-form').hidden = false;
    $('sheet-done').hidden = true;
    $('sheet').setAttribute('aria-labelledby', 'table-name');
    $('sheet').showModal();
}

function closeSheet() {
    selected = null;
    if ($('sheet').open) $('sheet').close();
    renderPlan();
}

function submitBooking(event) {
    event.preventDefault();
    const name = $('name').value.trim();
    if (!name) {
        $('form-error').textContent = 'Escribe un nombre para la reserva.';
        $('name').focus();
        return;
    }

    // Se vuelve a comprobar todo: la página puede llevar un rato abierta.
    const search = currentSearch();
    const bookings = loadBookings();
    if (!slotsFor(search.day, search.end - search.start).includes(search.start)) {
        $('form-error').textContent = 'Esa hora ya ha pasado. Elige otra.';
        return;
    }
    if (findClash(bookings, selected, search)) {
        $('form-error').textContent = 'Esa mesa se acaba de ocupar. Elige otra.';
        return;
    }

    const { day, start, end, people } = search;
    const booking = { id: `${Date.now()}-${selected}`, table: selected, day, start, end, people, name };
    if (!saveBookings([...bookings, booking])) {
        $('form-error').textContent = 'No se ha podido guardar. Revisa que el navegador permita guardar datos.';
        return;
    }

    selected = null;
    renderPlan();
    renderMine();
    $('done-text').textContent = `${tableName(booking.table)}, ${whenText(booking)}. A nombre de ${name}.`;
    $('sheet-form').hidden = true;
    $('sheet-done').hidden = false;
    $('sheet').setAttribute('aria-labelledby', 'done-title');
    $('done-title').focus();
}

function askCancel(booking) {
    pendingCancel = booking.id;
    $('cancel-text').textContent = `${tableName(booking.table)}, ${whenText(booking)}.`;
    $('cancel-dialog').showModal();
}

function finishCancel(event) {
    event.preventDefault();
    $('cancel-dialog').close();
    if (event.submitter?.value !== 'cancel') return;

    if (!saveBookings(loadBookings().filter((b) => b.id !== pendingCancel))) return;
    refresh();
    renderMine();
    document.querySelector('#view-mis-reservas h1').focus();
}

// ---------------------------------------------------------------
// Navegación entre pantallas (#inicio, #reservar, #mis-reservas)
// ---------------------------------------------------------------
const VIEWS = { inicio: 'Coffe Break', reservar: 'Reserva tu mesa', 'mis-reservas': 'Mis reservas' };
let homeScroll = 0;
let currentView = null;

function showView() {
    const asked = location.hash.slice(1);
    const next = Object.hasOwn(VIEWS, asked) ? asked : 'inicio';
    if (next === currentView) return;

    closeSheet();
    if ($('cancel-dialog').open) $('cancel-dialog').close();
    const firstLoad = currentView === null;
    currentView = next;
    Object.keys(VIEWS).forEach((v) => { $(`view-${v}`).hidden = v !== next; });
    document.querySelectorAll('.tabbar a').forEach((a) => {
        if (a.hash === `#${next}`) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
    document.title = next === 'inicio' ? VIEWS.inicio : `${VIEWS[next]} · Coffe Break`;

    // Inicio recuerda por dónde ibas; las demás pantallas empiezan arriba.
    if (!firstLoad) {
        window.scrollTo(0, next === 'inicio' ? homeScroll : 0);
        document.querySelector(`#view-${next} h1`).focus({ preventScroll: true });
    }
}

function leaveHome() {
    if (currentView === 'inicio') homeScroll = window.scrollY;
}

function startFromMode(button) {
    $('people').value = button.dataset.people;
    document.querySelectorAll('input[name="need"]').forEach((i) => { i.checked = i.value === button.dataset.needs; });
    refresh();
    leaveHome();
    location.hash = 'reservar';
}

if (LOCAL.mapsUrl) {
    $('maps-link').href = LOCAL.mapsUrl;
    $('maps-link').hidden = false;
}

buildDays();
buildSelects();
buildPlan();
buildHours();
refresh();
renderMine();
showView();

$('filters').addEventListener('change', refresh);
$('filters').addEventListener('submit', (e) => e.preventDefault());
$('sheet-form').addEventListener('submit', submitBooking);
$('sheet-close').addEventListener('click', closeSheet);
$('sheet').addEventListener('close', () => { if (!$('sheet').open) closeSheet(); });
$('sheet').addEventListener('click', (e) => {
    const top = $('sheet').getBoundingClientRect().top;
    if (e.target === $('sheet') && e.clientY > 0 && e.clientY < top) closeSheet();
});
$('cancel-dialog').addEventListener('submit', finishCancel);
document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => startFromMode(b)));
document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', leaveHome));
window.addEventListener('hashchange', showView);
window.addEventListener('storage', () => { refresh(); renderMine(); });

// La bolsa 3D se carga aparte: si falla, la app funciona igual.
import('./intro.js')
    .then((intro) => intro.start($('intro'), $('intro-stage'), $('intro-canvas')))
    .catch((error) => {
        console.warn('Portada sin 3D:', error);
        $('intro').classList.add('is-static', 'no-3d');
    });
