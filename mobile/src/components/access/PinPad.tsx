import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../brand";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * PIN de 6 números con teclado propio, como la app de un banco: no abre el teclado del
 * sistema ni deja copiar o pegar. Al completar los 6 llama a `onComplete`.
 */
export default function PinPad({ value, onChange, onComplete, busy, extraKey, error }: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (pin: string) => void;
  busy?: boolean;
  /** Tecla de abajo a la izquierda (p. ej. volver a pedir la huella). */
  extraKey?: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void };
  error?: boolean;
}) {
  const press = (digit: string) => {
    if (busy || value.length >= 6) return;
    const next = value + digit;
    onChange(next);
    if (next.length === 6) onComplete(next);
  };
  return (
    <View style={p.wrap}>
      <View style={p.dots} accessible accessibilityLabel={`PIN: ${value.length} de 6 números`} accessibilityLiveRegion="polite">
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[p.dot, i < value.length && p.dotOn, error && p.dotError]} />
        ))}
      </View>
      <View style={p.busy}>{busy ? <ActivityIndicator color={brand.forest} /> : null}</View>
      <View style={p.grid}>
        {KEYS.map((digit) => (
          <Key key={digit} label={digit} onPress={() => press(digit)} disabled={busy} />
        ))}
        {extraKey ? (
          <Pressable accessibilityRole="button" accessibilityLabel={extraKey.label} onPress={extraKey.onPress} disabled={busy} style={({ pressed }) => [p.key, p.keyGhost, pressed && p.keyPressed]}>
            <Ionicons name={extraKey.icon} size={28} color={brand.forest} />
          </Pressable>
        ) : (
          <View style={[p.key, p.keyGhost]} />
        )}
        <Key label="0" onPress={() => press("0")} disabled={busy} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Borrar"
          onPress={() => onChange(value.slice(0, -1))}
          onLongPress={() => onChange("")}
          disabled={busy || !value}
          style={({ pressed }) => [p.key, p.keyGhost, pressed && p.keyPressed]}
        >
          <Ionicons name="backspace-outline" size={26} color={value ? brand.ink : brand.line} />
        </Pressable>
      </View>
    </View>
  );
}

function Key({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [p.key, pressed && p.keyPressed]}
    >
      <Text style={p.keyText}>{label}</Text>
    </Pressable>
  );
}

const p = StyleSheet.create({
  wrap: { alignItems: "center", gap: 6 },
  dots: { flexDirection: "row", gap: 14, paddingVertical: 8 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: brand.forest },
  dotOn: { backgroundColor: brand.forest },
  dotError: { borderColor: "#B4321F", backgroundColor: "transparent" },
  busy: { height: 22, justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, maxWidth: 3 * 76 + 2 * 14 },
  key: {
    width: 76, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: brand.paper, borderWidth: 1, borderColor: brand.line,
  },
  keyGhost: { backgroundColor: "transparent", borderColor: "transparent" },
  keyPressed: { backgroundColor: brand.goldWash },
  keyText: { fontFamily: display, fontSize: 28, color: brand.ink },
});
