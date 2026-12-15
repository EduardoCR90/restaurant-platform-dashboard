# Personalización cromática de restaurantes

El Super Admin puede elegir un preset y abrir **Personalización de colores** al dar de alta un restaurante. Cada campo vacío hereda su valor. El selector muestra la combinación efectiva y el editor indica qué combinaciones necesitan más contraste. Cada color y la paleta completa tienen su propio botón de restablecimiento. Las sugerencias de contraste se aplican solo al elegirlas manualmente.

En **Administración → Restaurantes → Configuración del restaurante → Personalización visual** se gestiona la paleta del restaurante seleccionado. El editor utiliza el borrador de **Datos y horarios**, incluida su revisión. Guardar no cambia la web. Al publicar se envía el borrador completo al flujo normal de publicación y actualización del sitio. El template v0.10.0 y posteriores representan esta paleta. La versión instalada solo cambia mediante el procedimiento de actualización y su validación de despliegue.

Sanity guarda las personalizaciones dispersas en `settings.theme.colors`. La build recupera ese campo junto al resto de la configuración. Los colores válidos se convierten en variables semánticas y los valores incompletos o inválidos heredan individualmente. El editor utiliza la misma fuente para calcular contraste con WCAG AA y sugerir alternativas. Los tokens utilizados también en texto normal se validan a 4,5:1. El foco y los bordes de controles relevantes se validan a 3:1.

En una alta nueva, la Edge Function resuelve la versión estable más reciente del template editorial en el catálogo, con orden semántico y sin versiones preliminares. Una solicitud existente conserva su versión al reanudarse. Si falta una versión estable, el proceso se detiene antes de crear recursos. Se conserva el selector de Elegant, Modern o Casual.

La paleta se guarda en el documento inicial de Sanity cuando la plataforma crea el contenido de ejemplo. Una base editorial existente se conserva durante el aprovisionamiento. La configuración estática sigue proporcionando el preset y los demás valores base.

El dashboard y la Edge Function verifican Super Admin. La escritura reutiliza además las comprobaciones editoriales del restaurante, la integración de Sanity, el control optimista de revisiones y el flujo de publicación existentes. El catálogo, los secretos y los permisos de otros restaurantes siguen fuera de la configuración cromática.

## Diseños del catálogo

| Tipo de restaurante        | Diseños                    |
| -------------------------- | -------------------------- |
| Asiáticos                  | Kanso y Modern             |
| Pizzerías                  | Forno y Distrito           |
| Bares de platos combinados | Casual y Taberna           |
| Restaurantes canarios      | Lagar, Atlántico y Elegant |

El selector del alta permite revisar Inicio y Carta antes de aplicar el diseño. Las vistas son capturas del template con contenido y fotografías de ejemplo. La paleta y el contenido finales pertenecen al restaurante. Las nueve opciones utilizan el mismo editor de color.

Los seis diseños nuevos requieren un template v0.11.0 o posterior. En restaurantes existentes se verifica la versión instalada antes de guardar uno de los diseños nuevos. El preset seleccionado durante un alta se registra junto con la versión estable elegida por el servidor.
