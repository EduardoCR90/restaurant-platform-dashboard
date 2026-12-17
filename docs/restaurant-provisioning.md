# Fase 6 · Iteración 3 — alta integral de restaurantes

## Flujo

El panel **Administración → Crear un restaurante** es exclusivo de Super Admin. Recoge nombre, slug, email y rol editorial del cliente, release del template, preset visual, módulos y dominio opcional. El navegador no envía project IDs, repositorios, owners, tokens, scripts ni URLs de callbacks.

`restaurant-provisioning` registra un plan inmutable e idempotente y deriva dos UUID distintos para los trabajos hijos. Después:

1. invoca `sanity-provisioning` con la misma sesión Super Admin;
2. muestra una pausa recuperable para asignar y verificar al Administrator esperado en el proyecto Sanity real;
3. conserva restaurante e integración `pending` cuando Sanity termina;
4. invoca `astro-provisioning` con el release aprobado y la configuración almacenada;
5. queda en `awaiting` mientras GitHub ejecuta el bootstrap y devuelve evidencia OIDC;
6. al consultar de nuevo, verifica el trabajo Astro, Pages, deployment y website registrados;
7. prepara una invitación única, reutiliza un usuario Auth con el mismo email si ya existe o envía la invitación mediante Admin Auth;
8. crea la membresía owner/manager, activa el restaurante y cierra el trabajo en una transacción;
9. muestra la URL provisional de Pages y, si se solicitó dominio, las instrucciones DNS pendientes.

Cerrar el navegador no pierde el alta. La lista se carga desde PostgreSQL y permite continuar el seguimiento. La UI consulta automáticamente un trabajo `running/awaiting`; un fallo recuperable exige pulsar **Reintentar etapa segura**. Un conflicto o resultado ambiguo permanece en `manual_review` y no se repite.

## Seguridad y aislamiento

La Edge Function valida `auth.getUser()` e `is_platform_admin()`. Cada RPC `service_role` vuelve a comprobar al actor en `app_private.platform_administrators`. `restaurant_provisioning_jobs` no concede acceso a `authenticated`; el cliente invitado solo ve su restaurante, contenido, módulos concedidos, publicación, versión y dominio mediante las políticas tenant existentes.

El cliente no puede crear restaurantes, ejecutar ninguno de los tres aprovisionadores, seleccionar templates, modificar el preset global, conceder/activar módulos ni leer trabajos. Su rol permite contenido, carta, imágenes, precios, visibilidad y publicación cuando `content_management` está concedido y activo.

Los identificadores hijos se derivan del request y su contrato completo se fija con SHA-256. Un segundo `start` devuelve el mismo trabajo; cambiar datos con el mismo UUID se rechaza. Leases evitan ejecutores simultáneos. La finalización vuelve a comprobar que Sanity, Astro, `website_deployments` y `restaurant_websites` pertenecen a la misma tupla restaurante/integración. Ningún fallo borra proyectos, repositorios, usuarios o contenido.

## Invitaciones

`INVITE_REDIRECT_URL` debe ser HTTPS y apuntar a `/auth/update-password` del dashboard. Antes de enviar, SQL busca el email exacto en Auth. Esto permite continuar si el usuario ya existía o si una respuesta anterior fue incierta. Si el envío falla y Auth no registró al usuario, el trabajo queda recuperable; no existe un bucle automático. Un perfil suspendido no puede completar el alta.

## Dominio

El dominio es opcional y se clasifica explícitamente como `subdomain` o `apex`; no se intenta inferir el public suffix. Para subdominios se muestra un CNAME hacia `<owner>.github.io`. Para un apex se muestran los registros A/AAAA oficiales de GitHub Pages. La plataforma almacena `dns_pending`, pero no llama al registrador, no cambia CNAME y no afirma verificación o certificado. La activación del custom domain en Pages debe hacerse después de comprobar propiedad y propagación.

## Configuración pendiente antes de Burger House

En **Supabase → Edge Functions → Secrets**:

