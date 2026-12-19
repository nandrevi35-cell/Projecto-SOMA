import React, { useRef, useState } from "react";
import {
  Modal,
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
import ManagementView, { type ManagementHandle } from "./ManagementView";
import { appUserAgent } from "../webPanel";
import AdminGroupsHome from "./AdminGroupsHome";
import NativeCash from "../manage/NativeCash";
import NativeReceipts from "../manage/NativeReceipts";
import { useNativeCash } from "../manage/useNativeCash";
import Tap from "./Tap";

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
  const params = useLocalSearchParams<{ workspace?: string }>();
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
  // Una sola WebView para toda la gestión: se crea al entrar (escondida detrás de la lista nativa
  // de grupos, así la sesión y el JavaScript ya están listos al tocar el primero) y queda viva.
  // Cambiar de pestaña o de grupo navega dentro de esa página en vez de recrearla, que costaba
  // entregar la sesión, recargar la página, el JavaScript y todos los datos del grupo en cada toque.
  const panel = useRef<ManagementHandle | null>(null);
  const [webTarget] = useState(target);
  // Un pago abierto desde los comprobantes vuelve a ellos (Atrás, la X o al registrarlo), no a
  // la Caja del grupo: `payFrom` recuerda de dónde se abrió mientras el panel de pago siga abierto.
  const [payFrom, setPayFrom] = useState<string | null>(null);
  const [ignoreWeb, setIgnoreWeb] = useState<string | null>(null);
  function observeWeb(url: string) {
    if (url === ignoreWeb) return;
    setIgnoreWeb(null);
    // La web quitó `pay` (la X o el pago registrado): de vuelta a donde se abrió. La WebView repite
    // el aviso de esa dirección (inicio y fin de la carga), así que se ignora hasta otra navegación.
    if (payFrom && location?.pay && !managementLocation(url, apiOrigin)?.pay) {
      setPayFrom(null);
      setIgnoreWeb(url);
      setObserved(apiOrigin + payFrom);
      return;
    }
    setObserved(url);
  }
  function navigate(path: string) {
    setPayFrom(null);
    setIgnoreWeb(null);
    setObserved(apiOrigin + path);
    router.setParams({ workspace: path });
    setMore(false);
    // Grupos y comprobantes son nativos: la WebView no necesita cargarlos.
    if (path !== "/admin/groups" && path !== "/admin/receipt-review") panel.current?.go(path);
  }
  const nativeGroups = location?.path === "/admin/groups";
  // La Caja del grupo es nativa (docs/app-nativa.md → «Caja nativa»); registrar un pago abre el
  // panel web de ese socio en la misma WebView y al cerrarlo se vuelve aquí.
  const cash = useNativeCash(location);
  // Los comprobantes de WhatsApp también son nativos (docs/app-nativa.md → «Comprobantes nativos»).
  const nativeReceipts = location?.panel === "receipts";
  const native = nativeGroups || cash.visible || nativeReceipts;
  const backPath = location?.group
    ? (new URL(apiOrigin + location.path).searchParams.has("profile") ? `/admin/groups/${location.group}?tab=overview` : "/admin/groups")
    : location?.path.startsWith("/admin/personal/") ? "/admin/personal" : null;
  const tabs = location?.group ? groupPanels.map(item => ({...item, path: `/admin/groups/${location.group}?tab=${item.id}`})) : managementPanels;
  const activeTab = location?.group ? location.tab : location?.panel;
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
          {backPath ? <Tap accessibilityRole="button" accessibilityLabel="Volver" onPress={() => navigate(backPath)} style={s.iconButton}><Ionicons name="arrow-back" size={24} color="#008663" /></Tap> : <Ionicons name="shield-checkmark" size={23} color="#008663" />}
          <View style={s.brandCopy}>
            <Text style={s.brandTitle} numberOfLines={1}>{title}</Text>
          </View>
        </View>
        <Tap
          accessibilityRole="button"
          accessibilityLabel="Abrir menú de gestión"
          onPress={() => setMore(true)}
          style={s.iconButton}
        >
          <Ionicons name="menu-outline" size={26} color="#008663" />
        </Tap>
      </View>
      {!!error && (
        <View style={s.errorBox}>
          <Text accessibilityRole="alert" style={s.dangerText}>
            {error}
          </Text>
        </View>
      )}
      {nativeGroups ? <AdminGroupsHome session={session} onOpen={navigate} onSessionEnd={onSessionEnd} /> : null}
      {cash.visible && location?.group ? (
        <NativeCash
          session={session}
          slug={location.group}
          refreshKey={cash.refreshKey}
          onPay={(memberId) => navigate(`/admin/groups/${location.group}?tab=pagos&pay=${memberId}`)}
          onSessionEnd={onSessionEnd}
        />
      ) : null}
      {nativeReceipts ? (
        <NativeReceipts
          session={session}
          refreshKey={0}
          onPay={(slug, memberId) => {
            navigate(`/admin/groups/${slug}?tab=pagos&pay=${memberId}`);
            setPayFrom("/admin/receipt-review");
          }}
          onSessionEnd={onSessionEnd}
        />
      ) : null}
      <View style={native ? s.hidden : s.fill}>
        <ManagementView
          session={session}
          target={webTarget}
          requestKey="panel"
          onNavigate={observeWeb}
          onSessionEnd={onSessionEnd}
          onRootBack={() => navigate(location?.pay && payFrom ? payFrom : location?.pay && location.group ? `/admin/groups/${location.group}?tab=pagos` : backPath || "/admin/groups")}
          userAgentSuffix={appUserAgent(updates.version)}
          active={!native}
          panelRef={panel}
        />
      </View>
      <View style={s.bottom}>
        {tabs.map((item) => (
          <Tap
            key={item.id}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: activeTab === item.id }}
            onPress={() => navigate(item.path)}
            style={s.bottomItem}
          >
            <View
              style={[s.navIcon, activeTab === item.id && s.navSelected]}
            >
              <Ionicons
                name={item.icon}
                size={23}
                color={activeTab === item.id ? "#008663" : "#8090a4"}
              />
            </View>
            <Text
              style={[s.navText, activeTab === item.id && s.activeText]}
            >
              {item.label}
            </Text>
          </Tap>
        ))}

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
              <Tap
                accessibilityRole="button"
                accessibilityLabel="Cerrar menú"
                onPress={() => {
                  setMore(false);
                  setLogout(false);
                }}
                style={s.iconButton}
              >
                <Ionicons name="close" size={23} color="#62758c" />
              </Tap>
            </View>
            {logout ? (
              <View style={s.logoutBody}>
                <Text style={s.subtitle}>
                  ¿Quieres cerrar tu sesión en esta aplicación?
                </Text>
                <Tap
                  accessibilityRole="button"
                  disabled={busy}
                  style={s.logoutConfirm}
                  onPress={() => {
                    setLogout(false);
                    void onLogout();
                  }}
                >
                  <Text style={s.white}>Cerrar sesión</Text>
                </Tap>
                <Tap
                  accessibilityRole="button"
                  onPress={() => setLogout(false)}
                  style={s.cancel}
                >
                  <Text style={s.backText}>Continuar en SOMA</Text>
                </Tap>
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
                <MenuItem icon="cloud-download-outline" label="Actualizar aplicación" onPress={() => { setMore(false); void updates.check(); }} />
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
    <Tap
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
    </Tap>
  );
}
const s = StyleSheet.create({
  errorBox: { padding: 14, backgroundColor: "#fff0f2" },
  fill: { flex: 1, backgroundColor: "#f8fafc" },
  hidden: { display: "none" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 5,
    minHeight: 56,
    backgroundColor: "white",
    borderBottomWidth: 1,
    borderColor: "#e8edf3",
  },
  brand: { flex: 1, minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center" },
  brandCopy: { flex: 1, minWidth: 0 },
  brandTitle: { color: "#172337", fontSize: 17, fontWeight: "800" },
  subtitle: { color: "#6c7e94", fontSize: 12, marginTop: 3 },
  iconButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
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
    paddingTop: 5,
    paddingBottom: 5,
    borderTopWidth: 1,
    borderColor: "#e3eaf1",
  },
  bottomItem: { flex: 1, minWidth: 0, minHeight: 53, alignItems: "center", justifyContent: "center", gap: 2 },
  navIcon: { borderRadius: 12, minWidth: 44, minHeight: 27, alignItems: "center", justifyContent: "center" },
  navSelected: { backgroundColor: "#e9fbf3" },
  navText: { color: "#61748b", fontSize: 11, fontWeight: "700", textAlign: "center" },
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
