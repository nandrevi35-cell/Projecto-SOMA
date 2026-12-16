import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../brand";
import { passwordChecks, passwordReady } from "../passwordRules";
import { NO_AUTOFILL } from "./access/noAutofill";

// Nuevo acceso (docs/activacion-de-cuentas.md, dic 2026): la primera vez —o después de que la
// administración la restablece— la contraseña es la cédula. El login responde
// ACTIVATION_REQUIRED y aquí el socio crea la suya; luego la app entra sola.
export default function CreatePasswordScreen({ cedula, busy, error, onSubmit, onCancel, submitLabel = "Guardar y entrar", cancelLabel = "Volver al ingreso" }: {
  cedula: string;
  busy: boolean;
  error: string;
  onSubmit: (newPassword: string) => void;
  onCancel: () => void;
  submitLabel?: string;
  cancelLabel?: string;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const checks = passwordChecks(password, confirm, cedula);
  const ready = passwordReady(password, confirm, cedula);
  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.hero}>
          <View style={s.icon}><Ionicons name="shield-checkmark" size={30} color={brand.gold} /></View>
          <Text style={s.heroTitle}>Crea tu contraseña</Text>
          <Text style={s.heroText}>Entraste con tu cédula. Por seguridad, elige ahora una contraseña que solo tú sepas.</Text>
        </View>
        <View style={s.card}>
          {(["Contraseña nueva", "Repítela"] as const).map((label, index) => (
            <View key={label} style={{ gap: 8 }}>
              <Text style={s.label}>{label}</Text>
              <View style={s.inputRow}>
                <TextInput
                  style={s.input}
                  value={index === 0 ? password : confirm}
                  onChangeText={index === 0 ? setPassword : setConfirm}
                  secureTextEntry={!show}
                  autoCapitalize="none"
                  autoCorrect={false}
                  {...NO_AUTOFILL}
                  placeholder={index === 0 ? "Mínimo 8 caracteres" : "Escríbela otra vez"}
                  placeholderTextColor="#8C978F"
                  returnKeyType={index === 0 ? "next" : "done"}
                  onSubmitEditing={() => index === 1 && ready && !busy && onSubmit(password)}
                />
                {index === 0 ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={show ? "Ocultar contraseña" : "Mostrar contraseña"} onPress={() => setShow(!show)} style={s.eye}>
                    <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={22} color={brand.muted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
          <View style={{ gap: 6 }} accessibilityLabel="Requisitos de la contraseña">
            {checks.map((check) => (
              <View key={check.id} style={s.check}>
                <Ionicons name={check.ok ? "checkmark-circle" : "ellipse-outline"} size={18} color={check.ok ? "#2E7D4F" : "#8C978F"} />
                <Text style={[s.checkText, check.ok && { color: "#2E7D4F" }]}>{check.label}</Text>
              </View>
            ))}
          </View>
          {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={!ready || busy}
            onPress={() => onSubmit(password)}
            style={({ pressed }) => [s.button, (!ready || busy) && { opacity: 0.55 }, pressed && { opacity: 0.85 }]}
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.buttonText}>{submitLabel}</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onCancel} style={s.cancel}>
            <Text style={s.cancelText}>{cancelLabel}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: brand.paper },
  content: { flexGrow: 1, paddingBottom: 24 },
  hero: { backgroundColor: brand.forest, paddingHorizontal: 24, paddingTop: 36, paddingBottom: 56, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, gap: 10 },
  icon: { width: 56, height: 56, borderRadius: 18, borderWidth: 1.5, borderColor: brand.gold, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  heroTitle: { fontFamily: display, fontSize: 30, color: "#FFFFFF" },
  heroText: { fontSize: 16, lineHeight: 23, color: "rgba(255,255,255,0.85)" },
  card: { marginTop: -32, marginHorizontal: 16, backgroundColor: "#FFFFFF", borderRadius: 26, padding: 22, gap: 16, elevation: 3, shadowColor: brand.forestDeep, shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  label: { fontSize: 15, fontWeight: "700", color: brand.ink },
  inputRow: { flexDirection: "row", alignItems: "center", backgroundColor: "#F4F3EE", borderRadius: 18, borderWidth: 1, borderColor: brand.line },
  input: { flex: 1, minHeight: 54, paddingHorizontal: 16, fontSize: 17, color: brand.ink },
  eye: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  check: { flexDirection: "row", alignItems: "center", gap: 8 },
  checkText: { fontSize: 14, color: brand.muted },
  error: { color: "#B42318", fontSize: 14, fontWeight: "600" },
  button: { minHeight: 56, borderRadius: 18, backgroundColor: brand.forest, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: display, fontSize: 19, color: "#FFFFFF" },
  cancel: { alignItems: "center", paddingVertical: 8, minHeight: 44, justifyContent: "center" },
  cancelText: { fontSize: 15, fontWeight: "700", color: brand.forest },
});
