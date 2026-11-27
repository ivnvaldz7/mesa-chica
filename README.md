# Mesa Chica · piloto

Mesa Chica es una web app instalable para ver y registrar en conjunto los movimientos del hogar. Hasta cinco integrantes usan el mismo libro compartido con su cuenta de Google. El diseño parte de la referencia aprobada de Stitch.

Producción: [ivnvaldz7.github.io/mesa-chica](https://ivnvaldz7.github.io/mesa-chica/). La aplicación se publica en GitHub Pages; Supabase provee inicio de sesión, base compartida, sincronización y cotización diaria. El repositorio público contiene el código, nunca los movimientos ni credenciales privadas.

## Probar localmente

```powershell
cd mesa-chica
npm install
npm run dev
```

Vite muestra una dirección local. Abrila en Chrome, Safari o Edge. Sin las variables de Supabase, los datos se guardan únicamente en ese navegador. Con Supabase configurado, los cambios se comparten con el hogar.

## Alcance de esta etapa

- Fondo de hogar con destinos manuales de efectivo, banco y billetera; no se conecta a instituciones financieras.
- Horizonte de 7 días, fin de mes, mañana y fecha elegida.
- Ingresos y gastos en pesos que se guardan en el navegador.
- Historial y correcciones con motivo obligatorio.
- Agenda con pagos mensuales configurables y fechas que filtran sus vencimientos.
- Ajuste del importe real de un ciclo, con motivo y autor visibles en Movimientos, sin cambiar el importe esperado de meses siguientes.
- El saldo de apertura se registra como ingreso editable dentro del historial.
- Las transferencias mueven saldo entre las tres cuentas sin alterar el fondo del hogar.
- Cualquier integrante puede corregir movimientos o eliminarlos con motivo. Los registros se conservan como historial de auditoría.
- La agenda permite ajustar cada mes, registrar que un pago se realizó y descontarlo de la cuenta elegida.
- Una compra con tarjeta se carga como cuota a un compromiso de tarjeta sin descontar la cuenta de inmediato; al marcar pagado se registra el egreso real. Los consumos en USD muestran el original y el estimado en ARS.
- Los círculos de ahorro permiten declarar aporte, participantes, orden de cobro y primer mes; la app muestra el fondo y quién cobra en cada mes. No procesa pagos ni confirma aportes automáticamente.
- Las muestras heredadas se retiran al migrar el almacenamiento local. La agenda empieza vacía y se configura para cada hogar.

## Publicación

GitHub Actions compila cada actualización de `main`. La publicación en Pages se ejecuta manualmente después de validar la liberación. En la configuración del repositorio se mantienen:

- Variable `VITE_SUPABASE_URL` con la URL del proyecto de Supabase.
- Secreto `VITE_SUPABASE_ANON_KEY` con la clave pública del proyecto. Nunca agregar la clave `service_role` ni el secreto OAuth a GitHub.

La cotización pública de BNA se consulta mediante la Edge Function `bna-rate` de Supabase. Para configurar o revisar el inicio con Google y los redirects, seguir [Google y multiusuario](./GOOGLE_Y_MULTIUSUARIO.md).

Para publicar cambios: subirlos a `main`, confirmar que la compilación terminó correctamente, validar la liberación y luego ejecutar manualmente el flujo **Build and publish Mesa Chica**. Pages usa la fuente **GitHub Actions**.

La estimación en USD usa el cambio vendedor BNA y permite incluir la percepción ARCA del 30% cuando el resumen se pagará en pesos, y el IVA de servicios digitales del 21% cuando corresponda. El valor final depende del tipo de compra y del resumen; se puede ajustar antes de marcarlo pagado. La normativa de percepción vigente indica 30% y cambio vendedor BNA del día hábil anterior al resumen: [ARCA, importe y tipo de cambio](https://www.arca.gob.ar/regimen-devolucion-percepciones/percepcion/importe.asp). La lectura de comprobantes y las funciones de IA quedan para v2.
