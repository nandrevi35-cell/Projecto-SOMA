import React from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { apiOrigin } from "../api";
import { activationUrl } from "../webPanel";

export type ActivationViewProps = {
  cedula: string;
  onDone: (cedula: string) => void;
  onClose: () => void;
};

// Native builds resolve ActivationView.native.tsx; the web preview opens the page in the browser.
export default function ActivationView({ cedula, onClose }: ActivationViewProps) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 30, gap: 16, backgroundColor: "#F6F5F0" }}>
      <Text style={{ fontWeight: "800", fontSize: 22, color: "#13251A" }}>Activar o recuperar tu cuenta</Text>
      <Text style={{ color: "#4B5A50", textAlign: "center" }}>
        En el teléfono esta página se abre dentro de la app.
      </Text>
      <Pressable
        accessibilityRole="link"
        onPress={() => void Linking.openURL(activationUrl(apiOrigin, cedula))}
        style={{ padding: 16, backgroundColor: "#1E4D2B", borderRadius: 16 }}
      >
        <Text style={{ color: "#F6F5F0", fontWeight: "800" }}>Abrir en el navegador</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 12 }}>
        <Text style={{ color: "#1E4D2B", fontWeight: "700" }}>Volver al ingreso</Text>
      </Pressable>
    </View>
  );
}
