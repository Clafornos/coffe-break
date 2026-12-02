// ---------------------------------------------------------------
// Acceso a las reservas. Con Supabase configurado, todo va al servidor.
// Sin configurar, las reservas se guardan en este navegador (modo demo).
// ---------------------------------------------------------------
import { CONFIG } from './config.js';

const ALL_KEY = 'coffe-break:reservas';    // modo demo: todas las reservas de este navegador
const MINE_KEY = 'coffe-break:mis-reservas'; // con servidor: solo las tuyas, con su token

const MESSAGES = {
    mesa_ocupada: 'Esa mesa acaba de ocuparse. Elige otra hora o mesa.',
    capacidad: 'Esa mesa no cabe ese número de personas.',
    requisitos: 'Esa mesa no tiene lo que pediste.',
    fuera_de_horario: 'Esa hora está fuera de nuestro horario.',
    hora_pasada: 'Esa hora ya ha pasado. Elige otra.',
    mesa_no_existe: 'Esa mesa no existe.',
    reservas_nombre_check: 'Escribe un nombre para la reserva.',
};

export class BookingError extends Error {
    constructor(code) {
        super(MESSAGES[code] ?? 'No se ha podido guardar. Inténtalo de nuevo.');
        this.code = code;
    }
}

let client = null;
export let online = false;
export const getClient = () => client;

// Llamar una vez al arrancar. Si Supabase no carga, la app sigue en modo demo.
export async function connect() {
    if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey) return;
    try {
        const { createClient } = await import('@supabase/supabase-js');
        client = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, { auth: { persistSession: true } });
        online = true;
    } catch (error) {
        console.warn('Sin Supabase: las reservas se guardan solo en este navegador.', error);
    }
}

function readList(key) {
    try {
        const data = JSON.parse(localStorage.getItem(key));
        return Array.isArray(data) ? data : [];
    } catch {
        return [];
    }
}

function writeList(key, list) {
    localStorage.setItem(key, JSON.stringify(list));
}

const overlaps = (a, b) => a.table === b.table && a.day === b.day && a.start < b.end && a.end > b.start;

function toBookingError(error) {
    const text = error?.message ?? '';
    const code = Object.keys(MESSAGES).find((k) => text.includes(k));
    return new BookingError(code);
}

// Horas ocupadas de un día, sin nombres: { table, start, end }[]
export async function fetchBusy(day) {
    if (!online) {
        return readList(ALL_KEY)
            .filter((b) => b.day === day)
            .map((b) => ({ table: b.table, start: b.start, end: b.end }));
    }
    const { data, error } = await client.rpc('busy_slots', { p_dia: day });
    if (error) throw error;
    return data.map((r) => ({ table: r.mesa, start: r.inicio, end: r.fin }));
}

// b: { table, day, start, end, people, name, needs }
export async function createBooking(b) {
    const record = { table: b.table, day: b.day, start: b.start, end: b.end, people: b.people, name: b.name };

    if (!online) {
        const all = readList(ALL_KEY);
        if (all.some((x) => overlaps(x, record))) throw new BookingError('mesa_ocupada');
        const saved = { ...record, id: crypto.randomUUID(), token: crypto.randomUUID() };
        writeList(ALL_KEY, [...all, saved]);
        return saved;
    }

    const { data, error } = await client.rpc('create_booking', {
        p_mesa: b.table,
        p_dia: b.day,
        p_inicio: b.start,
        p_fin: b.end,
        p_personas: b.people,
        p_nombre: b.name,
        p_necesita: b.needs ?? [],
    });
    if (error) throw toBookingError(error);

    // El token es la llave para cancelar: se guarda solo en este navegador.
    const saved = { ...record, id: data[0].id, token: data[0].token };
    writeList(MINE_KEY, [...readList(MINE_KEY), saved]);
    return saved;
}

// Las reservas que puede ver y cancelar este navegador.
export function myBookings() {
    return online ? readList(MINE_KEY) : readList(ALL_KEY);
}

export async function cancelBooking(b) {
    if (!online) {
        writeList(ALL_KEY, readList(ALL_KEY).filter((x) => x.id !== b.id));
        return;
    }
    const { error } = await client.rpc('cancel_booking', { p_id: b.id, p_token: b.token });
    if (error) throw error;
    writeList(MINE_KEY, readList(MINE_KEY).filter((x) => x.id !== b.id));
}
