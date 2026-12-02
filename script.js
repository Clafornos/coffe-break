import { connect, online, fetchBusy, createBooking, cancelBooking, myBookings, BookingError } from './api.js';

// ---------------------------------------------------------------
// Datos del local: cambia aquí horarios y enlace de Maps.
// Las mesas y el horario del servidor están en supabase/schema.sql.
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

function fits(table, { people, needs }) {
    return people >= table.min && people <= table.max && needs.every((n) => table.has.includes(n));
}

const pisa = (a, b) => a.start < b.end && a.end > b.start;

// ---------------------------------------------------------------
// Interfaz
// ---------------------------------------------------------------
let selected = null;
let pendingCancel = null;

// Ocupación del día que se está mirando. Se pide al servidor y se guarda aquí.
let busy = [];
let busyDay = null;
let busyRequest = 0;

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

// Pide la ocupación del día y vuelve a pintar el plano.
async function refreshBusy(force = false) {
    const day = currentSearch().day;
    if (!day) return renderPlan();
    if (!force && day === busyDay) return renderPlan();

    const request = ++busyRequest;
    busy = [];
    busyDay = null;
    renderPlan();
    try {
        const list = await fetchBusy(day);
        if (request !== busyRequest) return; // ya se ha cambiado de día
        busy = list;
        busyDay = day;
    } catch (error) {
        console.warn('No se han podido cargar las mesas:', error);
        $('availability').textContent = 'No podemos cargar las mesas ahora. Revisa tu conexión e inténtalo de nuevo.';
        return;
    }
    renderPlan();
}

function renderPlan() {
    const search = currentSearch();
    const loaded = search.day && busyDay === search.day;
    const mine = loaded && search.start !== null ? myBookings().filter((b) => b.day === search.day) : [];
    let free = 0;

    TABLES.forEach((table) => {
        const button = document.querySelector(`.table[data-id="${table.id}"]`);
        const isMine = search.start !== null && mine.some((b) => b.table === table.id && pisa(b, search));
        const isBusy = !isMine && search.start !== null && busy.some((b) => b.table === table.id && pisa(b, search));
        const unfit = search.start === null || !fits(table, search);
        const available = loaded && !isMine && !isBusy && !unfit;
        if (available) free++;
        if (!available && selected === table.id) selected = null;

        button.disabled = !available;
        button.classList.toggle('is-mine', isMine);
        button.classList.toggle('is-busy', isBusy);
        button.classList.toggle('is-unfit', !isMine && !isBusy && unfit);
        button.classList.toggle('is-selected', available && selected === table.id);
        const state = isMine ? 'tu reserva' : isBusy ? 'ocupada' : unfit ? 'no encaja con lo que buscas' : 'libre';
        button.setAttribute('aria-label',
            `${tableName(table.id)}, ${table.zone}, ${plural(table.max, 'plaza', 'plazas')}, ${state}`);
    });

    if (!loaded) {
        $('availability').textContent = 'Cargando mesas…';
    } else if (search.start === null) {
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
    const upcoming = myBookings()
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
    return refreshBusy();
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

async function submitBooking(event) {
    event.preventDefault();
    if (!selected) return; // sin mesa elegida no hay nada que reservar
    const name = $('name').value.trim();
    if (!name) {
        $('form-error').textContent = 'Escribe un nombre para la reserva.';
        $('name').focus();
        return;
    }

    // Se vuelve a comprobar en el servidor: la página puede llevar un rato abierta.
    const search = currentSearch();
    if (!slotsFor(search.day, search.end - search.start).includes(search.start)) {
        $('form-error').textContent = 'Esa hora ya ha pasado. Elige otra.';
        return;
    }

    const button = $('sheet-form').querySelector('button[type="submit"]');
    button.disabled = true;
    $('form-error').textContent = '';
    try {
        const { day, start, end, people, needs } = search;
        const saved = await createBooking({ table: selected, day, start, end, people, name, needs });
        selected = null;
        $('done-text').textContent = `${tableName(saved.table)}, ${whenText(saved)}. A nombre de ${name}.`;
        $('sheet-form').hidden = true;
        $('sheet-done').hidden = false;
        $('sheet').setAttribute('aria-labelledby', 'done-title');
        $('done-title').focus();
        renderMine();
        await refreshBusy(true);
    } catch (error) {
        $('form-error').textContent = error instanceof BookingError
            ? error.message
            : 'No se ha podido guardar. Revisa tu conexión e inténtalo de nuevo.';
        if (error instanceof BookingError && error.code === 'mesa_ocupada') await refreshBusy(true);
    } finally {
        button.disabled = false;
    }
}

function askCancel(booking) {
    pendingCancel = booking;
    $('cancel-text').textContent = `${tableName(booking.table)}, ${whenText(booking)}.`;
    $('cancel-dialog').showModal();
}

async function finishCancel(event) {
    event.preventDefault();
    $('cancel-dialog').close();
    if (event.submitter?.value !== 'cancel' || !pendingCancel) return;

    try {
        await cancelBooking(pendingCancel);
    } catch (error) {
        console.warn('No se ha podido cancelar:', error);
        alert('No se ha podido cancelar la reserva. Revisa tu conexión e inténtalo de nuevo.');
        return;
    } finally {
        pendingCancel = null;
    }
    renderMine();
    await refreshBusy(true);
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

// ---------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------
async function init() {
    await connect();
    document.body.dataset.reservas = online ? 'servidor' : 'demo';

    if (LOCAL.mapsUrl) {
        $('maps-link').href = LOCAL.mapsUrl;
        $('maps-link').hidden = false;
    }

    buildDays();
    buildSelects();
    buildPlan();
    buildHours();
    renderMine();
    showView();
    refresh();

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
    window.addEventListener('storage', () => { renderMine(); refreshBusy(true); });

    // La bolsa 3D se carga aparte: si falla, la app funciona igual.
    import('./intro.js')
        .then((intro) => intro.start($('intro'), $('intro-stage'), $('intro-canvas')))
        .catch((error) => {
            console.warn('Portada sin 3D:', error);
            $('intro').classList.add('is-static', 'no-3d');
        });
}

init();
