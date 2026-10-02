# Experiencia móvil de SOMA

## Objetivo

Gestionar desde el teléfono con una tarea principal por pantalla, texto legible y controles al alcance del pulgar. Compartir reglas financieras con la web no obliga a compartir su distribución de escritorio.

## Arquitectura de navegación

- Nivel global: Usuarios, Grupos y Personal. Opciones de cuenta, actualizaciones, comprobantes y reloj en un único menú.
- Directorio de grupos nativo: tarjetas completas, búsqueda por nombre sin distinción de acentos, recarga al deslizar, estados de carga/error/vacío y acceso a administración de grupos.
- Dentro de un grupo: una sola barra inferior con Miembros, Caja, Reportes y Configuración. Volver permite salir del grupo; desde un perfil vuelve a sus miembros.
- Los formularios y operaciones financieras existentes siguen integrados mediante WebView autenticada. No se presentan como una reimplementación nativa completa.

## Implementado en 0.3.0

| Área | Cambio |
| --- | --- |
| Navegación | Se elimina la coexistencia de barras global y de grupo. Actualizaciones queda en el menú, sin un botón adicional permanente. |
| Miembros | Búsqueda por nombre, cédula y teléfono; estado siempre visible; edición, familia, avisos y suspensión se despliegan cuando se necesitan. |
| Usuarios | Acciones de cada usuario agrupadas en el teléfono, manteniendo selección y operaciones existentes. |
| Caja | Herramientas anuales y desglose de recaudación desplegables; el total recaudado sigue visible; filtros completos en dos columnas. |
| Perfil | Datos de contacto desplegables; conceptos financieros en dos columnas. |
| Configuración | Tarjetas compactas con estado; diálogo ocupa la pantalla del teléfono; selector de módulos accesible; cálculo de multa desplegable; cierre visible. |
| Personal | Cuatro secciones en una cuadrícula legible en móvil, sin pestañas cortadas. |

Los cambios de presentación no alteran importes, cobros, multas, reparto, reglas históricas, autenticación ni permisos. No requieren migraciones ni escrituras sobre la base de datos.

## Ajuste de espacio en 0.3.1

El inicio administrativo elimina el bloque de bienvenida repetido y muestra grupos en filas con nombre completo, ciclo y número de miembros. Búsqueda y administración quedan al comienzo de la pantalla. Los encabezados y barras inferiores usan menos altura, conservando áreas táctiles de al menos 44 px.

En el acceso de socios se compactan los espacios exteriores, las tarjetas de resumen y la navegación para que el próximo pago aparezca antes de desplazarse en un teléfono de 360 px. El detalle de una obligación se desplaza dentro del diálogo en pantallas bajas. Se revisaron los anchos 360, 390 y 430 px con datos ficticios y sin desbordamiento horizontal.

## Criterios de revisión

- Anchos de 360, 390 y 430 píxeles; comprobación adicional a 1440 para escritorio.
- Sin desbordamiento horizontal del documento en los flujos revisados.
- Formularios con selector y cierre accesibles. Las acciones secundarias siguen disponibles al desplegarlas.
- Una sola barra inferior contextual; navegación de ida y vuelta a grupos, perfiles y áreas globales.
- Errores de conexión permiten reintentar; no se muestran como una lista vacía exitosa.
- Pruebas visuales con datos ficticios e interceptación de API; no se confirman operaciones reales para probar diseño.

## Trabajo siguiente y límites

La siguiente conversión nativa debe priorizar el cobro de un socio: selección de obligaciones, desglose, comprobante, revisión y confirmación. Debe reutilizar contratos del servidor y las mismas validaciones; no duplicar cálculos financieros en el teléfono. Después: ficha financiera nativa y formularios personales. Las matrices anuales necesitan una vista por socio/período para móvil, conservando la matriz comparativa para escritorio.

La validación actual cubre el directorio y navegación nativos mediante exportación web, y los paneles web reales mediante navegador a tamaños móviles. No sustituye una prueba física Android de teclado, gestos atrás, archivos, accesibilidad con fuente ampliada y actualización desde 0.2.2. Esos puntos siguen pendientes de dispositivo; no se declaran completados.
