import type { ConfigContext, ExpoConfig } from "expo/config";

// app.json es la configuración de verdad. Con SOMA_VARIANT=local (copia local, docs/copia-local.md)
// la app se instala aparte como «SOMA local» (otro paquete), así convive en el emulador con la
// versión que habla con producción sin reemplazarla ni borrar sus cuentas vinculadas.
export default ({ config }: ConfigContext): ExpoConfig => {
  if (process.env.SOMA_VARIANT !== "local") return config as ExpoConfig;
  return {
    ...config,
    name: "SOMA local",
    // Su propio esquema de enlaces: con «soma» Android preguntaba con cuál de las dos abrir.
    scheme: "soma-local",
    android: { ...config.android, package: "site.bancasoma.app.local" },
  } as ExpoConfig;
};
