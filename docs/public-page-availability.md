# Disponibilidad de páginas públicas

En **Contenido → Páginas → Páginas públicas**, un editor autorizado puede
ocultar o mostrar las páginas comerciales de la web. El control se habilita
tras confirmar una instalación del template v0.9.0 o posterior. Inicio, Carta,
los documentos legales exigibles y el Blog quedan fuera de este control. El
Blog conserva su activación independiente.

Ocultar retira la URL, los enlaces que genera la web, el sitemap y sus
alternates. El contenido, sus borradores, fotografías, traducciones y
composición siguen disponibles en el editor. Por ejemplo, ocultar Historia y
chef conserva el texto y las imágenes que Inicio ya comparte con esa página.
Galería puede mostrarse como ruta independiente sin cambiar la galería incrustada
en Historia. Las restricciones existentes de Chef y Biografía se conservan
mientras Dashboard y Studio las exijan.

La disponibilidad se guarda en el documento técnico publicado
`restaurant-page-availability`. Las páginas personalizadas se identifican
por ID de publicación y las rutas históricas por su identidad fija. Una página
retirada con el mecanismo editorial anterior requiere recuperar primero su
publicación desde el editor. La disponibilidad solo expone una revisión que ya
está publicada en Sanity.

El backend comprueba los permisos editoriales, el restaurante, la integración
y la versión instalada. Los cambios de disponibilidad concurrentes se serializan
y se comparan con la revisión leída. Una solicitud que no cambia la disponibilidad
no dispara un build. El historial reutiliza la evidencia de revisiones de
GitHub Actions. Ante un fallo de actualización, **Reintentar actualización de
las páginas** reconstruye el estado publicado sin modificar el marcador ni los
documentos editoriales.
