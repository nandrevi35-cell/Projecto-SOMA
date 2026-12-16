import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../../api";
import { brand, display } from "../../brand";
import { useSession } from "../../sessionContext";
import { type PersonalData } from "../../components/PersonalView";
import MemberFinanceView from "../../member/MemberFinance";
import { getPersonalCache, setPersonalCache } from "../../member/personalCache";
import { sessionEndMessage } from "../../member/useMemberGroup";
import { Screen } from "../../member/ui";

function todayEcuador() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// «Mis finanzas» (gestión personal), solo lectura por ahora.
export default function MemberFinance() {
  const insets = useSafeAreaInsets();
  const { session, signOut } = useSession();
  const [data, setData] = useState<PersonalData | null>(getPersonalCache());
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async (manual = false) => {
    if (!session) return;
    if (manual) setRefreshing(true);
    try {
      const value = await api<PersonalData>("personal", session);
      setPersonalCache(value);
      setData(value);
    } catch (err) {
      const ended = sessionEndMessage(err);
      if (ended) void signOut(ended);
    } finally {
      setRefreshing(false);
    }
  }, [session, signOut]);
  useFocusEffect(useCallback(() => void load(), [load]));
  return (
    <View style={{ flex: 1, backgroundColor: brand.paper }}>
      <StatusBar style="light" />
      <View style={[st.top, { paddingTop: insets.top + 6 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Volver a mis grupos" onPress={() => router.back()} style={st.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          <Text style={st.backText}>Mis grupos</Text>
        </Pressable>
      </View>
      <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
        {data ? <MemberFinanceView data={data} today={todayEcuador()} /> : <Text style={st.loading}>Cargando…</Text>}
      </Screen>
    </View>
  );
}

const st = StyleSheet.create({
  top: { backgroundColor: brand.forest, paddingHorizontal: 10, paddingBottom: 8 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  backText: { color: "#FFFFFF", fontSize: 17, fontWeight: "600", fontFamily: display },
  loading: { textAlign: "center", color: brand.muted, marginTop: 24 },
});
