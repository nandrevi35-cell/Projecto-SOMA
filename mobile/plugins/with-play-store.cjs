// Variante para Google Play (SOMA_STORE=play, docs/google-play.md). Play no deja que una app se
// descargue e instale sus propias versiones, así que esta variante saca el actualizador propio
// (modules/soma-updater) del enlazado automático y quita el permiso de instalar paquetes, aunque
// alguna dependencia lo vuelva a pedir. Las actualizaciones llegan por Play.
const { withSettingsGradle, withAndroidManifest } = require('expo/config-plugins');
const PERMISSION = 'android.permission.REQUEST_INSTALL_PACKAGES';
module.exports = function withPlayStore(config) {
  config = withSettingsGradle(config, config => {
    const anchor = 'expoAutolinking.useExpoModules()';
    const contents = config.modResults.contents;
    if (!contents.includes(anchor)) throw new Error('settings.gradle template changed');
    if (!contents.includes('SOMA: Play')) config.modResults.contents = contents.replace(anchor, `// SOMA: Play no permite el actualizador propio (plugins/with-play-store.cjs).\nexpoAutolinking.exclude = ["soma-updater"]\n${anchor}`);
    return config;
  });
  return withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const permissions = (manifest['uses-permission'] || []).filter(p => p.$['android:name'] !== PERMISSION);
    permissions.push({ $: { 'android:name': PERMISSION, 'tools:node': 'remove' } });
    manifest['uses-permission'] = permissions;
    return config;
  });
};
