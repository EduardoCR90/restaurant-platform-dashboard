# Eliminación segura de restaurantes

El panel **Administración → Eliminar restaurante** requiere un Super Admin activo. El resumen se vincula a los identificadores y al inventario. Confirmar exige escribir el slug exacto y revisar la lista. El servidor repite la autorización y la comprobación de propiedad dentro de la transacción.

La operación está disponible para restaurantes locales sin vínculos externos y altas completas con evidencia coincidente de Sanity, GitHub, Pages e integración cifrada. Los proyectos compartidos, altas incompletas e integraciones de origen incierto se bloquean. Salitre y CanaryBurger permanecen protegidos por slug y proyecto. Abre Tu Corazón tiene una excepción limitada a la tupla autorizada del restaurante, proyecto, dataset, repositorio e ID numérico. La excepción conserva las comprobaciones normales de propiedad y no se hereda en otra alta.

1. Revisa los recursos y confirma el slug. El inicio comprueba el repositorio y las lecturas autenticadas del proyecto, el único dataset, la organización y su inventario. Suspende el restaurante, deshabilita su destino de publicación y aplica los siete minutos de seguridad.
2. Pulsa **Continuar eliminación**. El servidor confirma el ID numérico y el nombre del repositorio en GitHub. Elimina el repositorio y su sitio de Pages. Registra el checkpoint, libera el lease y espera en Sanity.
3. En **Eliminar proyecto Sanity manualmente**, comprueba el nombre y el ID del proyecto en el enlace a Sanity Manage. Selecciona **Configuración → Zona de peligro → Eliminar proyecto** y confirma el borrado del proyecto completo.
4. Vuelve al dashboard y pulsa **Verificar eliminación y continuar**. El backend usa el token ya configurado para leer la organización exacta, su inventario de proyectos, el proyecto y su dataset mediante la Data API. Exige que el proyecto no figure en el inventario autenticado, que su ficha devuelva HTTP 404 y que la API de contenido confirme expresamente la ausencia del dataset con su nombre y el ID del proyecto. El texto de la ficha puede ser genérico. Una respuesta 404 aislada, una lista incompleta, un error de acceso o un proyecto activo bloquean la limpieza. Si alguna lectura todavía muestra el recurso, el backend repite las lecturas como máximo dos veces antes de dejar el expediente disponible para otra verificación. La Edge Function no envía DELETE a Sanity.
5. Tras la comprobación, el backend registra la confirmación manual y elimina en una transacción los datos, publicaciones, registros de despliegue, versiones, dominio de plataforma, trabajos de alta, credenciales cifradas, integración, invitaciones, membresías, módulos y restaurante. Conserva Auth, perfiles, catálogo compartido y evidencia de auditoría. Retira en el registrador el registro DNS exclusivo que apunte a Pages si todavía existe.

## Recuperación y diagnóstico

Cada confirmación se guarda antes de avanzar. El lease impide dos ejecuciones en paralelo. Se reintentan lecturas temporales, rechazos explícitos por límite y confirmaciones transitorias de Supabase. Si falla la comprobación de Sanity, el expediente conserva el checkpoint. Si falla la limpieza posterior, **Continuar eliminación** reanuda solo Supabase.

Un timeout o un 404 al borrar GitHub no confirma la ausencia. Consulta la consola del proveedor y su historial antes de retomar. En **Supabase → Edge Functions → platform-admin → Logs**, busca `restaurant_removal_failure` para conocer la operación y el código HTTP disponible. El evento no incluye cabeceras, credenciales ni cuerpos de respuesta.

GitHub exige administración con permiso de escritura o `delete_repo` con un token clásico. Si se autoriza actualizarlo, el secreto existente es `GITHUB_PROVISIONER_TOKEN` en **Supabase → Edge Functions → Secrets**. En Sanity, el token de organización necesita acceso de lectura para verificar los recursos. La eliminación humana requiere una cuenta autorizada en el proyecto exacto de Sanity Manage. Revisa la disponibilidad de las lecturas antes de confirmar el inicio.

Después de completar la limpieza, el slug puede usarse en un alta nueva. El expediente conserva las solicitudes y las identidades de proveedor retiradas. Reenviar una solicitud anterior o volver a asociar esos recursos se rechaza.

La [reconciliación operativa de temporalWeb](https://github.com/EduardoCR90/restaurant-platform-dashboard/pull/46) queda como antecedente. El flujo ordinario se gestiona íntegramente desde el dashboard y Sanity Manage.

## Cierre de DNS e historial

Tras la limpieza de Supabase, el expediente muestra **Eliminación técnica completada**. Si tenía un dominio asociado, retira solo sus registros DNS y pulsa **Confirmar retirada de DNS**. Si nunca se configuraron, usa ese mismo botón para confirmar que no quedan registros. La confirmación del Super Admin se registra una sola vez, con su fecha, en la auditoría. No contacta con ningún proveedor.

Los expedientes sin dominio se cierran al terminar la limpieza técnica. Una vez cerrado, el expediente deja de aparecer en el selector y permanece en **Administración → Historial de eliminaciones** con su inventario, fechas y estado de DNS. Los expedientes antiguos con limpieza completada y un dominio pendiente se pueden cerrar desde el selector sin volver a ejecutar el borrado.
