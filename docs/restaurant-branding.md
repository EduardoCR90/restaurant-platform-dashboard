# Logotipo y QR de la carta

Al dar de alta un restaurante, Super Admin elige un logotipo PNG, JPEG o
WebP de hasta 4 MiB y de 64 a 2048 px por lado. Puede revisarlo en la vista
previa. Se conservan las transparencias y las proporciones. Se normaliza a PNG
de hasta 512 px por lado y se valida también en el servidor. El flujo no admite
SVG de usuario, incluidos archivos SVG renombrados con otra extensión.

El aprovisionamiento guarda el PNG temporalmente en privado, ligado a la
solicitud. Cuando la integración está lista, lo sube al proyecto Sanity del
restaurante y escribe la referencia en `restaurantSettings.logo`. Si se retoma
la misma solicitud, se conserva su logotipo y se comprueba el documento antes
de escribir. Una vez confirmada la referencia, se retira la copia temporal.

Para reemplazarlo, Super Admin abre **Restaurantes → Configuración del
restaurante**, selecciona la imagen, guarda el borrador y publica. La web y el
QR usan el logotipo publicado. Las webs requieren el template 0.12.0 o posterior
para usarlo en cabecera, pie y favicon. La actualización de la plataforma no
actualiza las versiones instaladas en restaurantes existentes.

En **Carta**, un propietario o Super Admin puede copiar la dirección pública o
descargar el QR como PNG para imprimir o SVG para maquetar. Se usa la dirección
confirmada por el flujo de despliegue. Si la web aún no tiene una dirección
confirmada, el panel lo indica. El QR no depende de la carta, el idioma o el
diseño publicados. Si cambia la dirección pública, conviene sustituir los
impresos. En ausencia de un logotipo compatible se usa el emblema genérico.

El código se genera en el navegador, con corrección H y una zona blanca de
cuatro módulos. El logotipo se limita al 18 % del ancho del símbolo y evita los
patrones de referencia. Los archivos descargados incluyen la imagen y se
pueden utilizar sin acceso a la CDN ni servicios externos de generación.

La publicación desde **Personalización visual** afecta a tema, logo e imagen social.
Si hay un borrador de Datos y horarios, sus otros campos y traducciones siguen en
borrador. Publicar Datos y horarios desde su editor aplica sus validaciones
habituales. Descartar en Personalización visual restablece solo los campos de esa
sección. Si cambia una revisión mientras se edita, recarga y revisa los cambios
antes de publicar.

Para volver a la marca genérica en un restaurante activo, elige **Restablecer
logotipo de CodeCanario**, guarda y publica. La obligatoriedad del logotipo se sigue
aplicando durante el alta. El botón de **Usar logotipo del restaurante** desactiva
la imagen social personalizada del restaurante. Las imágenes SEO específicas de
página conservan prioridad.

Carta consulta la referencia publicada mediante la integración autorizada.
El backend recupera del CDN de Sanity una miniatura PNG acotada, de modo que
el navegador puede incluirla en ambas descargas aunque el CDN rechace el
origen del dashboard. El emblema genérico indica que falta una marca publicada.
Si un activo publicado falla, la vista pide recargar en lugar de ofrecer un
archivo con otra marca.

Los textos alternativos del logotipo y de la imagen social global heredan el
original cuando falta una traducción vigente. Las traducciones disponibles
siguen aplicándose. La validación del resto del contenido editorial conserva
sus reglas.

## QR tras publicar una dirección o un logotipo

Carta muestra el destino exacto y permite «Regenerar QR». La operación vuelve a comprobar la URL verificada y solicita el logotipo publicado para el restaurante activo. Las descargas previas se invalidan mientras se prepara la nueva imagen. Tras confirmar un dominio o publicar apariencia, el dashboard actualiza las vistas abiertas del mismo restaurante. Un cambio de URL puede requerir reimpresión si no se mantiene una redirección. Un cambio de logotipo conserva el destino de los QR ya impresos.
