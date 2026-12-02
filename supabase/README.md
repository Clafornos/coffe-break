# Coffe Break · puesta en marcha de Supabase

## 1. Crear el proyecto
1. Entra en [supabase.com](https://supabase.com) y crea un proyecto (plan gratuito, región europea).
2. En **Project Settings > API** copia la **Project URL** y la clave **publishable** (o **anon**).
3. Pégalas en [config.js](../config.js). Nunca pongas la clave *secret* o *service_role*.

## 2. Crear la base de datos
1. En **SQL Editor**, pega todo el contenido de [schema.sql](schema.sql) y pulsa **Run**.
2. Si sale algún error, pégamelo y lo miramos.

## 3. Entrar al panel del bar
La pantalla [staff.html](../staff.html) solo deja pasar a cuentas con el rol `staff`.

1. En **Authentication > Providers > Email**, desactiva **Allow new users to sign up**, para que nadie se cree una cuenta sola.
2. En **Authentication > Users**, crea (o invita) a tu cuenta del bar.
3. En **SQL Editor**, da el rol (cambia el correo):

```sql
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"rol": "staff"}'::jsonb
where email = 'tu-correo@ejemplo.com';
```

4. En **Authentication > URL Configuration**, pon como **Site URL** la dirección de la web, `https://clafornos.github.io/coffe-break/`, y añade `https://clafornos.github.io/coffe-break/staff.html` a las **Redirect URLs**.

## Qué protege cada cosa
- Nadie puede leer ni cambiar la tabla de reservas directamente.
- El navegador solo puede: ver qué horas están ocupadas (sin nombres), crear una reserva, y cancelar la suya con el token que recibió al reservar.
- La base de datos impide que dos reservas pisen la misma mesa, incluso si llegan a la vez.
- Solo el personal con el rol `staff` puede ver los nombres.

## Lo que no cubre todavía
- **Límite de reservas por persona.** Alguien podría llenar el local con reservas falsas. Se puede añadir un límite por hora o un aviso por correo.
- **Aviso de privacidad.** Se guardan nombres. Hace falta un texto legal antes de abrir la web al público.
