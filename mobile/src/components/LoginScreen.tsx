import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../brand";

type Props = {
  identifier: string;
  onIdentifier: (value: string) => void;
  password: string;
  onPassword: (value: string) => void;
  busy: boolean;
  error: string;
  notice: string;
  version: string;
  onLogin: () => void;
  onCheckUpdates: () => void;
};

// Fixed gold dot texture of the brand heroes (same idea as the web's forest heroes).
const dots = Array.from({ length: 42 }, (_, i) => ({ left: (i % 7) * 58 + (Math.floor(i / 7) % 2) * 29, top: Math.floor(i / 7) * 34 }));

export default function LoginScreen(props: Props) {
  const [showPassword, setShowPassword] = useState(false);
  const ready = !props.busy && !!props.identifier.trim() && !!props.password;
  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.hero}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {dots.map((dot, i) => (
              <View key={i} style={[s.dot, { left: dot.left, top: dot.top + 12 }]} />
            ))}
          </View>
          <Image source={require("../../assets/soma.png")} style={s.logo} accessibilityIgnoresInvertColors />
          <Text style={s.wordmark}>SOMA</Text>
          <Text style={s.tagline}>Tu caja de ahorro, en tu bolsillo.</Text>
        </View>
        <View style={s.card}>
          <Text style={s.title}>Hola de nuevo</Text>
          <Text style={s.muted}>Entra con tu cédula y tu contraseña.</Text>
          {!!props.notice && (
            <View style={s.notice}>
              <Ionicons name="checkmark-circle" size={20} color={brand.forest} />
              <Text style={[s.noticeText, s.fill]}>{props.notice}</Text>
            </View>
          )}
          <Text style={s.label}>Cédula</Text>
          <TextInput
            accessibilityLabel="Cédula o usuario"
            value={props.identifier}
            onChangeText={props.onIdentifier}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            keyboardType="default"
            style={s.input}
            placeholder="Tu número de cédula"
            placeholderTextColor="#8A968E"
          />
          <Text style={s.label}>Contraseña</Text>
          <View style={s.passwordRow}>
            <TextInput
              accessibilityLabel="Contraseña"
              value={props.password}
              onChangeText={props.onPassword}
              secureTextEntry={!showPassword}
              autoComplete="current-password"
              autoCapitalize="none"
              style={[s.input, s.fill, s.bare]}
              placeholder="Tu contraseña"
              placeholderTextColor="#8A968E"
              onSubmitEditing={() => { if (ready) props.onLogin(); }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              onPress={() => setShowPassword(!showPassword)}
              style={s.eye}
            >
              <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={brand.muted} />
            </Pressable>
          </View>
          {!!props.error && <Text accessibilityRole="alert" style={s.error}>{props.error}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Entrar"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={props.onLogin}
            style={({ pressed }) => [s.button, (!ready || pressed) && { opacity: 0.6 }]}
          >
            {props.busy ? <ActivityIndicator color={brand.paper} /> : <Text style={s.buttonText}>Entrar</Text>}
            {!props.busy && <Ionicons name="arrow-forward" size={20} color={brand.gold} />}
          </Pressable>
          {/* Nuevo acceso (dic 2026): sin códigos por WhatsApp; la primera vez se entra con la cédula. */}
          <View style={s.activate}>
            <Text style={s.activateText}>
              ¿Primera vez en SOMA? Entra con tu <Text style={s.activateStrong}>cédula</Text> como usuario y como contraseña.
            </Text>
            <Text style={s.activateText}>¿Olvidaste tu contraseña? Pídele a la administración que la restablezca.</Text>
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={props.onCheckUpdates} style={s.footer}>
          <Text style={s.footerText}>Versión {props.version} · Buscar actualizaciones</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1, backgroundColor: brand.paper, paddingBottom: 18 },
  hero: {
    backgroundColor: brand.forest,
    alignItems: "center",
    paddingTop: 40,
    paddingBottom: 64,
    paddingHorizontal: 24,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    overflow: "hidden",
  },
  dot: { position: "absolute", width: 4, height: 4, borderRadius: 2, backgroundColor: brand.gold, opacity: 0.22 },
  logo: { width: 68, height: 68, borderRadius: 20, borderWidth: 2, borderColor: "rgba(201,162,74,0.55)" },
  wordmark: { fontFamily: display, color: brand.paper, fontSize: 44, letterSpacing: 4, marginTop: 12 },
  tagline: { color: brand.goldSoft, fontSize: 16, marginTop: 4, textAlign: "center" },
  card: {
    backgroundColor: "#fff",
    borderRadius: 26,
    marginTop: -38,
    marginHorizontal: 16,
    padding: 22,
    gap: 6,
    maxWidth: 480,
    width: "92%",
    alignSelf: "center",
    shadowColor: "#13251A",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  title: { fontFamily: display, color: brand.ink, fontSize: 28 },
  muted: { color: brand.muted, fontSize: 15, lineHeight: 21, marginBottom: 4 },
  notice: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: brand.goldWash, borderRadius: 16, padding: 12, marginTop: 6 },
  noticeText: { color: brand.ink, fontSize: 14, lineHeight: 20 },
  label: { color: brand.ink, fontSize: 14, fontWeight: "700", marginTop: 12 },
  input: {
    borderWidth: 1,
    borderColor: brand.line,
    borderRadius: 16,
    backgroundColor: brand.paper,
    minHeight: 52,
    paddingHorizontal: 14,
    fontSize: 16,
    color: brand.ink,
  },
  passwordRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: brand.line, borderRadius: 16, backgroundColor: brand.paper },
  bare: { borderWidth: 0 },
  eye: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  error: { color: "#B4321F", fontSize: 14, lineHeight: 20, marginTop: 8 },
  button: {
    marginTop: 16,
    minHeight: 54,
    borderRadius: 18,
    backgroundColor: brand.forest,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  buttonText: { fontFamily: display, color: brand.paper, fontSize: 18 },
  activate: { alignItems: "center", paddingTop: 16, paddingBottom: 4, gap: 8 },
  activateText: { color: brand.muted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  activateStrong: { color: brand.forest, fontWeight: "800" },
  footer: { alignItems: "center", paddingVertical: 16, minHeight: 44 },
  footerText: { color: brand.muted, fontSize: 13 },
});
