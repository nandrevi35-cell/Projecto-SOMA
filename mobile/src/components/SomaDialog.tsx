import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { brand, display } from "../brand";

// Diálogo con el formato de SOMA, en lugar del aviso gris del sistema (Alert.alert): hoja que
// sube desde abajo, título en Bricolage, botones grandes. El último botón «cancel» cierra.

export type SomaDialogAction = { label: string; tone?: "primary" | "danger" | "cancel"; icon?: React.ComponentProps<typeof Ionicons>["name"]; onPress?: () => void };

export type SomaDialogSpec = {
  title: string;
  message?: string;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  tone?: "forest" | "danger";
  actions: SomaDialogAction[];
};

export default function SomaDialog({ spec, onClose }: { spec: SomaDialogSpec | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const danger = spec?.tone === "danger";
  return (
    <Modal visible={!!spec} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={st.overlay}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Cerrar" onPress={onClose} />
        {spec ? (
          <View style={[st.sheet, { paddingBottom: 20 + insets.bottom }]} accessibilityViewIsModal>
            <View style={st.handle} />
            {spec.icon ? (
              <View style={[st.icon, danger && { backgroundColor: "#FBE7E3" }]}>
                <Ionicons name={spec.icon} size={26} color={danger ? "#B4321F" : brand.forest} />
              </View>
            ) : null}
            <Text style={st.title} accessibilityRole="header">
              {spec.title}
            </Text>
            {spec.message ? <Text style={st.message}>{spec.message}</Text> : null}
            <View style={st.actions}>
              {spec.actions.map((action) => {
                const tone = action.tone ?? "primary";
                return (
                  <Pressable
                    key={action.label}
                    accessibilityRole="button"
                    onPress={() => {
                      onClose();
                      action.onPress?.();
                    }}
                    style={({ pressed }) => [st.button, tone === "primary" && st.primary, tone === "danger" && st.danger, tone === "cancel" && st.cancel, pressed && { opacity: 0.75 }]}
                  >
                    {action.icon ? <Ionicons name={action.icon} size={20} color={tone === "cancel" ? brand.forest : tone === "danger" ? "#FFFFFF" : brand.gold} /> : null}
                    <Text style={[st.buttonText, tone === "cancel" && { color: brand.forest }]}>{action.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(19,37,26,0.45)" },
  sheet: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 22, paddingTop: 10, gap: 10 },
  handle: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: "#DDD8CB", marginBottom: 8 },
  icon: { width: 52, height: 52, borderRadius: 18, backgroundColor: brand.goldWash, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: display, fontSize: 24, color: brand.ink },
  message: { fontSize: 16, lineHeight: 23, color: brand.muted },
  actions: { gap: 10, marginTop: 8 },
  button: { minHeight: 54, borderRadius: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  primary: { backgroundColor: brand.forest },
  danger: { backgroundColor: "#B4321F" },
  cancel: { backgroundColor: "#F1EFE7" },
  buttonText: { fontFamily: display, fontSize: 18, color: "#FFFFFF" },
});
