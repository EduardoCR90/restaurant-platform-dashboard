# Composición de páginas y biblioteca de componentes

## Añadir y publicar componentes

1. En **Páginas**, abre una página de tu restaurante o crea un borrador nuevo.
2. En **Bloques y composición de la página**, selecciona **Añadir componente**. La biblioteca permite buscar por nombre o categoría. El botón **Ver documentación** explica el uso y los campos de cada componente.
3. Completa los campos del bloque, elige una presentación si está disponible y usa los controles para ordenar, ocultar o quitar bloques. **Heredar** utiliza la presentación que corresponde al diseño del restaurante.
4. Guarda el borrador. Puedes abrir la documentación desde el editor sin salir ni perder cambios.
5. Pulsa **Publicar cambios**. Si falta un campo obligatorio, el editor abre el bloque afectado y señala el campo. Comprueba el estado de actualización antes de revisar la web.

En Inicio, Carta, Restaurante y Reservas, añadir el primer bloque pide confirmación. Cuando publiques, los bloques personalizados sustituirán las secciones originales. Las secciones y sus textos quedan conservados. Para recuperarlos, quita todos los bloques y publica. Puedes descartar cualquier borrador sin cambiar la web.

## Alcance de cada rol

| Acción                                                         | Propietario o responsable activo con gestión editorial habilitada | Super Admin                                      |
| -------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ |
| Crear páginas, añadir, ordenar, ocultar o quitar bloques       | En sus restaurantes autorizados                                   | En restaurantes con gestión editorial habilitada |
| Cambiar una variante, alineación o posición de un bloque       | En sus páginas y dentro de las opciones del componente            | En páginas autorizadas                           |
| Guardar borrador y publicar                                    | En sus páginas, con validación y revisión vigente                 | En páginas autorizadas                           |
| Cambiar el preset global, marca, template, versiones o módulos | Reservado a Super Admin                                           | Administración global                            |
| Añadir un tipo al catálogo                                     | Requiere un cambio de código revisado                             | Requiere un cambio de código revisado            |

El catálogo y sus ilustraciones son globales y se distribuyen con el dashboard. Los campos y variantes salen de las mismas definiciones del editor. Sanity guarda únicamente la composición y el contenido de cada restaurante. Las ilustraciones están realizadas en HTML y CSS, se sirven con el dashboard y son independientes de las fotos de los restaurantes.

La Edge Function valida la sesión y utiliza `authorize_content` para resolver el restaurante, el módulo y su integración. Valida en servidor los tipos, claves, variantes, referencias y revisiones. El diseño global sigue exigiendo `is_platform_admin`; cambiar una variante de un bloque de página no autoriza a cambiar `settings.theme`, el logotipo ni los módulos. Se mantiene la comprobación de referencias en el mismo dataset, el almacenamiento separado de borradores y la política de escritura de la integración.

El cambio requiere la SPA y la función `content`. Al validar instalaciones anteriores de la Edge Function, un editor existente solo ofrece cambios de composición si la respuesta anuncia la capacidad o autoriza explícitamente el diseño. Para completar la validación después del despliegue, comprueba el rol propietario en un restaurante de ensayo con módulo editorial activo y una página de ensayo. Publica el borrador, verifica la web y restaura la composición de ensayo.

## Pruebas

- `npm test -- tests/editor.test.ts tests/database.test.ts tests/visual-editor.test.tsx` comprueba el servicio y el aislamiento de tenant con el PostgreSQL de ensayo.
- `npm run test:e2e -- -g 'propietario añade|composición original requiere|biblioteca global para'` comprueba el navegador en 1440, 768, 390 y 320 px con sesiones y API de prueba. Las capturas se adjuntan al resultado de CI.