- `SANITY_PROVISIONER_TOKEN`
- `SANITY_PROVISIONING_ORGANIZATION_ID`
- `SANITY_EXPECTED_ADMIN_USER_ID`
- `APP_INTEGRATION_CREDENTIAL_ACTIVE_KEY=v1`
- `APP_INTEGRATION_CREDENTIAL_KEYS={"v1":"<clave-base64url-de-32-bytes>"}`
- `GITHUB_PROVISIONER_TOKEN`
- `GITHUB_REPOSITORY_OWNER=EduardoCR90`
- `GITHUB_TEMPLATE_REPOSITORY=EduardoCR90/restaurant-astro-template`
- `GITHUB_TEMPLATE_REPOSITORY_ID=1441667450`
- `GITHUB_INSTANCE_BOOTSTRAP_WORKFLOW=bootstrap-instance.yml`
- `GITHUB_INSTANCE_VISIBILITY=public` o `private` según el plan de Pages
- `INVITE_REDIRECT_URL=https://restaurant-platform-dashboard-xi.vercel.app/auth/update-password`

El repositorio `restaurant-astro-template` debe mantener activado **Template repository**. El token GitHub necesita acceso backend mínimo para generar repositorios desde ese template, despachar Actions y configurar Pages; el token Sanity debe poder crear proyectos/datasets/tokens en la organización indicada. No guardes estos valores en GitHub, Vercel, `.env` versionados o el chat.

Sin los cinco valores Sanity, identidad y cifrado, el endpoint registra la solicitud agregada como `failed/configuration`, no llama a proveedores y permite un reintento explícito después de corregir secretos. El workflow manual **Diagnose provisioning (read-only)** comprueba una solicitud existente y la presencia de esos nombres sin leer sus valores ni reintentarla. Las pruebas usan PGlite, adaptadores simulados y rutas Playwright; no crean recursos reales.

## Límites de reintento y recuperación

Las lecturas transitorias y las transiciones de Supabase que conservan las mismas pruebas se reintentan hasta cuatro veces por operación, con pausas de 0,5, 1,5 y 3,5 segundos. El despacho del bootstrap admite hasta cinco intentos, con pausas de 1, 3, 7 y 14 segundos ante un 404 de indexación o un límite temporal de GitHub. Se respeta `Retry-After` cuando cabe en el presupuesto de 30 segundos. Si GitHub sigue devolviendo 404, se comprueba que exista el archivo del workflow en `main`.

Un timeout o 5xx de un POST puede ocultar un éxito. Para el bootstrap se espera evidencia del callback OIDC en vez de enviar inmediatamente otro despacho. Un callback temprano puede avanzar desde `repository_created`; el acuse tardío reutiliza ese estado. Si tras 12 minutos no hay callback, la consulta del estado habilita el reintento explícito de ese checkpoint. El repositorio, la especificación y el hash se conservan.

Sanity guarda el checkpoint `project_creating` antes de enviar el POST que asigna un ID externo. Si vence el lease durante la creación del proyecto o la emisión de la credencial, el job pasa a revisión manual. Una respuesta 429 definitiva puede reintentarse con backoff. Un timeout o resultado incierto al crear proyectos o tokens nunca provoca un segundo POST a ciegas. El dataset se busca por nombre y se comprueba que sea público. La verificación de Administrator sigue usando la Access API de solo lectura y la misma credencial de organización.

Los checkpoints de Supabase aceptan una repetición con la misma identidad y evidencia. Ante una posible invitación ya aceptada por Auth se comprueba si el usuario existe antes de continuar. El dashboard muestra el código y checkpoint del trabajo hijo, además del identificador de solicitud. Los errores de permisos, contrato o recursos incompatibles requieren corregir la causa antes de continuar.

### Conectar un dominio y confirmar el alta

