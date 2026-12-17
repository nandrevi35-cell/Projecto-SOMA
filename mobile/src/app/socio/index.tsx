import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, type Group } from "../../api";
import { brand, display } from "../../brand";
import { useSession } from "../../sessionContext";
import { type PersonalData } from "../../components/PersonalView";
import { sessionEndMessage } from "../../member/useMemberGroup";
import { OfflineBanner } from "../../member/parts";
import { loadWithCopy } from "../../offline/store";
import { money, weekdayLong } from "../../member/format";
import { Card, Hero, Screen, s as ui } from "../../member/ui";
import { setPersonalCache } from "../../member/personalCache";
import SomaDialog, { type SomaDialogSpec } from "../../components/SomaDialog";

function todayEcuador() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// «Mis grupos»: el saludo, sus finanzas personales (si las tiene) y cada grupo.
export default function MemberHome() {
  const insets = useSafeAreaInsets();
  const { session, signOut, syncVersion } = useSession();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [personal, setPersonal] = useState<PersonalData | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async (manual = false) => {
    if (!session) return;
    if (manual) setRefreshing(true);
    try {
      // Sin internet se usa la última copia guardada en el celular (docs/app-sin-internet.md).
      const [list, own] = await Promise.all([
        loadWithCopy<Group[]>("groups", session, "groups"),
        loadWithCopy<PersonalData | null>("personal", session, "personal-home").catch((err) => {
          if (err instanceof ApiError && err.status === 404) return { data: null, savedAt: null };
          throw err;
        }),
      ]);
      setGroups(list.data);
      setPersonal(own.data);
      setPersonalCache(own.data);
      setSavedAt(list.savedAt ?? own.savedAt);
      setError("");
    } catch (err) {
      const ended = sessionEndMessage(err);
      if (ended) void signOut(ended);
      else setError(err instanceof Error ? err.message : "No se pudo cargar tus grupos.");
    } finally {
      setRefreshing(false);
    }
    // syncVersion: al mandarse lo anotado sin internet, se vuelve a pedir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, signOut, syncVersion]);
  useFocusEffect(useCallback(() => void load(), [load]));
  const first = session?.user.firstName?.trim().split(/\s+/)[0] || "";
  const name = first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "";
  const [dialog, setDialog] = useState<SomaDialogSpec | null>(null);
  function logout() {
    const leave = () => {
      if (session && !session.offline) void api("auth/logout", session, {}).catch(() => undefined);
      void signOut("");
    };
    setDialog({
      icon: "log-out-outline",
      title: "¿Salir de SOMA?",
      message: "Tu cuenta sigue vinculada a este celular: vuelves a entrar como la vinculaste.",
      actions: [
        { label: "Salir", tone: "primary", onPress: leave },
        { label: "Quedarme", tone: "cancel" },
      ],
    });
  }
  return (
    <View style={{ flex: 1, backgroundColor: brand.paper }}>
      <StatusBar style="light" />
      <View style={[st.top, { paddingTop: insets.top + 8 }]}>
        <Text style={st.brandText}>SOMA</Text>
        <Pressable accessibilityRole="button" onPress={logout} style={st.logout} hitSlop={8}>
          <Ionicons name="log-out-outline" size={20} color="#FFFFFF" />
          <Text style={st.logoutText}>Salir</Text>
        </Pressable>
      </View>
      <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
        {savedAt !== null ? <OfflineBanner savedAt={savedAt} /> : null}
        <Hero>
          <Text style={[ui.heroText, { fontSize: 14 }]}>{weekdayLong(todayEcuador())}</Text>
          <Text style={st.hello}>{name ? `Hola, ${name}` : "Hola"}</Text>
          <Text style={ui.heroText}>
            {groups?.length === 1 ? "Estás en 1 grupo." : `Estás en ${groups?.length ?? "…"} grupos.`} Entra a uno para ver lo que debes y lo que ahorraste.
          </Text>
        </Hero>
        {personal ? (
          <Pressable accessibilityRole="button" onPress={() => router.push("/socio/finanzas")} style={({ pressed }) => [st.finance, pressed && { opacity: 0.85 }]}>
            <View style={st.financeIcon}><Ionicons name="wallet" size={26} color="#FFFFFF" /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.financeEyebrow}>Mis finanzas</Text>
              {/* Con grupos vinculados, el total bajo gestión, como el héroe de «Mis finanzas». */}
              <Text style={st.financeMoney}>{money(Number(personal.linked_groups?.length ? personal.summary.balance : personal.summary.personal_balance) || 0)}</Text>
              <Text style={ui.small}>{personal.linked_groups?.length ? "Total bajo gestión, con tus grupos" : "Anota gastos, planes y metas"}</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={brand.forest} />
          </Pressable>
        ) : null}
        {error ? <Text style={st.error}>{error}</Text> : null}
        <Text style={[ui.eyebrow, { marginTop: 4, marginLeft: 4 }]}>Mis grupos</Text>
        {(groups ?? []).map((group, index) => (
          <Pressable key={group.id} accessibilityRole="button" onPress={() => router.push(`/socio/${group.slug}`)} style={({ pressed }) => [pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }]}>
            <Card>
              <View style={[ui.row, { justifyContent: "space-between" }]}>
                <View style={st.groupIcon}><Ionicons name={index % 2 ? "trending-up" : "cash-outline"} size={24} color={brand.gold} /></View>
                <View style={st.cycle}><Text style={st.cycleText}>Ciclo {group.cycleYear}</Text></View>
              </View>
              <Text style={ui.title}>{group.name}</Text>
              <View style={ui.row}>
                <Ionicons name="people-outline" size={18} color={brand.muted} />
                <Text style={ui.text}>{group.memberCount} socios</Text>
              </View>
              <View style={ui.divider} />
              <View style={[ui.row, { justifyContent: "space-between" }]}>
                <Text style={[ui.label, { color: brand.forest, fontWeight: "800" }]}>Entrar al grupo</Text>
                <Ionicons name="chevron-forward" size={20} color={brand.forest} />
              </View>
            </Card>
          </Pressable>
        ))}
        {groups && groups.length === 0 ? <Text style={ui.text}>Todavía no estás en ningún grupo.</Text> : null}
      </Screen>
      <SomaDialog spec={dialog} onClose={() => setDialog(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  top: { backgroundColor: brand.forest, paddingHorizontal: 18, paddingBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brandText: { fontFamily: display, fontSize: 22, color: "#FFFFFF", letterSpacing: 1 },
  logout: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 6 },
  logoutText: { color: "#FFFFFF", fontSize: 16, fontWeight: "600" },
  hello: { fontFamily: display, fontSize: 34, color: "#FFFFFF" },
  finance: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: brand.goldWash, borderRadius: 26, padding: 18 },
  financeIcon: { width: 54, height: 54, borderRadius: 18, backgroundColor: brand.gold, alignItems: "center", justifyContent: "center" },
  financeEyebrow: { fontSize: 15, fontWeight: "700", color: "#7A5B14" },
  financeMoney: { fontFamily: display, fontSize: 26, color: brand.ink },
  groupIcon: { width: 54, height: 54, borderRadius: 18, backgroundColor: brand.forest, alignItems: "center", justifyContent: "center" },
  cycle: { backgroundColor: brand.goldWash, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  cycleText: { color: "#7A5B14", fontWeight: "700", fontSize: 13 },
  error: { color: "#B42318", fontSize: 15, fontWeight: "600" },
});
