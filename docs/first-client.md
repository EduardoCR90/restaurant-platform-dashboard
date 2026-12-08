# Primer cliente

## Alta para el equipo de plataforma

1. Confirma nombre, slug, email, responsable del dominio, plan de Sanity y costes antes de iniciar el alta. Usa un release aprobado y elige Elegant, Modern o Casual. Activa Gestión de contenidos si el cliente editará su web.
2. En **Administración → Crear un restaurante**, revisa el email y asigna **Propietario** o **Responsable**. Ambos pueden editar y publicar con el módulo activo. El alta puede enviar una invitación real cuando se confirma la web, así que inicia el proceso cuando el destinatario haya autorizado el envío.
3. En la pausa editorial, asigna en el proyecto Sanity el usuario Administrator registrado para la plataforma. Vuelve al dashboard y pulsa **Verificar y continuar**. Si GitHub sigue preparando la web, continúa desde la solicitud existente. Conserva su identificador.
4. Abre la URL provisional. Comprueba que el cliente tenga acceso solo a sus restaurantes y que su menú no incluya Administración.
5. Prepara la información pública, Historia, Galería y al menos una categoría y un plato. Revisa horarios, enlaces, precios, fotos y textos alternativos. Completa el contenido de ejemplo antes de compartir el enlace con el público.

## Publicación para el cliente

- Abre **Vista general** y entra en **Información de tu restaurante**, **Historia**, **Galería** o **Carta**. En Carta, publica primero la categoría si la necesitas para un plato.
- **Guardar borrador** conserva el trabajo. **Publicar cambios** guarda la publicación e inicia la actualización de la web. Cuando veas **Web actualizada**, abre el enlace público y comprueba el resultado. Puedes seguir editando otras secciones mientras se actualiza.
- Si falta un texto o una imagen, completa el formulario y añade una descripción para cada foto informativa. Para ocultar contenido publicado, usa **Retirar de publicación**. Podrás recuperarlo. Retirar una categoría también oculta sus platos.
- Si caduca el enlace de acceso, pide uno nuevo desde la pantalla de login si ya tienes cuenta. Si es tu primera invitación y sigues sin acceso, contacta con soporte. Si falla una publicación, anota la sección, hora y mensaje. Usa **Consultar de nuevo** para refrescar el estado sin volver a publicar.

## Dominio personalizado

El alta registra instrucciones y deja pendiente la configuración. Mantén operativa la URL provisional de GitHub Pages hasta la ventana de cambio acordada.

