import React from "react";
import { Image, Text, View } from "react-native";
import { brand, display } from "../brand";
import { AVATAR_IMAGES } from "./avatars";

/** El avatar del socio (docs/perfil.md): su dibujo de SOMA o, si no eligió, sus iniciales. */
export function Avatar({ avatar, initials, size }: { avatar: string | null | undefined; initials: string; size: number }) {
  const image = avatar ? AVATAR_IMAGES[avatar] : undefined;
  if (image) return <Image source={image} style={{ width: size, height: size, borderRadius: size / 2 }} accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: brand.gold, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: display, fontSize: size * 0.38, color: brand.forestDeep }}>{initials || "S"}</Text>
    </View>
  );
}
