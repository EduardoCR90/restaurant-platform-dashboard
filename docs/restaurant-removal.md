# Eliminación segura de restaurantes

El panel **Administración → Eliminar un restaurante** requiere un Super Admin activo. El resumen se genera en Supabase. Se vincula a un digest de la prueba de propiedad, los identificadores y el inventario. Confirmar exige escribir el slug exacto y revisar la lista. El servidor repite la autorización y comparación dentro de una transacción.

La operación está disponible para restaurantes locales sin vínculos externos y altas completas con evidencia coincidente de Sanity, GitHub, Pages e integración cifrada. Los proyectos compartidos, altas incompletas e integraciones de origen incierto se bloquean. Salitre, Abre Tu Corazón y CanaryBurger están protegidos por slug y proyecto durante esta fase.

1. El inicio comprueba el repositorio y el proyecto mediante lecturas, suspende el restaurante y deshabilita su destino de publicación. Espera siete minutos para dejar terminar peticiones ya iniciadas.
2. **Continuar eliminación** adquiere un lease. Verifica el ID numérico y nombre del repositorio en GitHub. Elimina el repositorio generado, lo que elimina su sitio de GitHub Pages. Conserva el repositorio del template.
3. Verifica el ID, organización y dataset del proyecto Sanity. Un dataset inesperado bloquea el borrado del proyecto. Elimina el proyecto completo, incluidos sus datasets, contenido y credenciales de proyecto.
4. Supabase elimina en una transacción las publicaciones, registros de despliegue, versiones, dominio de plataforma, trabajos de alta, credenciales cifradas, integración, invitaciones, membresías, módulos y restaurante. Conserva Auth, perfiles, catálogo compartido y evidencia de auditoría. El registrador y sus DNS quedan fuera de la operación.

Cada confirmación de proveedor se guarda antes de avanzar. El lease impide dos ejecuciones en paralelo. Se reintentan lecturas temporales, rechazos explícitos por límite y confirmaciones transitorias de Supabase. Un timeout de DELETE no dispara otro DELETE automático y un 404 no confirma la ausencia, porque también puede ocultar permisos insuficientes. El expediente se conserva en ese checkpoint. Consulta la consola del proveedor y su historial antes de retomar. Si el recurso ya fue borrado sin que quedara confirmación, el panel no ofrece un atajo para marcarlo como eliminado. Ese caso requiere reconciliación operativa con evidencia.

Usa los secretos de gestión existentes. GitHub exige administración con permiso de escritura para el repositorio, o alcance `delete_repo` con un token clásico. Sanity exige Administrator o permiso equivalente. Antes de borrar el repositorio, el flujo exige que la credencial demuestre `manageProject` y pueda consultar el dataset. Una credencial que no exponga ese permiso se bloquea por seguridad. Que una lectura funcione no demuestra que la credencial pueda eliminar. Corrige el permiso en el proveedor antes de reanudar, sin sustituir el recurso ni reenviar valores en logs o chat.

## Recreación y credencial de GitHub

Después de completar la limpieza, el slug puede usarse en un alta nueva. El expediente conserva los UUID de las solicitudes retiradas y los identificadores de proyecto y repositorio. Reenviar una solicitud anterior o volver a asociar esos recursos se rechaza. Una nueva alta crea sus propias identidades y credenciales.

Para habilitar el borrado, actualiza exclusivamente `GITHUB_PROVISIONER_TOKEN` en **Supabase → Edge Functions → Secrets** tras autorizar el cambio. Usa una credencial con administración de escritura limitada a los repositorios gestionados cuando el modelo de token lo permita. Un PAT clásico requiere `delete_repo` además de los permisos que ya usa para aprovisionar. Comprueba primero con lecturas que el reemplazo conserva el acceso al template y los repositorios gestionados, y revoca el anterior solo tras verificar sus dependencias. El token de despliegue de Supabase en GitHub Actions es una credencial distinta.

## Diagnóstico y reanudación

El selector de Administración aplica a los cambios sobre un restaurante existente. Si hay una eliminación abierta, se muestra el expediente y sus checkpoints al recargar. El servidor sigue aplicando los siete minutos de seguridad y el bloqueo de reactivación.

En **Supabase → Edge Functions → platform-admin → Logs**, busca `restaurant_removal_failure` para el expediente. El campo `operation` diferencia `sanity_project`, `sanity_permissions`, `sanity_datasets` y `sanity_delete`. `httpStatus` solo se registra cuando el proveedor devolvió un código HTTP. El evento no incluye cabeceras, credenciales ni cuerpos de respuesta.

Revisa el token de organización en **Sanity Manage → organización → API → Tokens**. La credencial de `SANITY_PROVISIONER_TOKEN` debe poder administrar el proyecto exacto y ejecutar su eliminación. La cuenta personal añadida como Administrator, el token editorial Viewer o Editor y el permiso para crear proyectos no sustituyen ese permiso del token. Si el proveedor no expone una opción documentada para concederlo al token actual, consulta a Sanity con el identificador de proyecto, la operación y el código HTTP disponible. Mantén el expediente en su checkpoint.

Si ya se confirmó GitHub, reanuda en Sanity desde el panel. Para un DELETE ambiguo o un recurso inaccesible, revisa el estado oficial antes de reintentar. No des por eliminado un recurso por un 404. Tras el paso final, consulta en tu proveedor DNS el registro exacto del dominio que apuntaba a Pages y retíralo.
