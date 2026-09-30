import React, { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { apiOrigin, type Session } from "../api";
import {
  groupPanels,
  managementLocation,
  managementPanels,
  validManagementPath,
} from "../management";
import { useUpdates } from "./UpdateProvider";
import ManagementView from "./ManagementView";

type Props = {
  session: Session;
  onLogout: () => Promise<void>;
  onSessionEnd: () => void;
  error?: string;
  busy: boolean;
};
export default function AdminWorkspace({
  session,
  onLogout,
  onSessionEnd,
  error,
  busy,
}: Props) {
  const params = useLocalSearchParams<{ workspace?: string; visit?: string }>();
  const target =
    params.workspace && validManagementPath(params.workspace)
      ? params.workspace
      : "/admin/groups";
  const [observed, setObserved] = useState<string | null>(null);
  const location = managementLocation(
    observed || apiOrigin + target,
    apiOrigin,
  );
  const [more, setMore] = useState(false);
  const [logout, setLogout] = useState(false);
  const updates = useUpdates();
  function navigate(path: string) {
    setObserved(apiOrigin + path);
    router.setParams({ workspace: path, visit: String(Date.now()) });
    setMore(false);
  }
  const title = location?.group
    ? "Gestión del grupo"
    : location?.panel === "personal"
      ? "Gestión personal"
      : location?.panel === "receipts"
        ? "Comprobantes"
        : location?.panel === "users"
          ? "Usuarios"
          : "Grupos de ahorro";
  return (
    <View style={s.fill}>
      <View style={s.header}>
        <View style={s.brand}>
          <Ionicons name="shield-checkmark" size={23} color="#008663" />
          <View>
            <Text style={s.brandTitle}>SOMA Admin</Text>
            <Text style={s.subtitle}>{title}</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buscar actualizaciones"
          onPress={updates.check}
          style={s.iconButton}
        >
          <Ionicons name="cloud-download-outline" size={23} color="#52677f" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir menú de gestión"
          onPress={() => setMore(true)}
          style={s.iconButton}
        >
          <Ionicons name="menu-outline" size={26} color="#008663" />
        </Pressable>
      </View>
      {!!location?.group && (
        <View style={s.groupNav}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigate("/admin/groups")}
            style={s.back}
          >
            <Ionicons name="arrow-back" size={17} color="#008663" />
            <Text style={s.backText}>Grupos</Text>
          </Pressable>
          <View style={s.groupTabs}>
            {groupPanels.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: location.tab === item.id }}
                onPress={() =>
                  navigate(`/admin/groups/${location.group}?tab=${item.id}`)
                }
                style={[s.groupTab, location.tab === item.id && s.selectedTab]}
              >
                <Ionicons
                  name={item.icon}
                  size={17}
                  color={location.tab === item.id ? "white" : "#5f7289"}
                />
                <Text style={[s.tabText, location.tab === item.id && s.white]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {!!error && (
        <View style={s.errorBox}>
          <Text accessibilityRole="alert" style={s.dangerText}>
            {error}
          </Text>
        </View>
      )}
      <ManagementView
        session={session}
        target={target}
        requestKey={params.visit || "initial"}
        onNavigate={setObserved}
        onSessionEnd={onSessionEnd}
      />
      <View style={s.bottom}>
        {managementPanels.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: location?.panel === item.id }}
            onPress={() => navigate(item.path)}
            style={s.bottomItem}
          >
            <View
              style={[s.navIcon, location?.panel === item.id && s.navSelected]}
            >
              <Ionicons
                name={item.icon}
                size={23}
                color={location?.panel === item.id ? "#008663" : "#8090a4"}
              />
            </View>
            <Text
              style={[s.navText, location?.panel === item.id && s.activeText]}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Más opciones de gestión"
          onPress={() => setMore(true)}
          style={s.bottomItem}
        >
          <View style={s.navIcon}>
            <Ionicons name="grid-outline" size={22} color="#8090a4" />
          </View>
          <Text style={s.navText}>Más</Text>
        </Pressable>
      </View>
      <Modal
        visible={more || logout}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setMore(false);
          setLogout(false);
        }}
      >
        <View style={s.overlay}>
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <View>
                <Text style={s.eyebrow}>SOMA · ADMINISTRACIÓN</Text>
                <Text style={s.sheetTitle}>
                  {logout ? "Cerrar sesión" : "Tus paneles de gestión"}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cerrar menú"
                onPress={() => {
                  setMore(false);
                  setLogout(false);
                }}
                style={s.iconButton}
              >
                <Ionicons name="close" size={23} color="#62758c" />
              </Pressable>
            </View>
            {logout ? (
              <View style={s.logoutBody}>
                <Text style={s.subtitle}>
                  ¿Quieres cerrar tu sesión en esta aplicación?
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={s.logoutConfirm}
                  onPress={() => {
                    setLogout(false);
                    void onLogout();
                  }}
                >
                  <Text style={s.white}>Cerrar sesión</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setLogout(false)}
                  style={s.cancel}
                >
                  <Text style={s.backText}>Continuar en SOMA</Text>
                </Pressable>
              </View>
            ) : (
              <ScrollView>
                {managementPanels.map((item) => (
                  <MenuItem
                    key={item.id}
                    icon={item.icon}
                    label={
                      item.id === "personal" ? "Gestión personal" : item.label
                    }
                    onPress={() => navigate(item.path)}
                  />
                ))}
                <MenuItem
                  icon="receipt-outline"
                  label="Revisión de comprobantes"
                  onPress={() => navigate("/admin/receipt-review")}
                />
                <MenuItem
                  icon="time-outline"
                  label="Reloj global"
                  onPress={() => navigate("/admin?mobileAction=clock")}
                />
                <MenuItem
                  icon="search-outline"
                  label="Consulta de socios"
                  onPress={() => {
                    setMore(false);
                    router.setParams({
                      mode: "consultas",
                      workspace: undefined,
                    });
                  }}
                />
                <MenuItem
                  icon="log-out-outline"
                  label="Cerrar sesión"
                  onPress={() => {
                    setMore(false);
                    setLogout(true);
                  }}
                  danger
                />
                <Text style={s.version}>SOMA {updates.version}</Text>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
function MenuItem({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={s.menuRow}
    >
      <View style={[s.menuIcon, danger && s.dangerBg]}>
        <Ionicons
          name={icon}
          size={22}
          color={danger ? "#c83e51" : "#008663"}
        />
      </View>
      <Text style={[s.menuText, danger && s.dangerText]}>{label}</Text>
      <Ionicons name="chevron-forward" size={17} color="#9baabd" />
    </Pressable>
  );
}
const s = StyleSheet.create({
  errorBox: { padding: 14, backgroundColor: "#fff0f2" },
  fill: { flex: 1, backgroundColor: "#f8fafc" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "white",
    borderBottomWidth: 1,
    borderColor: "#e8edf3",
  },
  brand: { flex: 1, flexDirection: "row", gap: 10, alignItems: "center" },
  brandTitle: { color: "#172337", fontSize: 18, fontWeight: "800" },
  subtitle: { color: "#6c7e94", fontSize: 12, marginTop: 3 },
  iconButton: { padding: 10 },
  groupNav: {
    backgroundColor: "white",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: "#e8edf3",
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginLeft: 16,
    marginBottom: 8,
    alignSelf: "flex-start",
  },
  backText: { color: "#008663", fontWeight: "700", fontSize: 13 },
  groupTabs: { paddingHorizontal: 12, gap: 6, flexDirection: "row" },
  groupTab: {
    flex: 1,
    paddingHorizontal: 4,
    paddingVertical: 10,
    borderRadius: 13,
    gap: 5,
    alignItems: "center",
    backgroundColor: "#f1f5f9",
  },
  selectedTab: { backgroundColor: "#008663" },
  tabText: { color: "#52677f", fontWeight: "700", fontSize: 11 },
  white: { color: "white", fontWeight: "700" },
  bottom: {
    flexDirection: "row",
    backgroundColor: "white",
    paddingTop: 8,
    paddingBottom: 8,
    borderTopWidth: 1,
    borderColor: "#e3eaf1",
  },
  bottomItem: { flex: 1, alignItems: "center", gap: 4 },
  navIcon: { borderRadius: 13, paddingVertical: 5, paddingHorizontal: 20 },
  navSelected: { backgroundColor: "#e9fbf3" },
  navText: { color: "#8593a5", fontSize: 11, fontWeight: "600" },
  activeText: { color: "#008663", fontWeight: "800" },
  overlay: {
    flex: 1,
    backgroundColor: "#10291f99",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "white",
    maxHeight: "85%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 15,
  },
  eyebrow: {
    color: "#008663",
    letterSpacing: 1.5,
    fontSize: 10,
    fontWeight: "800",
  },
  sheetTitle: {
    color: "#172337",
    fontSize: 21,
    fontWeight: "800",
    marginTop: 7,
  },
  menuRow: {
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  menuIcon: { backgroundColor: "#e9fbf3", padding: 11, borderRadius: 13 },
  menuText: { color: "#33485f", fontSize: 15, fontWeight: "600", flex: 1 },
  dangerBg: { backgroundColor: "#fff0f2" },
  dangerText: { color: "#c83e51" },
  version: {
    color: "#97a6b7",
    textAlign: "center",
    paddingTop: 18,
    fontSize: 12,
  },
  logoutBody: { paddingVertical: 18, gap: 18 },
  logoutConfirm: {
    backgroundColor: "#bc3148",
    padding: 17,
    borderRadius: 14,
    alignItems: "center",
  },
  cancel: { alignItems: "center", padding: 12 },
});
