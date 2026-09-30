# Distribución Android de SOMA

La APK se distribuye desde https://bancasoma.site/descargar. Firmar una APK no equivale a que Google haya verificado la identidad de su desarrollador. No se ha completado esa verificación para SOMA.

## Datos públicos para registrar la aplicación

- Nombre: SOMA.
- Paquete Android: `site.bancasoma.app`.
- Sitio y descarga oficial: https://bancasoma.site/descargar.
- SHA-256 del **certificado de firma**: `0db74dc04f7845cd9b5108fa940b8ffbbd211f94de64742d148202f665c83d79`.
- La huella del certificado permanece entre versiones; el SHA-256 del archivo APK cambia en cada publicación. No confundir ambos.

## Registro pendiente en Google

1. El titular entra en [Android Developer Console](https://developer.android.com/developer-verification/guides/android-developer-console) con su cuenta de Google y completa la verificación de identidad solicitada.
2. Registra `site.bancasoma.app` y la huella del certificado anterior.
3. Para acreditar propiedad, la consola puede proporcionar un fragmento o desafío que debe incorporarse en una APK firmada con la clave de SOMA. Implementarlo mediante un plugin de Expo, construir y subir esa APK según las instrucciones de la consola. No puede prepararse ese desafío antes de obtenerlo.
4. Conservar la clave de firma y completar los pasos pendientes de la consola. El registro para distribución externa no exige publicar SOMA en Play Store.

**Estado:** datos y firma preparados; cuenta, identidad, desafío y registro externo pendientes. Nunca subir el almacén de claves ni sus contraseñas. Esta guía no autoriza a abrir una cuenta ni a subir documentos de identidad en nombre del titular.

## Play Protect

El aviso de desarrollador desconocido mostrado por el teléfono no demuestra por sí mismo una clasificación de malware. La nueva APK reduce permisos innecesarios, pero esto no garantiza que desaparezca el aviso. No recomendar desactivar Play Protect. Si Google clasifica la aplicación como dañina, revisar el motivo concreto y seguir el [procedimiento oficial de revisión](https://developers.google.com/android/play-protect/warning-dev-guidance).

## Actualizaciones

Desde 0.1.1, SOMA consulta el manifiesto público al iniciar y al volver al primer plano, con un intervalo de seis horas. Una versión con código Android mayor ofrece novedades, Actualizar y Más tarde. Posponer aplaza esa versión durante 24 horas; una versión posterior puede volver a avisar. La búsqueda manual ignora ese aplazamiento.

La descarga abre el navegador con el archivo del sitio oficial. Android solicita la instalación al usuario; SOMA no instala aplicaciones silenciosamente ni necesita permisos de instalador o acceso al almacenamiento. Conservar el mismo paquete y firma permite actualizar la aplicación instalada. Quienes tienen 0.1.0 deben instalar 0.1.1 manualmente una vez para disponer del comprobador.

La configuración y los datos servidos por la API se actualizan sin reinstalar la APK. Los cambios incluidos en el binario móvil requieren publicar otra versión. CI comprueba el código móvil, pero no construye ni publica automáticamente APKs.
