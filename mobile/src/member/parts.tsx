import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { brand } from "../brand";
import { type MonthState } from "./types";
import { s as ui } from "./ui";

export const STATE_COLOR: Record<MonthState, string> = {
  paid: "#2E7D4F",
  partial: "#C9A24A",
  overdue: "#C2412D",
  upcoming: "#CFC9B8",
  none: "#ECE9DF",
};
export const STATE_LABEL: Record<MonthState, string> = {
  paid: "Al día",
  partial: "Abonado",
  overdue: "Atrasado",
  upcoming: "Por pagar",
  none: "Sin valores",
};

export function Loading({ error, onRetry }: { error?: string; onRetry?: () => void }) {
  return (
    <View style={st.center}>
      {error ? (
        <>
          <Text style={[ui.text, { textAlign: "center" }]}>{error}</Text>
          {onRetry ? (
            <Pressable accessibilityRole="button" onPress={onRetry} style={st.retry}>
              <Text style={st.retryText}>Reintentar</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <ActivityIndicator color={brand.forest} size="large" />
      )}
    </View>
  );
}

export function ErrorBanner({ text }: { text: string }) {
  if (!text) return null;
  return (
    <View style={st.banner}>
      <Text style={st.bannerText}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 14, backgroundColor: brand.paper },
  retry: { backgroundColor: brand.forest, borderRadius: 16, paddingHorizontal: 22, minHeight: 48, justifyContent: "center" },
  retryText: { color: "#FFFFFF", fontWeight: "800", fontSize: 16 },
  banner: { backgroundColor: "#FDECEA", borderRadius: 16, padding: 12 },
  bannerText: { color: "#B42318", fontSize: 14, fontWeight: "600" },
});
