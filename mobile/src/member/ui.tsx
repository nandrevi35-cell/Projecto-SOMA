import React from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { brand, display } from "../brand";
import DotTexture from "../components/DotTexture";
import { moneyParts } from "./format";

// Piezas visuales del panel nativo del socio: el mismo lenguaje que la web (papel, paneles
// blancos redondeados, héroes verde bosque con puntos dorados, cifras en Bricolage).

export function Screen({ children, refreshing, onRefresh }: { children: React.ReactNode; refreshing?: boolean; onRefresh?: () => void }) {
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.content}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[brand.forest]} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

/** Héroe verde de marca. `dots={false}` cuando hay un dibujo a la derecha (frasco, anillo). */
export function Hero({ children, style, dots = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; dots?: boolean }) {
  return (
    <View style={[s.hero, style]}>
      {dots ? <DotTexture /> : null}
      {children}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Eyebrow({ children, light }: { children: React.ReactNode; light?: boolean }) {
  return <Text style={[s.eyebrow, light && { color: brand.gold }]}>{children}</Text>;
}

/** Cifra grande con los centavos pequeños. */
export function BigMoney({ value, light, size = 44 }: { value: number; light?: boolean; size?: number }) {
  const { whole, cents } = moneyParts(value);
  const color = light ? "#FFFFFF" : brand.ink;
  return (
    <Text style={{ fontFamily: display, fontSize: size, color, letterSpacing: -1 }}>
      {whole}
      <Text style={{ fontSize: size * 0.5, color: light ? "rgba(255,255,255,0.7)" : brand.muted }}>{cents}</Text>
    </Text>
  );
}

export function Bar({ pct, color = brand.gold, track = "rgba(255,255,255,0.18)", height = 10 }: { pct: number; color?: string; track?: string; height?: number }) {
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: "hidden" }}>
      <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: "100%", borderRadius: height, backgroundColor: color }} />
    </View>
  );
}

export function Dot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 3, backgroundColor: color }} />;
}

export function Row({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Divider() {
  return <View style={s.divider} />;
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: 28, backgroundColor: "#E9F1EA" }}>
      <Text style={s.emptyTitle}>{title}</Text>
      {text ? <Text style={s.emptyText}>{text}</Text> : null}
    </Card>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: brand.paper },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  hero: { backgroundColor: brand.forest, borderRadius: 26, padding: 20, overflow: "hidden", gap: 6 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 26,
    padding: 18,
    gap: 10,
    shadowColor: brand.forestDeep,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.6, color: brand.muted, textTransform: "uppercase" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  divider: { height: 1, backgroundColor: brand.line },
  title: { fontFamily: display, fontSize: 22, color: brand.ink },
  heroTitle: { fontFamily: display, fontSize: 26, color: "#FFFFFF" },
  heroText: { fontSize: 15, color: "rgba(255,255,255,0.85)", lineHeight: 21 },
  label: { fontSize: 16, color: brand.ink, fontWeight: "600" },
  text: { fontSize: 15, color: brand.muted, lineHeight: 21 },
  small: { fontSize: 13, color: brand.muted },
  amount: { fontFamily: display, fontSize: 18, color: brand.ink, flexShrink: 0, marginLeft: 8 },
  fine: { fontSize: 13, color: "#C2412D", fontWeight: "700" },
  emptyTitle: { fontFamily: display, fontSize: 19, color: brand.forest, textAlign: "center" },
  emptyText: { fontSize: 14, color: brand.muted, textAlign: "center", marginTop: 4 },
});
