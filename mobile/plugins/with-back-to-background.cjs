// Atrás en la pantalla raíz manda SOMA al fondo (como el botón de inicio) en vez de cerrar la
// actividad. Si Android la cierra, el proceso y el JS siguen vivos y, al volver a abrir la app,
// expo-router monta la raíz con un estado viejo y la pantalla queda en blanco (visto en la 0.4.0,
// Redmi Note 13 con Android 15). moveTaskToBack devuelve false si no es la raíz: entonces sigue
// el comportamiento normal.
const { withMainActivity } = require('expo/config-plugins');
module.exports = function withBackToBackground(config) {
  return withMainActivity(config, config => {
    const anchor = 'override fun invokeDefaultOnBackPressed() {';
    const contents = config.modResults.contents;
    if (config.modResults.language !== 'kt' || !contents.includes(anchor)) throw new Error('MainActivity template changed');
    if (!contents.includes('SOMA: Atrás')) config.modResults.contents = contents.replace(anchor, `${anchor}\n      // SOMA: Atrás en la raíz manda la app al fondo (ver plugins/with-back-to-background.cjs).\n      if (moveTaskToBack(true)) return`);
    return config;
  });
};
