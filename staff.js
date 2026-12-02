// Pantalla del bar: reservas de un día, con nombres. Solo para personal.
import { connect, online, getClient } from './api.js';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const toTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function show(which) {
    $('login-form').hidden = which !== 'login';
    $('panel').hidden = which !== 'panel';
}

function setIntro(text) { $('intro').textContent = text; }

async function loadDay() {
    const supabase = getClient();
    const day = $('dia').value || todayKey();
    $('panel-msg').textContent = 'Cargando…';
    $('panel-msg').classList.remove('is-error');

    const { data, error } = await supabase.rpc('reservas_del_dia', { p_dia: day });
    if (error) {
        const denied = String(error.message).includes('no_autorizado');
        $('panel-msg').textContent = denied
            ? 'Esta cuenta no tiene acceso al panel del bar.'
            : 'No se han podido cargar las reservas. Inténtalo de nuevo.';
        $('panel-msg').classList.add('is-error');
        $('list').replaceChildren();
        return;
    }

    $('panel-msg').textContent = data.length
        ? `${data.length} ${data.length === 1 ? 'reserva' : 'reservas'} este día`
        : 'No hay reservas este día.';
    $('list').replaceChildren(...data.map((r) => {
        const item = document.createElement('li');
        const time = document.createElement('strong');
        time.textContent = `${toTime(r.inicio)} a ${toTime(r.fin)}`;
        const info = document.createElement('div');
        const who = document.createElement('span');
        who.textContent = `${r.nombre}, ${r.personas} ${r.personas === 1 ? 'persona' : 'personas'}`;
        const table = document.createElement('span');
        table.textContent = `Mesa ${r.mesa.toUpperCase()}`;
        info.append(who, document.createElement('br'), table);
        item.append(time, info);
        return item;
    }));
}

async function init() {
    await connect();
    if (!online) {
        setIntro('Esta página necesita Supabase. Rellena config.js con los datos del proyecto.');
        return;
    }

    const supabase = getClient();
    $('dia').value = todayKey();
    $('dia').addEventListener('change', loadDay);

    $('login-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const email = $('email').value.trim();
        const { error } = await supabase.auth.signInWithOtp({
            email,
            options: { emailRedirectTo: location.href.split('#')[0] },
        });
        $('login-msg').textContent = error
            ? 'No se ha podido enviar el enlace. Revisa el correo e inténtalo de nuevo.'
            : 'Revisa tu correo y abre el enlace desde este mismo navegador.';
    });

    $('logout').addEventListener('click', () => supabase.auth.signOut());

    supabase.auth.onAuthStateChange((_event, session) => {
        if (session) {
            setIntro('Reservas del día');
            show('panel');
            loadDay();
        } else {
            setIntro('Entra con tu correo de personal para ver las reservas.');
            show('login');
        }
    });
}

init();
