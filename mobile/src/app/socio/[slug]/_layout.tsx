import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { brand, display } from "../../../brand";
import { MemberGroupSlug } from "../../../member/useMemberGroup";
import Tap from "../../../components/Tap";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
const tabs: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: "index", title: "Inicio", icon: "home-outline", active: "home" },
  { name: "pagos", title: "Pagos", icon: "wallet-outline", active: "wallet" },
  { name: "prestamo", title: "Préstamo", icon: "business-outline", active: "business" },
  { name: "grupo", title: "Grupo", icon: "people-outline", active: "people" },
];

// Un grupo del socio: barra superior verde con «Mis grupos» y cuatro pestañas nativas, una
// pregunta cada una (como el panel web): Inicio, Pagos, Préstamo y Grupo.
export default function GroupLayout() {
  const insets = useSafeAreaInsets();
  const { slug = "" } = useLocalSearchParams<{ slug: string }>();
  return (
    <MemberGroupSlug.Provider value={slug}>
    <View style={{ flex: 1, backgroundColor: brand.paper }}>
      <StatusBar style="light" />
      <View style={[st.top, { paddingTop: insets.top + 6 }]}>
        <Tap
          accessibilityRole="button"
          accessibilityLabel="Volver a mis grupos"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/socio"))}
          style={st.back}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          <Text style={st.backText}>Mis grupos</Text>
        </Tap>
      </View>
      <Tabs
        backBehavior="history"
        screenOptions={({ route }) => {
          const tab = tabs.find((item) => item.name === route.name) ?? tabs[0];
          return {
            headerShown: false,
            title: tab.title,
            tabBarActiveTintColor: brand.forest,
            tabBarInactiveTintColor: "#6B776F",
            tabBarLabelStyle: { fontSize: 13, fontWeight: "700", lineHeight: 17 },
            tabBarStyle: { backgroundColor: "#FFFFFF", borderTopColor: brand.line, height: 72 + insets.bottom, paddingTop: 6, paddingBottom: insets.bottom + 8 },
            tabBarIcon: ({ focused, color }) => (
              <View style={[st.pill, focused && { backgroundColor: brand.goldWash }]}>
                <Ionicons name={focused ? tab.active : tab.icon} size={22} color={color} />
              </View>
            ),
            sceneStyle: { backgroundColor: brand.paper },
          };
        }}
      >
        {tabs.map((tab) => (
          <Tabs.Screen key={tab.name} name={tab.name} />
        ))}
      </Tabs>
    </View>
    </MemberGroupSlug.Provider>
  );
}

const st = StyleSheet.create({
  top: { backgroundColor: brand.forest, paddingHorizontal: 10, paddingBottom: 8 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, alignSelf: "flex-start", paddingRight: 8 },
  backText: { color: "#FFFFFF", fontSize: 17, fontFamily: display },
  pill: { width: 56, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
