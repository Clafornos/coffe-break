-- ================================================================
-- Coffe Break · base de datos de reservas
-- Pégalo entero en Supabase > SQL Editor y ejecútalo una vez.
-- ================================================================

create extension if not exists btree_gist;

-- ----------------------------------------------------------------
-- Mesas del local (las mismas que en script.js)
-- ----------------------------------------------------------------
create table if not exists public.mesas (
    id text primary key,
    zona text not null,
    min_personas int not null check (min_personas >= 1),
    max_personas int not null check (max_personas >= min_personas),
    equipo text[] not null default '{}'
);

insert into public.mesas (id, zona, min_personas, max_personas, equipo) values
    ('v1', 'Junto al ventanal', 1, 1, '{enchufe}'),
    ('v2', 'Junto al ventanal', 1, 1, '{enchufe}'),
    ('v3', 'Junto al ventanal', 1, 1, '{enchufe}'),
    ('v4', 'Junto al ventanal', 1, 1, '{}'),
    ('d1', 'Sala', 1, 2, '{enchufe}'),
    ('d2', 'Sala', 1, 2, '{enchufe}'),
    ('d3', 'Sala', 1, 2, '{}'),
    ('g1', 'Sala', 2, 4, '{enchufe}'),
    ('s1', 'Zona de silencio', 1, 1, '{enchufe,silencio}'),
    ('s2', 'Zona de silencio', 1, 1, '{enchufe,silencio}'),
    ('s3', 'Zona de silencio', 1, 1, '{enchufe,silencio}'),
    ('g2', 'Mesa de equipo', 3, 6, '{enchufe,pantalla}')
on conflict (id) do nothing;

-- ----------------------------------------------------------------
-- Horario: minutos desde medianoche. Domingo = 0. Sin apertura = cerrado.
-- ----------------------------------------------------------------
create table if not exists public.horario (
    dia_semana int primary key check (dia_semana between 0 and 6),
    apertura int,
    cierre int,
    check ((apertura is null) = (cierre is null)),
    check (cierre > apertura)
);

insert into public.horario (dia_semana, apertura, cierre) values
    (0, null, null),
    (1, 480, 1200),
    (2, 480, 1200),
    (3, 480, 1200),
    (4, 480, 1200),
    (5, 480, 1200),
    (6, 540, 1080)
on conflict (dia_semana) do nothing;

-- ----------------------------------------------------------------
-- Reservas
-- La restricción sin_doble_reserva hace imposible que dos reservas
-- pisen la misma mesa el mismo día, aunque lleguen a la vez.
-- ----------------------------------------------------------------
create table if not exists public.reservas (
    id uuid primary key default gen_random_uuid(),
    mesa text not null references public.mesas (id),
    dia date not null,
    inicio int not null check (inicio between 0 and 1439),
    fin int not null check (fin > inicio and fin <= 1440),
    personas int not null check (personas >= 1),
    nombre text not null check (char_length(btrim(nombre)) between 1 and 60),
    token uuid not null default gen_random_uuid(),
    creada timestamptz not null default now(),
    constraint sin_doble_reserva exclude using gist (
        mesa with =,
        dia with =,
        int4range(inicio, fin) with &&
    )
);

-- Nadie lee ni escribe la tabla directamente: solo las funciones de abajo.
alter table public.reservas enable row level security;
revoke all on public.reservas from anon, authenticated;

-- ----------------------------------------------------------------
-- Ocupación del día. No devuelve nombres ni tokens.
-- ----------------------------------------------------------------
create or replace function public.busy_slots(p_dia date)
returns table (mesa text, inicio int, fin int)
language sql stable security definer set search_path = public
as $$
    select r.mesa, r.inicio, r.fin
    from public.reservas r
    where r.dia = p_dia;
$$;

-- ----------------------------------------------------------------
-- Crear una reserva. Devuelve el id y un token que solo tiene quien reserva:
-- sirve para cancelar sin cuenta.
-- ----------------------------------------------------------------
create or replace function public.create_booking(
    p_mesa text,
    p_dia date,
    p_inicio int,
    p_fin int,
    p_personas int,
    p_nombre text,
    p_necesita text[] default '{}'
)
returns table (id uuid, token uuid)
language plpgsql security definer set search_path = public
as $$
declare
    m public.mesas%rowtype;
    h public.horario%rowtype;
    nueva_id uuid;
    nuevo_token uuid;
begin
    select * into m from public.mesas where mesas.id = p_mesa;
    if not found then
        raise exception 'mesa_no_existe';
    end if;

    if p_personas < m.min_personas or p_personas > m.max_personas then
        raise exception 'capacidad';
    end if;

    if not (p_necesita <@ m.equipo) then
        raise exception 'requisitos';
    end if;

    select * into h from public.horario where horario.dia_semana = extract(dow from p_dia)::int;
    if h.apertura is null or p_inicio < h.apertura or p_fin > h.cierre then
        raise exception 'fuera_de_horario';
    end if;

    if (p_dia + make_interval(mins => p_inicio)) at time zone 'Europe/Madrid' <= now() then
        raise exception 'hora_pasada';
    end if;

    begin
        insert into public.reservas (mesa, dia, inicio, fin, personas, nombre)
        values (p_mesa, p_dia, p_inicio, p_fin, p_personas, btrim(p_nombre))
        returning reservas.id, reservas.token into nueva_id, nuevo_token;
    exception when exclusion_violation then
        raise exception 'mesa_ocupada';
    end;

    return query select nueva_id, nuevo_token;
end;
$$;

-- ----------------------------------------------------------------
-- Cancelar: hace falta el id y el token que se dio al reservar.
-- ----------------------------------------------------------------
create or replace function public.cancel_booking(p_id uuid, p_token uuid)
returns boolean
language sql security definer set search_path = public
as $$
    with borrada as (
        delete from public.reservas r
        where r.id = p_id and r.token = p_token
        returning 1
    )
    select exists (select 1 from borrada);
$$;

-- ----------------------------------------------------------------
-- Pantalla del bar: reservas de un día con nombres.
-- Solo para usuarios con app_metadata.rol = 'staff' (ver README de supabase).
-- ----------------------------------------------------------------
create or replace function public.reservas_del_dia(p_dia date)
returns table (mesa text, inicio int, fin int, personas int, nombre text, creada timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
    if coalesce(auth.jwt() -> 'app_metadata' ->> 'rol', '') <> 'staff' then
        raise exception 'no_autorizado';
    end if;

    return query
        select r.mesa, r.inicio, r.fin, r.personas, r.nombre, r.creada
        from public.reservas r
        where r.dia = p_dia
        order by r.inicio, r.mesa;
end;
$$;

-- ----------------------------------------------------------------
-- Permisos: el navegador solo puede llamar a estas funciones.
-- ----------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.busy_slots(date) to anon, authenticated;
grant execute on function public.create_booking(text, date, int, int, int, text, text[]) to anon, authenticated;
grant execute on function public.cancel_booking(uuid, uuid) to anon, authenticated;
grant execute on function public.reservas_del_dia(date) to authenticated;

-- Las tablas de catálogo se pueden leer, pero no cambiar desde el navegador.
alter table public.mesas enable row level security;
alter table public.horario enable row level security;
create policy "mesas visibles" on public.mesas for select to anon, authenticated using (true);
create policy "horario visible" on public.horario for select to anon, authenticated using (true);
