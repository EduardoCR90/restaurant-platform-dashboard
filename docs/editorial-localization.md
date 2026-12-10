# Idiomas de la web

El español conserva sus rutas y sus campos Sanity. Todos los idiomas adicionales
están deshabilitados al crear un restaurante. Desde **Administración → Gestión de
módulos → Idiomas de la web**, Super Admin puede activar un idioma en una instancia
con el template v0.7.1 o posterior y con su repositorio de despliegue asociado.
Antes de activar idiomas en una web anterior, comprueba que su ruta Astro use
`staticRestaurantRoutes`, según las instrucciones de actualización del template.

Los editores crean y guardan sus borradores en español. Al publicar se generan
solo las traducciones nuevas u obsoletas de los idiomas habilitados. En
**Traducciones**, el editor puede elegir idioma y texto, corregirlo y guardarlo en
el borrador. Una corrección manual conserva su valor cuando cambia el español y
queda marcada para revisar. Los textos legales requieren que cada campo tenga
una revisión manual vigente para aparecer en el idioma adicional. Deshabilitar
un idioma retira sus rutas en el siguiente despliegue. Sus traducciones
permanecen disponibles para reutilizarlas al reactivar el idioma.

## Operación

- Los secretos `AZURE_TRANSLATOR_KEY`, `AZURE_TRANSLATOR_REGION` y
  `AZURE_TRANSLATOR_ENDPOINT` se configuran exclusivamente en Supabase.
- `AZURE_TRANSLATOR_MONTHLY_LIMIT` permite bajar o subir el tope interno dentro
  del rango 1–1.999.999. Su valor por omisión es 1.800.000 caracteres mensuales
  globales. La reserva se contabiliza antes de cada intento por restaurante e
  idioma para que fallos ambiguos no superen la cuota. Otras aplicaciones que
  usen el mismo recurso Azure no están incluidas en este contador.
- Edita **Términos protegidos al traducir** en la configuración editorial para
  preservar las marcas y nombres propios específicos del restaurante. La
  traducción automática preserva también el nombre, dirección y chef registrados,
  los teléfonos, correos y enlaces. Los alérgenos, referencias y precios viajan
  como datos estructurados y no se envían a Azure.
- Si Azure falla al publicar contenido, se conserva el borrador y la web anterior.
  Si el fallo ocurre al activar un idioma, usa **Reanudar** en Gestión de módulos.
  Las traducciones guardadas se reutilizan. Una lengua en **Pendiente de
  publicación** pasa a **Disponible en la web** cuando el despliegue OIDC registra
  la revisión exacta del marcador en Sanity.
- Si un idioma colisiona con el slug de una página publicada, cambia ese slug
  antes de activarlo. Las URLs localizadas usan un prefijo de idioma y conservan
  el slug de cada página. Si existe un enlace a contenido que no tiene equivalente,
  se conserva la URL española.
- La migración de localización y el registro del catálogo se aplican mediante el
  flujo habitual de gobernanza antes de desplegar las Edge Functions.

## Piloto aislado

Aprovisiona una instancia descartable con el template v0.7.1. Publica una
página, un cambio de carta y, si Blog está habilitado, una entrada. Habilita solo
inglés. Comprueba en Sanity los hashes y el origen de la traducción, y en la web
la página equivalente, rutas, selector, navegación y SEO. Publica un cambio de
texto, guarda una corrección manual y repite la verificación. Deshabilita inglés,
comprueba que su ruta desaparece y que las traducciones siguen en Sanity, y
reactívalo. Comprueba también que un propietario puede editar traducciones y
que la configuración de idiomas requiere una sesión de Super Admin.
