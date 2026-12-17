import type { ImageSourcePropType } from "react-native";

// Los avatares de SOMA (docs/perfil.md): los mismos dibujos que la web (frontend/public/avatars),
// en PNG porque React Native no dibuja SVG sin otra dependencia nativa.
export const AVATAR_IMAGES: Record<string, ImageSourcePropType> = {
  frasco: require("../../assets/avatars/frasco.png"),
  semilla: require("../../assets/avatars/semilla.png"),
  sol: require("../../assets/avatars/sol.png"),
  montana: require("../../assets/avatars/montana.png"),
  buho: require("../../assets/avatars/buho.png"),
  gato: require("../../assets/avatars/gato.png"),
  zorro: require("../../assets/avatars/zorro.png"),
  colibri: require("../../assets/avatars/colibri.png"),
  pez: require("../../assets/avatars/pez.png"),
  cactus: require("../../assets/avatars/cactus.png"),
  luna: require("../../assets/avatars/luna.png"),
  abeja: require("../../assets/avatars/abeja.png"),
};