1. Confirma dominio y titularidad. Verifica el dominio en la cuenta u organización propietaria de GitHub Pages con el TXT que GitHub indique. Revisa registros existentes y wildcard antes de solicitar el cambio DNS. [Verificar un dominio en GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages)
2. Prepara una PR en el repositorio de esa instancia. Alinea el origen de Astro y `restaurant.config.ts` con el dominio HTTPS y la base con `/`. Mantén el lock del template, la evidencia de aprovisionamiento y el destino OIDC. Valida build, canónica y enlaces con los scripts de la instancia. Coordina el merge con el cambio de Pages para minimizar la ventana con enlaces rotos.
3. En **Settings → Pages → Custom domain** del repositorio de la instancia, registra el host. Con autorización, el titular aplica en el registrador el CNAME hacia `<owner>.github.io` para un subdominio, o los registros oficiales A/AAAA o ALIAS/ANAME para el apex. Revisa la propagación y marca **Enforce HTTPS** cuando GitHub emita el certificado. [Configurar un dominio en GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
4. Comprueba HTTPS, URLs canónicas, imágenes y navegación directa a páginas internas en el host nuevo. Verifica el siguiente despliegue editorial y el estado en el dashboard. La ficha de dominio requiere conciliación administrativa si sigue pendiente. Conserva el historial de aprovisionamiento. Si hay que volver al host anterior, revierte Pages, la configuración Astro y los registros DNS propios del cambio con el titular.

## Recuperación para el equipo de plataforma

- Alta interrumpida. Usa el ID de la solicitud para inspeccionar el checkpoint. Reintenta la etapa solo cuando el dashboard la identifique como recuperable. En estado ambiguo, verifica los recursos existentes antes de continuar. [Aprovisionamiento y diagnóstico](restaurant-provisioning.md)
- Publicación guardada y fallo de web. Distingue la revisión editorial del run que la contiene. Corrige el motivo y, si hace falta, ejecuta el workflow completo de la instancia. Comprueba el resultado en el sitio y en el dashboard. [Seguimiento y reconciliación](publication-tracking.md)
- Separación de clientes. Comprueba las membresías antes de dar acceso. Usa las operaciones administrativas de suspensión si necesitas detener el acceso. La eliminación real requiere permisos independientes y autorización. [Permisos y aislamiento](security.md) · [Suspensión y eliminación](restaurant-removal.md)

## Checklist de salida

- [ ] Plan Sanity y costes aceptados, incluidos los límites de la cuenta que gestionará el proyecto.
- [ ] Alta completada y URL provisional pública por HTTPS.
- [ ] Propietario autorizado, invitación aceptada y acceso limitado a sus restaurantes.
- [ ] Información editorial, Historia, Galería y Carta revisadas en móvil. Sin datos de muestra visibles.
- [ ] Primera publicación confirmada en el dashboard y verificada en la web.
- [ ] Dominio comprobado con DNS y HTTPS si se contrató su conexión.
- [ ] Responsable de soporte identificado y solicitud de alta localizable.

### Datos del titular y privacidad

En **Legal y privacidad**, el propietario o responsable completa su nombre o razón social, NIF/CIF, domicilio fiscal, correo, responsable del tratamiento y registros cuando apliquen. Describe los servicios de terceros que utiliza la web y los tratamientos de datos del negocio. Los datos se guardan en la integración Sanity de ese restaurante y pasan a la web al publicar los textos. El equipo de plataforma debe confirmar que la instancia usa template 0.5.0 o posterior.

1. Genera los tres borradores y sustituye los campos pendientes con la información que corresponda a tu negocio.
2. Revisa los textos y confirma la revisión en el formulario. Guarda el borrador y publícalo.
3. Comprueba el estado de publicación y abre los enlaces del pie desde la web pública. Si la web usa servicios opcionales, prueba también el rechazo y la retirada del consentimiento.
4. Confirma los alérgenos declarados de cada receta desde la carta. Usa la selección normalizada y conserva las notas sobre trazas cuando correspondan.

Los textos son borradores que requieren revisión. Consulta la [LSSI](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758), el [RGPD](https://eur-lex.europa.eu/eli/reg/2016/679/oj), la [LOPDGDD](https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673), la [guía de cookies de la AEPD](https://www.aepd.es/guias/guia-cookies.pdf) y el [anexo II del Reglamento 1169/2011](https://eur-lex.europa.eu/eli/reg/2011/1169/oj).

## Dar acceso a un cliente en un restaurante existente

1. Entra como Super Admin y abre **Usuarios e invitaciones**.
2. En **Invitar a un cliente**, escribe su correo y marca los restaurantes activos a los que deba acceder. Elige Propietario, Responsable o Personal para cada uno.
3. Pulsa **Invitar o asignar acceso**. Una cuenta ya confirmada conserva su identidad y recibe las nuevas asignaciones. Si el cliente aún debe confirmar el correo, revisa el resultado en **Invitaciones recientes**.
4. Si el enlace ya no sirve, pulsa **Reenviar invitación**. Para cambiar el rol o retirar solo un acceso, busca la cuenta y abre su ficha. Revocar una asignación conserva las demás.
5. Los restaurantes creados con el template 0.6.0 reciben páginas, historia, galería y ocho productos de muestra. Reemplaza el contenido antes de habilitar la indexación. Publica contacto, horarios, precios y alérgenos confirmados.
