import React from "react";
import { Linking, Text, View } from "react-native";
import { apiOrigin, type Session } from "../api";
import Tap from "./Tap";
export type ManagementViewProps = {
  session: Session;
  target: string;
  requestKey: string;
  onNavigate: (url: string) => void;
  onSessionEnd: () => void;
  onRootBack?: () => void;
  isKnownLocation?: (url: string) => boolean;
  loadingLabel?: string;
  beforeContentScript?: string;
  userAgentSuffix?: string;
  /** false mientras está escondida detrás de otra pantalla: no atiende Atrás. */
  active?: boolean;
  /** Para cambiar de pantalla sin recargar la página (ver `go`). */
  panelRef?: React.MutableRefObject<ManagementHandle | null>;
};
export type ManagementHandle = { go: (path: string) => void };
// Native builds resolve ManagementView.native.tsx. Web preview never transfers a token to an iframe.
export default function ManagementView({ target }: ManagementViewProps) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: 30,
        gap: 16,
      }}
    >
      <Text style={{ fontWeight: "800", fontSize: 22, color: "#172337" }}>
        Panel de SOMA
      </Text>
      <Text style={{ color: "#63748b", textAlign: "center" }}>
        Este panel se integra en la APK Android. En el navegador puedes abrirlo
        en la web.
      </Text>
      <Tap
        accessibilityRole="link"
        onPress={() => void Linking.openURL(apiOrigin + target)}
        style={{ padding: 16, backgroundColor: "#008663", borderRadius: 14 }}
      >
        <Text style={{ color: "white", fontWeight: "700" }}>Abrir SOMA</Text>
      </Tap>
    </View>
  );
}