1. Solicita el dominio en el alta. Verifica su propiedad en GitHub con el TXT de la cuenta u organización propietaria.
2. Aplica en el registrador los registros de **Conectar el dominio personalizado** y espera a que se propaguen.
3. En **Settings → Pages**, guarda el dominio. Activa **Enforce HTTPS** cuando GitHub apruebe el certificado.
4. En **Actions**, ejecuta **Deploy restaurant website** en `main`. El template 0.5.1 toma el host y la ruta base de GitHub Pages al compilar. El dashboard espera el despliegue satisfactorio, el host exacto y el certificado aprobado antes de mostrar la URL definitiva.
5. Abre la web y accede a **Gestión editorial** desde el alta. Los eventos guardados muestran los checkpoints, fallos e intervenciones manuales. Las altas anteriores a la consola conservan su estado y registran eventos desde su siguiente cambio.

## Alta desde Administración

Abre **Restaurantes → Altas de restaurantes → Crear un restaurante**. El recorrido conserva los datos al retroceder y revisa cada paso antes de avanzar. Después de elegir nombre y correo del propietario, sube el logotipo. Elige uno de los nueve diseños consultando las vistas Inicio y Carta, selecciona el diseño y ajusta la paleta si lo necesitas. Puedes revisar y aplicar las sugerencias de contraste y deshacerlas antes del alta. La Carta y la edición están incluidas. El Blog es opcional; si se elige, el CMS y el acceso editorial se configuran durante el alta. La analítica usa el flujo integrado existente.

La dirección sugerida es `<nombre>.codecanario.com`. El resumen muestra los registros correspondientes al sitio real en GitHub Pages. Crear la solicitud inicia el flujo híbrido de Sanity existente. Si la primera respuesta se interrumpe, el wizard reintenta con el mismo identificador y los mismos datos. Tras recargar, consulta **Seguimiento de altas** antes de iniciar una nueva solicitud.

### Dominio inicial o posterior

1. Puedes completar el alta con la dirección provisional y el DNS pendiente. Ve a **Configuración del restaurante → Dominio y DNS** para reanudarla o registrar posteriormente otra dirección.
2. En la cuenta de GitHub, verifica la propiedad con el TXT que GitHub indique. Registra el dominio exacto en **Settings → Pages** del repositorio del restaurante.
3. En el proveedor de DNS, añade las entradas que muestra la plataforma. La plataforma identifica el tipo en el alta y en la configuración posterior. Un subdominio usa un CNAME hacia la cuenta real de GitHub. Un dominio raíz muestra las direcciones A y AAAA de Pages, incluidos los dominios con sufijos de varios niveles como `.co.uk`. La plataforma no cambia registros en el registrador.
4. Activa **Enforce HTTPS** cuando GitHub emita el certificado. Pulsa **Verificar DNS y HTTPS** y después **Publicar dominio**. La dirección que usa el dashboard solo cambia tras un despliegue confirmado con la nueva URL.
5. Comprueba en la web desplegada Inicio y Carta en cada idioma, canonical, sitemap si está habilitado, hreflang, Open Graph, enlaces internos y la URL del QR. La URL provisional de GitHub Pages puede redirigir según la configuración de Pages. Para conservar un dominio personalizado anterior, comprueba con el proveedor que permite una redirección HTTPS antes de quitar sus registros. El dashboard no garantiza redirecciones entre dominios personalizados.

**Límite comercial**. GitHub Pages es el alojamiento actual para pruebas. Su documentación excluye el uso como alojamiento gratuito para determinadas actividades comerciales y sitios orientados principalmente a transacciones o SaaS. Antes de contratar clientes, confirma que el uso concreto del escaparate está permitido o aprueba otro alojamiento. [Límites oficiales de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

### Permisos

Super Admin gestiona las altas, la identidad global, los módulos, el dominio y las asignaciones. Los propietarios editan y publican contenido en los restaurantes asignados. La migración convierte los responsables existentes a propietarios dentro de sus mismos restaurantes. Las asignaciones de personal se conservan suspendidas porque antes no tenían permisos de edición. Una futura asignación a propietario requiere una acción explícita de Super Admin. Se conservan las cuentas y la auditoría.
