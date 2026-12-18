import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiOrigin } from "../../../api";
import { groupPanels, managementLocation } from "../../../management";
import ManagementView, { type ManagementHandle } from "../../../components/ManagementView";
import { appUserAgent } from "../../../webPanel";
import { useUpdates } from "../../../components/UpdateProvider";
import { useSession } from "../../../sessionContext";

// Administrador de UN grupo (docs/admin-de-grupo.md): un socio marcado «Admin» abre aquí el panel
// web de ese grupo con su propia sesión. Qué puede hacer lo decide el backend (y la web esconde lo
// demás: configuración y reloj en solo lectura); la app solo pone las cuatro pestañas y el «volver».
// Igual que la gestión principal, es UNA WebView viva y las pestañas navegan dentro de ella.
export default function GroupAdminScreen() {
  const insets = useSafeAreaInsets();
  const { session, signOut } = useSession();
  const updates = useUpdates();
  const { slug, name } = useLocalSearchParams<{ slug: string; name?: string }>();
  const safeSlug = /^[a-zA-Z0-9-]{1,120}$/.test(slug ?? "") ? slug : "";
  const [target] = useState(`/admin/groups/${safeSlug}?tab=overview`);
  const [observed, setObserved] = useState(apiOrigin + target);
  const panel = useRef<ManagementHandle | null>(null);
  const location = managementLocation(observed, apiOrigin);
  // Solo su grupo: cualquier otra pantalla de gestión no cuenta como conocida.
  const ownGroup = (url: string) => managementLocation(url, apiOrigin)?.group === safeSlug;
  const back = () => (router.canGoBack() ? router.back() : router.replace("/socio"));

  if (!session || !safeSlug) return null;
  if (session.offline)
    return (
      <View style={[st.fill, st.center, { paddingTop: insets.top }]}>
        <Text style={st.offline}>Administrar el grupo necesita internet.</Text>
        <Pressable accessibilityRole="button" onPress={back} style={st.retry}><Text style={st.retryText}>Volver</Text></Pressable>
      </View>
    );
  function go(tab: string) {
    const path = `/admin/groups/${safeSlug}?tab=${tab}`;
    setObserved(apiOrigin + path);
    panel.current?.go(path);
  }
  return (
    <View style={st.fill}>
      <StatusBar style="dark" />
      <View style={[st.header, { paddingTop: insets.top, minHeight: 64 + insets.top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Volver a mi panel" onPress={back} style={st.iconButton} hitSlop={6}>
          <Ionicons name="arrow-back" size={24} color="#008663" />
        </Pressable>
        <View style={st.titleBox}>
          <Text style={st.eyebrow}>ADMINISTRAS ESTE GRUPO</Text>
          <Text style={st.title} numberOfLines={1}>{name || "Gestión del grupo"}</Text>
        </View>
      </View>
      <View style={st.fill}>
        <ManagementView
          session={session}
          target={target}
          requestKey={`group-admin-${safeSlug}`}
          onNavigate={setObserved}
          onSessionEnd={() => void signOut("Vuelve a ingresar.")}
          onRootBack={back}
          isKnownLocation={ownGroup}
          userAgentSuffix={appUserAgent(updates.version)}
          panelRef={panel}
        />
      </View>
      <View style={[st.bottom, { paddingBottom: 5 + insets.bottom }]}>
        {groupPanels.map((item) => {
          const selected = location?.tab === item.id;
          return (
            <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected }} onPress={() => go(item.id)} style={st.bottomItem}>
              <View style={[st.navIcon, selected && st.navSelected]}>
                <Ionicons name={item.icon} size={22} color={selected ? "#008663" : "#61748b"} />
              </View>
              <Text style={[st.navText, selected && st.activeText]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#f6f8fb" },
  center: { alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  offline: { fontSize: 17, color: "#172337", fontWeight: "700", textAlign: "center" },
  retry: { backgroundColor: "#1E4D2B", borderRadius: 14, paddingHorizontal: 22, paddingVertical: 13 },
  retryText: { color: "white", fontWeight: "800", fontSize: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "white", paddingHorizontal: 8, minHeight: 64, borderBottomWidth: 1, borderColor: "#e3eaf1" },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  titleBox: { flex: 1, minWidth: 0 },
  eyebrow: { color: "#008663", letterSpacing: 1.2, fontSize: 11, fontWeight: "800" },
  title: { color: "#172337", fontSize: 19, fontWeight: "800" },
  bottom: { flexDirection: "row", backgroundColor: "white", paddingTop: 5, borderTopWidth: 1, borderColor: "#e3eaf1" },
  bottomItem: { flex: 1, minWidth: 0, minHeight: 53, alignItems: "center", justifyContent: "center", gap: 2 },
  navIcon: { borderRadius: 12, minWidth: 44, minHeight: 27, alignItems: "center", justifyContent: "center" },
  navSelected: { backgroundColor: "#e9fbf3" },
  navText: { color: "#61748b", fontSize: 11, fontWeight: "700", textAlign: "center" },
  activeText: { color: "#008663", fontWeight: "800" },
});
