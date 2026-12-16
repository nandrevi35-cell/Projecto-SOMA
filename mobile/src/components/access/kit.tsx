import React from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../brand";
import DotTexture from "../DotTexture";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/**
 * Marco de las pantallas de acceso (docs/vincular-cuenta.md): encabezado verde de la marca y
 * una tarjeta blanca que lo monta, igual que el ingreso. Con `icon` el encabezado lleva un
 * símbolo y un título; sin él, el logo y «SOMA».
 */
export function AccessShell({ icon, avatar, title, subtitle, onBack, backLabel = "Volver", footer, children }: {
  icon?: IconName;
  avatar?: string;
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <KeyboardAvoidingView style={k.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={k.scroll} keyboardShouldPersistTaps="handled">
        <View style={k.hero}>
          <DotTexture corners={onBack ? "right" : "both"} />
          {onBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} style={k.back} hitSlop={8}>
              <Ionicons name="chevron-back" size={22} color={brand.paper} />
              <Text style={k.backText}>{backLabel}</Text>
            </Pressable>
          ) : null}
          {avatar ? (
            <View style={k.avatarBig}><Text style={k.avatarBigText}>{avatar}</Text></View>
          ) : icon ? (
            <View style={k.heroIcon}><Ionicons name={icon} size={30} color={brand.gold} /></View>
          ) : (
            <>
              <Image source={require("../../../assets/soma.png")} style={k.logo} accessibilityIgnoresInvertColors />
              <Text style={k.wordmark}>SOMA</Text>
            </>
          )}
          {title ? <Text style={k.heroTitle} accessibilityRole="header">{title}</Text> : <Text style={k.tagline}>Tu caja de ahorro, en tu bolsillo.</Text>}
          {subtitle ? <Text style={k.heroText}>{subtitle}</Text> : null}
        </View>
        <View style={k.card}>{children}</View>
        {footer}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function PrimaryButton({ label, onPress, disabled, busy, icon = "arrow-forward" }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName | null;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [k.button, (off || pressed) && { opacity: 0.6 }]}
    >
      {busy ? <ActivityIndicator color={brand.paper} /> : <Text style={k.buttonText}>{label}</Text>}
      {!busy && icon ? <Ionicons name={icon} size={20} color={brand.gold} /> : null}
    </Pressable>
  );
}

