const { withAppBuildGradle } = require('expo/config-plugins');
module.exports = function withReleaseSigning(config) {
  if (!process.env.SOMA_ANDROID_KEYSTORE) return config;
  return withAppBuildGradle(config, config => {
    const anchor = 'signingConfigs {';
    const release = /release \{\s*(?:\/\/[^\n]*\n\s*)*signingConfig signingConfigs.debug/;
    let contents = config.modResults.contents;
    if (!contents.includes(anchor) || !release.test(contents)) throw new Error('Android release signing template changed');
    contents = contents.replace(anchor, `${anchor}\n        somaRelease {\n            if (System.getenv('SOMA_ANDROID_KEYSTORE')) {\n                storeFile file(System.getenv('SOMA_ANDROID_KEYSTORE'))\n                storePassword System.getenv('SOMA_ANDROID_STORE_PASSWORD')\n                keyAlias System.getenv('SOMA_ANDROID_KEY_ALIAS')\n                keyPassword System.getenv('SOMA_ANDROID_KEY_PASSWORD')\n            }\n        }`);
    config.modResults.contents = contents.replace(release, 'release {\n            signingConfig signingConfigs.somaRelease');
    return config;
  });
};
