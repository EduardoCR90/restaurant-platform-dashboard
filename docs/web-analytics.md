# Analíticas web

Vista general muestra agregados de GA4 a Super Admin y a los propietarios y
responsables del restaurante. La función `analytics` valida la sesión y la RPC
privada comprueba la pertenencia al restaurante. El navegador no decide la
propiedad. El Measurement ID de la web es público y las credenciales se
resuelven desde Supabase.

## Alta y mantenimiento

- Configura `GOOGLE_ANALYTICS_CREDENTIALS` y `GOOGLE_ANALYTICS_ACCOUNT_ID` en los
  secretos de Supabase. Habilita Admin API y Data API en Google Cloud y asigna
  Editor a la cuenta de servicio en la cuenta GA que contiene las propiedades.
- El alta intenta preparar Analytics al terminar el aprovisionamiento web. Si
  la integración requiere revisión, el alta del restaurante puede completarse
  y Super Admin puede reanudarla en Vista general.
- En una instancia existente, instala el template v0.8.1 o posterior,
  confirma su build. Una instancia aprovisionada por la plataforma comienza la
  configuración tras una publicación aprobada. Si queda pendiente, Super Admin
  puede pulsar **Preparar o reanudar analítica** desde Vista general. La zona horaria predeterminada es Atlantic/Canary. En el alta
  de una web existente se puede suministrar la zona IANA del restaurante.
- Google exige que el titular confirme las condiciones de recogida de datos de
  la propiedad antes de emitir una credencial de Measurement Protocol. Si
  aparece la revisión de la credencial, abre Administración → Flujos de datos
  → flujo web de esa propiedad → Secretos de API de Measurement Protocol.
  Confirma las condiciones tras revisarlas y crea un único secreto llamado
  `CodeCanario private transport` si no existe. Pulsa **Preparar o reanudar
  analítica** en Vista general. El backend recupera el secreto y lo cifra.
  Su valor nunca se introduce en el dashboard.
- El backend comprueba la cuenta, el identificador interno del restaurante,
  la propiedad y su flujo antes de escribir en Google. Si un POST queda con
  resultado incierto, el siguiente intento busca el recurso por su identidad
  exacta y evita repetir la creación si el proveedor aún no puede corroborarla.
- El dominio verificado actualiza el flujo existente. Suspender un restaurante
  retira el marcador de medición en el siguiente despliegue. El paso final de
  la eliminación comprueba la propiedad exclusiva y la manda a la papelera
  de GA4 antes de limpiar Supabase. Google aplica su plazo de 35 días.
- Para un resultado incierto, comprueba los recursos en GA4 antes de decidir
  cómo recuperar el expediente. No renombres propiedades gestionadas.

## Consentimiento e informes

La web envía eventos al colector de Supabase solo tras la aceptación. El
colector valida origen, propiedad, evento y campos antes de enviar el
Measurement Protocol a GA4. El navegador no carga código de Google. Se
desactivan la medición mejorada, Google Signals y la personalización
publicitaria. Se envían idioma, ruta conocida u opaca, categoría de dispositivo
y canal aproximado. El país se incluye solo si el proveedor de red facilita su
código. El selector de cookies revoca el envío y elimina el identificador de
sesión y las cookies antiguas de Analytics accesibles. El colector admite
hasta 600 peticiones por minuto por restaurante.

Los informes de 7, 30 y 90 días se almacenan por restaurante durante 45 minutos
y excluyen el día en curso. El último agregado se conserva ante fallos
temporales. No se almacenan eventos individuales. Los agregados y dimensiones
de GA4 pueden tardar entre 24 y 48 horas. Las páginas dinámicas se muestran con
identificadores opacos para no enviar sus títulos ni rutas editoriales a Google.

En GA4 estándar, Google publica un máximo de 2.000 propiedades por cuenta y
200.000 tokens Core diarios por propiedad, con 40.000 por hora y 14.000 por
proyecto y propiedad por hora. La lectura usa dos lotes y un lease por
restaurante y periodo. Admin API aplica igualmente límites por proyecto y
usuario. El producto no requiere Analytics 360 ni un servicio de pago. Vigila
las cuotas del proyecto antes de un alta masiva.

- [Cuotas de Data API](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas)
- [Cuotas de Admin API](https://developers.google.com/analytics/devguides/config/admin/v1/quotas)
- [Límites de cuenta](https://support.google.com/analytics/answer/9303323)

### Revisión del titular antes de conectar la medición

Publica desde **Contenido → Legal y privacidad** el aviso legal y las políticas de privacidad y cookies revisados por el titular. Para un escaparate ficticio, distingue el restaurante de demostración de la persona o entidad que opera la web. El titular verifica sus datos y textos antes de publicar. La preparación de la medición comprueba que las políticas están publicadas y completas. Esa comprobación técnica no acredita su adecuación jurídica.

Si existe una propiedad de GA4, reutiliza su flujo web. En privacidad y cookies, revisa la finalidad de medición, Google Analytics 4 como proveedor, el almacenamiento local, la duración de las preferencias, la retirada desde el pie, los datos recogidos y los derechos y contacto del responsable. Una vez revisados los avisos y comprobado el consentimiento, solo el titular puede confirmar la declaración de Google. Después, crea o reutiliza el secreto llamado `CodeCanario private transport` en ese flujo y pulsa **Preparar o reanudar analítica**.
