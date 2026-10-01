import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, type Group, type Session } from "../api";

export default function AdminGroupsHome({ session, onOpen, onSessionEnd }: {
  session: Session; onOpen: (path: string) => void; onSessionEnd: () => void;
}) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api<Group[]>("groups", session).then(data => { if (active) setGroups(data); }).catch(error => {
      if (!active) return;
      if (error instanceof ApiError && error.status === 401) onSessionEnd();
      else setError("No se pudieron cargar tus grupos. Inténtalo de nuevo.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [session, revision, onSessionEnd]);
  const refresh = useCallback(() => { setBusy(true); setError(""); setRevision(value => value + 1); }, []);
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visible = groups.filter(group => normalize(group.name).includes(normalize(search.trim())));
  return <FlatList
    data={visible}
    keyExtractor={group => group.id}
    contentContainerStyle={s.content}
    keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor="#008663" />}
    ListHeaderComponent={<View style={s.heading}>
      <View style={s.hero}>
        <Text style={s.overline}>TU ESPACIO DE GESTIÓN</Text>
        <Text style={s.title}>Grupos de ahorro</Text>
        <Text style={s.heroText}>{groups.length} {groups.length === 1 ? "grupo disponible" : "grupos disponibles"}</Text>
      </View>
      <View style={s.search}><Ionicons name="search-outline" size={21} color="#62758c" /><TextInput accessibilityLabel="Buscar grupo" placeholder="Buscar grupo" placeholderTextColor="#62758c" value={search} onChangeText={setSearch} style={s.input} autoCorrect={false} /></View>
      <View style={s.section}><Text style={s.sectionTitle}>Tus grupos</Text><Pressable accessibilityRole="button" accessibilityLabel="Administrar grupos" onPress={() => onOpen("/admin/groups?view=manage")} style={s.manage}><Ionicons name="add" size={20} color="#008663" /><Text style={s.manageText}>Administrar</Text></Pressable></View>
      {!!error && <View accessibilityRole="alert" style={s.error}><Text style={s.errorText}>{error}</Text><Pressable accessibilityRole="button" onPress={refresh} style={s.manage}><Text style={s.manageText}>Reintentar</Text></Pressable></View>}
    </View>}
    ListEmptyComponent={busy ? <ActivityIndicator color="#008663" style={{padding: 30}} /> : !error ? <View style={s.empty}><Ionicons name="wallet-outline" size={36} color="#008663" /><Text style={s.sectionTitle}>{search ? "Sin coincidencias" : "Todavía no tienes grupos"}</Text><Text style={s.muted}>{search ? "Prueba con otro nombre." : "Crea tu primer grupo desde Administrar."}</Text></View> : null}
    renderItem={({item}) => <Pressable accessibilityRole="button" accessibilityLabel={`Abrir ${item.name}`} onPress={() => onOpen(`/admin/groups/${item.slug}?tab=overview`)} style={({pressed}) => [s.card, pressed && s.pressed]}>
      <View style={s.cardTop}><View style={s.symbol}><Ionicons name="wallet-outline" size={24} color="#008663" /></View><Text style={s.cycle}>Ciclo {item.cycleYear}</Text><Ionicons name="chevron-forward" size={20} color="#62758c" /></View>
      <Text style={s.groupTitle}>{item.name}</Text>
      <View style={s.cardBottom}><Text style={s.muted}>{item.memberCount} {item.memberCount === 1 ? "miembro" : "miembros"}</Text><Text style={s.manageText}>Abrir grupo</Text></View>
    </Pressable>}
  />;
}
const s = StyleSheet.create({
  content: { padding: 18, paddingBottom: 28, gap: 12 }, heading: { gap: 16 },
  hero: { backgroundColor: "#096b56", borderRadius: 24, padding: 24, gap: 10 },
  overline: { color: "#baf5df", fontSize: 11, letterSpacing: 1.3, fontWeight: "700" },
  title: { color: "white", fontSize: 28, fontWeight: "800" }, heroText: { color: "#d8f9ec", fontSize: 15 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "white", borderWidth: 1, borderColor: "#dce6e3", borderRadius: 16, paddingHorizontal: 16 },
  input: { flex: 1, minHeight: 52, fontSize: 16, color: "#172337" },
  section: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sectionTitle: { fontSize: 18, fontWeight: "800", color: "#172337" },
  manage: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 8 },
  manageText: { fontSize: 14, fontWeight: "700", color: "#007a5d" },
  card: { backgroundColor: "white", borderRadius: 22, borderWidth: 1, borderColor: "#dce6e3", padding: 20, gap: 16 },
  pressed: { backgroundColor: "#edf9f4" }, cardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  symbol: { backgroundColor: "#e8f8f0", padding: 12, borderRadius: 15 }, cycle: { flex: 1, color: "#62758c", fontSize: 14 },
  groupTitle: { color: "#172337", fontSize: 20, fontWeight: "800", lineHeight: 28 },
  cardBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#edf2ef", paddingTop: 16 },
  muted: { color: "#62758c", fontSize: 14 }, empty: { alignItems: "center", gap: 16, padding: 30 },
  error: { padding: 16, borderRadius: 16, backgroundColor: "#fff1f2" }, errorText: { color: "#a32c44", fontSize: 14 },
});
