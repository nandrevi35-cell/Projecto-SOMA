import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, type Group, type Session } from "../api";
import { loadWithCopy, peekCopy } from "../offline/store";

export default function AdminGroupsHome({ session, onOpen, onSessionEnd }: {
  session: Session; onOpen: (path: string) => void; onSessionEnd: () => void;
}) {
  // La última lista vista aparece al instante y se refresca por detrás (offline/store.ts).
  const [groups, setGroups] = useState<Group[]>(() => peekCopy<Group[]>(session.user.id, "admin-groups")?.data ?? []);
  const [search, setSearch] = useState("");
  // Sin copia se ve el indicador de carga (y no «Todavía no tienes grupos») hasta que llegue.
  const [busy, setBusy] = useState(() => !peekCopy<Group[]>(session.user.id, "admin-groups"));
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    loadWithCopy<Group[]>("groups", session, "admin-groups", copy => { if (active) setGroups(current => current.length ? current : copy.data); }).then(result => { if (active) setGroups(result.data); }).catch(error => {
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
    style={s.list}
    contentContainerStyle={s.content}
    keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor="#008663" />}
    ListHeaderComponent={<View style={s.heading}>
      <View style={s.section}>
        <View style={s.sectionCopy}>
          <Text style={s.sectionTitle}>Tus grupos</Text>
          <Text style={s.muted}>{groups.length} {groups.length === 1 ? "grupo disponible" : "grupos disponibles"}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Administrar grupos" onPress={() => onOpen("/admin/groups?view=manage")} style={s.manage}>
          <Ionicons name="settings-outline" size={17} color="#007a5d" />
          <Text style={s.manageText}>Administrar</Text>
        </Pressable>
      </View>
      <View style={s.search}><Ionicons name="search-outline" size={20} color="#62758c" /><TextInput accessibilityLabel="Buscar grupo" placeholder="Buscar por nombre" placeholderTextColor="#62758c" value={search} onChangeText={setSearch} style={s.input} autoCorrect={false} returnKeyType="search" /></View>
      {!!error && <View accessibilityRole="alert" style={s.error}><Text style={s.errorText}>{error}</Text><Pressable accessibilityRole="button" onPress={refresh} style={s.manage}><Text style={s.manageText}>Reintentar</Text></Pressable></View>}
    </View>}
    ListEmptyComponent={busy ? <ActivityIndicator color="#008663" style={s.loading} /> : !error ? <View style={s.empty}><Ionicons name="wallet-outline" size={34} color="#008663" /><Text style={s.sectionTitle}>{search ? "Sin coincidencias" : "Todavía no tienes grupos"}</Text><Text style={s.muted}>{search ? "Prueba con otro nombre." : "Crea tu primer grupo desde Administrar."}</Text></View> : null}
    renderItem={({item}) => <Pressable accessibilityRole="button" accessibilityLabel={`Abrir ${item.name}`} onPress={() => onOpen(`/admin/groups/${item.slug}?tab=overview`)} style={({pressed}) => [s.card, pressed && s.pressed]}>
      <View style={s.symbol}><Ionicons name="wallet-outline" size={22} color="#008663" /></View>
      <View style={s.cardCopy}>
        <Text style={s.groupTitle}>{item.name}</Text>
        <Text style={s.muted}>Ciclo {item.cycleYear} · {item.memberCount} {item.memberCount === 1 ? "miembro" : "miembros"}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#8799a8" />
    </Pressable>}
  />;
}
const s = StyleSheet.create({
  list: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 24, gap: 10 },
  heading: { gap: 16, marginBottom: 4 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "white", borderWidth: 1, borderColor: "#dce6e3", borderRadius: 15, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, color: "#172337", paddingVertical: 10 },
  section: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  sectionCopy: { flex: 1, minWidth: 0, gap: 3 },
  sectionTitle: { fontSize: 19, fontWeight: "800", color: "#172337" },
  manage: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 9 },
  manageText: { fontSize: 14, fontWeight: "700", color: "#007a5d" },
  card: { backgroundColor: "white", borderRadius: 18, borderWidth: 1, borderColor: "#dce6e3", padding: 15, minHeight: 78, flexDirection: "row", alignItems: "center", gap: 12 },
  pressed: { backgroundColor: "#edf9f4" },
  symbol: { backgroundColor: "#e8f8f0", padding: 11, borderRadius: 14 },
  cardCopy: { flex: 1, minWidth: 0, gap: 4 },
  groupTitle: { color: "#172337", fontSize: 16, fontWeight: "800", lineHeight: 22 },
  muted: { color: "#62758c", fontSize: 13, lineHeight: 18 },
  empty: { alignItems: "center", gap: 12, padding: 26 },
  loading: { marginTop: 26 },
  error: { padding: 16, borderRadius: 16, backgroundColor: "#fff1f2" }, errorText: { color: "#a32c44", fontSize: 14 },
});
