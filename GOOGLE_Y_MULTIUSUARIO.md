# Google y datos compartidos

## Cómo funciona

Google identifica a cada persona. Supabase guarda el libro del hogar en Postgres y sincroniza los cambios entre dispositivos. El hogar comparte un `household_id` y admite hasta cinco integrantes; los movimientos se atribuyen a quien los registra. No se conectan bancos ni se importan movimientos automáticamente.

Las tablas tienen políticas RLS que limitan el acceso a personas miembro del hogar. Las suscripciones Realtime se filtran por la identidad y el hogar autorizado. La aplicación no incluye ni necesita la clave `service_role`.

## Configuración de producción

La aplicación se sirve desde GitHub Pages en `https://ivnvaldz7.github.io/mesa-chica/`. El proyecto de Supabase es `evdovapwcohktdmrpdad`.

En Supabase:

1. En **Authentication → URL Configuration**, usar como **Site URL** `https://ivnvaldz7.github.io/mesa-chica/`.
2. Agregar a **Redirect URLs**:
   - `https://ivnvaldz7.github.io/mesa-chica/`
   - `http://localhost:5173/**`
   - `http://localhost:5187/**`
3. En **Authentication → Sign In / Providers → Google**, habilitar el proveedor y guardar el Client ID y Client Secret de la aplicación web de Google. El secreto vive solo en la configuración protegida de Supabase; nunca se agrega al código, a GitHub ni al frontend.

El callback que debe figurar en Google Cloud es `https://evdovapwcohktdmrpdad.supabase.co/auth/v1/callback`. Los orígenes autorizados configurados para Google son `https://ivnvaldz7.github.io`, `http://localhost:5173` y `http://localhost:5187`.

Si el consentimiento de Google está en modo **Testing**, agregá en **Google Auth Platform → Audience → Test users** las cuentas Google de quienes van a probar la app. El modo de prueba limita quién puede iniciar sesión.

## Publicación de la web

El workflow `.github/workflows/pages.yml` compila la app cada vez que hay un push a `main`. La publicación en GitHub Pages se ejecuta manualmente después de validar la liberación. El repositorio define:

- `VITE_SUPABASE_URL` como variable de Actions.
- `VITE_SUPABASE_ANON_KEY` como secreto de Actions.

La clave `anon` es pública para el cliente y está protegida por las políticas RLS. No cargues una `service_role` ni un Client Secret en Actions.

Las migraciones de datos están en `supabase/migrations/`. La cotización diaria vive en `supabase/functions/bna-rate/` y no requiere secretos de usuario.

## Invitaciones y primer ingreso

Cada persona entra con su cuenta Google. Una persona crea el hogar y comparte el código de invitación; las demás se unen desde la app. El límite de cinco integrantes se aplica al unirse. El primer estado del hogar empieza sin movimientos y cada quien carga manualmente los saldos y compromisos.

Todas las personas pueden registrar movimientos y corregir o borrar con un motivo. La app guarda quién realizó cada acción. Si dos integrantes modifican el libro al mismo tiempo, el control de revisión evita que una actualización pise silenciosamente la más nueva.

## Referencias oficiales

- [Supabase Auth: iniciar sesión con Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
- [Supabase Auth: configurar URLs de redirección](https://supabase.com/docs/guides/auth/redirect-urls)
- [Supabase Realtime: escuchar cambios de Postgres](https://supabase.com/docs/guides/realtime/postgres-changes)
- [Google Auth Platform: administrar la audiencia y usuarios de prueba](https://support.google.com/cloud/answer/15549945?hl=en)
