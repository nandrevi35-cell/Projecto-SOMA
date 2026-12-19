import type { ConfigContext, ExpoConfig } from "expo/config";

// app.json es la configuración de verdad. Dos variantes salen de variables de entorno:
// - SOMA_VARIANT=local (copia local, docs/copia-local.md): la app se instala aparte como «SOMA local»
//   (otro paquete), así convive en el emulador con la versión que habla con producción.
// - SOMA_STORE=play (Google Play, docs/google-play.md): el mismo paquete y la misma firma, sin el
//   actualizador propio; `extra.store` le dice a la app que las actualizaciones vienen de Play.
export default ({ config }: ConfigContext): ExpoConfig => {
  let result = config as ExpoConfig;
  if (process.env.SOMA_STORE === "play") {
    result = {
      ...result,
      extra: { ...result.extra, store: "play" },
      plugins: [...(result.plugins ?? []), "./plugins/with-play-store.cjs"],
    };
  }
  if (process.env.SOMA_VARIANT !== "local") return result;
  return {
    ...result,
    name: "SOMA local",
    // Su propio esquema de enlaces: con «soma» Android preguntaba con cuál de las dos abrir.
    scheme: "soma-local",
    android: { ...result.android, package: "site.bancasoma.app.local" },
  };
};