export function LinkButton({ label, onPress, icon, tone = "forest" }: { label: string; onPress: () => void; icon?: IconName; tone?: "forest" | "muted" | "danger" }) {
  const color = tone === "danger" ? "#B4321F" : tone === "muted" ? brand.muted : brand.forest;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [k.link, pressed && { opacity: 0.6 }]}>
      {icon ? <Ionicons name={icon} size={18} color={color} /> : null}
      <Text style={[k.linkText, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function ErrorText({ text }: { text: string }) {
  if (!text) return null;
  return (
    <View style={k.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={18} color="#B4321F" />
      <Text style={k.errorText}>{text}</Text>
    </View>
  );
}

export function Notice({ text }: { text: string }) {
  if (!text) return null;
  return (
    <View style={k.notice} accessibilityLiveRegion="polite">
      <Ionicons name="information-circle" size={18} color={brand.forest} />
      <Text style={k.noticeText}>{text}</Text>
    </View>
  );
}

/** Una opción grande con ícono (elegir huella o PIN, elegir cuenta). */
export function OptionRow({ icon, avatar, title, text, onPress, badge, style }: {
  icon?: IconName;
  avatar?: string;
  title: string;
  text?: string;
  onPress: () => void;
  badge?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, text].filter(Boolean).join(". ")}
      onPress={onPress}
      style={({ pressed }) => [k.option, pressed && { backgroundColor: brand.goldWash }, style]}
    >
      {avatar ? (
        <View style={k.avatar}><Text style={k.avatarText}>{avatar}</Text></View>
      ) : (
        <View style={k.optionIcon}><Ionicons name={icon || "ellipse"} size={24} color={brand.forest} /></View>
      )}
      <View style={k.fill}>
        <Text style={k.optionTitle}>{title}</Text>
        {text ? <Text style={k.optionText}>{text}</Text> : null}
        {badge ? <Text style={k.badge}>{badge}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={20} color={brand.muted} />
    </Pressable>
  );
}

export const footerStyle = StyleSheet.create({
  footer: { alignItems: "center", paddingVertical: 16, minHeight: 44 },
  footerText: { color: brand.muted, fontSize: 13 },
});

export const k = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1, backgroundColor: brand.paper, paddingBottom: 18 },
  hero: {
    backgroundColor: brand.forest,
    alignItems: "center",
    paddingTop: 36,
    paddingBottom: 64,
    paddingHorizontal: 28,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    overflow: "hidden",
  },
  back: { position: "absolute", top: 14, left: 12, flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingRight: 8, zIndex: 2 },
  backText: { color: brand.paper, fontSize: 16, fontWeight: "700" },
  logo: { width: 68, height: 68, borderRadius: 20, borderWidth: 2, borderColor: "rgba(201,162,74,0.55)" },
  wordmark: { fontFamily: display, color: brand.paper, fontSize: 44, letterSpacing: 4, marginTop: 12 },
  tagline: { color: brand.goldSoft, fontSize: 16, marginTop: 4, textAlign: "center" },
  heroIcon: {
    width: 64, height: 64, borderRadius: 22, marginTop: 18, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(201,162,74,0.16)", borderWidth: 1.5, borderColor: "rgba(201,162,74,0.55)",
  },
  avatarBig: {
    width: 76, height: 76, borderRadius: 38, marginTop: 18, alignItems: "center", justifyContent: "center",
    backgroundColor: brand.forestDeep, borderWidth: 2, borderColor: brand.gold,
  },
  avatarBigText: { fontFamily: display, color: brand.gold, fontSize: 28 },
  heroTitle: { fontFamily: display, color: brand.paper, fontSize: 30, marginTop: 14, textAlign: "center" },
  heroText: { color: brand.goldSoft, fontSize: 16, lineHeight: 23, marginTop: 6, textAlign: "center" },
  card: {
    backgroundColor: "#fff",
    borderRadius: 26,
    marginTop: -38,
    padding: 22,
    gap: 10,
    maxWidth: 480,
    width: "92%",
    alignSelf: "center",
    shadowColor: "#13251A",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  title: { fontFamily: display, color: brand.ink, fontSize: 26 },
  muted: { color: brand.muted, fontSize: 15, lineHeight: 22 },
  button: {
    marginTop: 8, minHeight: 54, borderRadius: 18, backgroundColor: brand.forest,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 16,
  },
  buttonText: { fontFamily: display, color: brand.paper, fontSize: 18 },
  link: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, paddingHorizontal: 8 },
  linkText: { fontSize: 15, fontWeight: "700" },
  error: { flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: "#FBEAE6", borderRadius: 14, padding: 12 },
  errorText: { flex: 1, color: "#8E2A1A", fontSize: 14, lineHeight: 20 },
  notice: { flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: brand.goldWash, borderRadius: 14, padding: 12 },
  noticeText: { flex: 1, color: brand.ink, fontSize: 14, lineHeight: 20 },
  option: {
    flexDirection: "row", alignItems: "center", gap: 14, minHeight: 72, borderRadius: 18,
    borderWidth: 1, borderColor: brand.line, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: "#fff",
  },
  optionIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: brand.goldWash, alignItems: "center", justifyContent: "center" },
  optionTitle: { color: brand.ink, fontSize: 16, fontWeight: "800" },
  optionText: { color: brand.muted, fontSize: 14, lineHeight: 19, marginTop: 2 },
  badge: { color: brand.forest, fontSize: 13, fontWeight: "700", marginTop: 4 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: brand.forest, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: display, color: brand.gold, fontSize: 17 },
});
