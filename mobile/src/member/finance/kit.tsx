import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { brand, display } from "../../brand";
import { longDay, monthLong } from "../format";
import { monthGrid, shiftMonth } from "./input";

// Piezas de los formularios de «Mis finanzas»: hoja que sube desde abajo, campos grandes
// (≥ 48 dp, letra 17) y un calendario propio para no sumar dependencias nativas.

export function Sheet({ visible, title, subtitle, busy, onClose, children }: { visible: boolean; title: string; subtitle?: string; busy?: boolean; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView style={k.fill} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable style={k.backdrop} onPress={close} accessibilityLabel="Cerrar" accessibilityRole="button" />
        <View style={[k.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={k.handle} />
          <View style={k.head}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={k.title}>{title}</Text>
              {subtitle ? <Text style={k.subtitle}>{subtitle}</Text> : null}
            </View>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Cerrar" hitSlop={10} style={k.close}>
              <Ionicons name="close" size={22} color={brand.muted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={k.body}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={k.label}>{label}</Text>
      {children}
      {hint ? <Text style={k.hint}>{hint}</Text> : null}
    </View>
  );
}

export function TextBox(props: TextInputProps) {
  return <TextInput placeholderTextColor="#8A958D" {...props} style={[k.input, props.multiline && { minHeight: 80, textAlignVertical: "top", paddingTop: 12 }, props.style]} />;
}

export function MoneyBox({ value, onChange, autoFocus }: { value: string; onChange: (text: string) => void; autoFocus?: boolean }) {
  return (
    <View style={k.money}>
      <Text style={k.moneySign}>$</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor="#8A958D"
        autoFocus={autoFocus}
        accessibilityLabel="Monto en dólares"
        style={k.moneyInput}
      />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <View style={k.segment} accessibilityRole="tablist">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(option.value)} style={[k.segmentItem, on && k.segmentOn]}>
            <Text style={[k.segmentText, on && k.segmentTextOn]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Sugerencias tocables (descripciones usadas antes, categorías, ideas de metas). */
export function Chips({ items, selected, onPick }: { items: { key: string; label: string }[]; selected?: string; onPick: (key: string) => void }) {
  if (!items.length) return null;
  return (
    <View style={k.chips}>
      {items.map((item) => {
        const on = item.key === selected;
        return (
          <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onPick(item.key)} style={[k.chip, on && k.chipOn]}>
            <Text style={[k.chipText, on && k.chipTextOn]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const WEEK = ["L", "M", "M", "J", "V", "S", "D"];

/** Fecha con calendario desplegable. `value` AAAA-MM-DD; `min`/`max` opcionales. */
export function DateField({ value, onChange, today, min, max, optional }: { value: string; onChange: (day: string) => void; today: string; min?: string; max?: string; optional?: boolean }) {
  const [open, setOpen] = useState(false);
  const base = value || today;
  const [view, setView] = useState(() => ({ year: Number(base.slice(0, 4)), month: Number(base.slice(5, 7)) }));
  const allowed = (day: string) => (!min || day >= min) && (!max || day <= max);
  return (
    <View style={{ gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={value ? `Fecha: ${longDay(value)}. Cambiar` : "Elegir fecha"} onPress={() => setOpen(!open)} style={[k.input, k.dateButton]}>
        <Ionicons name="calendar-outline" size={20} color={brand.forest} />
        <Text style={[k.dateText, !value && { color: "#8A958D" }]}>{value ? longDay(value, today.slice(0, 4) === value.slice(0, 4) ? today : undefined) : "Sin fecha"}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={brand.muted} />
      </Pressable>
      {open ? (
        <View style={k.calendar}>
          <View style={k.calHead}>
            <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" hitSlop={8} onPress={() => setView(shiftMonth(view.year, view.month, -1))} style={k.calArrow}>
              <Ionicons name="chevron-back" size={20} color={brand.forest} />
            </Pressable>
            <Text style={k.calTitle}>{`${monthLong(view.month - 1)} ${view.year}`}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" hitSlop={8} onPress={() => setView(shiftMonth(view.year, view.month, 1))} style={k.calArrow}>
              <Ionicons name="chevron-forward" size={20} color={brand.forest} />
            </Pressable>
          </View>
          <View style={k.calRow}>
            {WEEK.map((d, i) => (
              <Text key={i} style={k.calWeek}>{d}</Text>
            ))}
          </View>
          {monthGrid(view.year, view.month).map((week, w) => (
            <View key={w} style={k.calRow}>
              {week.map((day, i) => {
                if (!day) return <View key={i} style={k.calCell} />;
                const on = day === value;
                const ok = allowed(day);
                return (
                  <Pressable
                    key={day}
                    disabled={!ok}
                    accessibilityRole="button"
                    accessibilityLabel={longDay(day)}
                    accessibilityState={{ selected: on, disabled: !ok }}
                    onPress={() => {
                      onChange(day);
                      setOpen(false);
                    }}
                    style={k.calCell}
                  >
                    <View style={[k.calDay, day === today && k.calToday, on && k.calOn]}>
                      <Text style={[k.calDayText, !ok && { color: "#C5C9C2" }, on && { color: "#FFFFFF" }]}>{Number(day.slice(8))}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View style={[k.calRow, { justifyContent: "space-between", marginTop: 4 }]}>
            {allowed(today) ? (
              <Pressable accessibilityRole="button" onPress={() => { onChange(today); setOpen(false); }} style={k.calLink}>
                <Text style={k.linkText}>Hoy</Text>
              </Pressable>
            ) : <View />}
            {optional && value ? (
              <Pressable accessibilityRole="button" onPress={() => { onChange(""); setOpen(false); }} style={k.calLink}>
                <Text style={[k.linkText, { color: brand.muted }]}>Quitar fecha</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function PrimaryButton({ label, onPress, busy, disabled, tone = "forest" }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; tone?: "forest" | "danger" }) {
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress} style={[k.primary, tone === "danger" && { backgroundColor: "#B42318" }, off && { opacity: 0.55 }]}>
      {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={k.primaryText}>{label}</Text>}
    </Pressable>
  );
}

export function GhostButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={k.ghost}>
      <Text style={k.ghostText}>{label}</Text>
    </Pressable>
  );
}

export function FormError({ text }: { text: string }) {
  if (!text) return null;
  return (
    <View style={k.error} accessibilityRole="alert">
      <Ionicons name="alert-circle" size={18} color="#B42318" />
      <Text style={k.errorText}>{text}</Text>
    </View>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return <Text style={k.note}>{children}</Text>;
}

export const k = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(16,48,27,0.45)" },
  sheet: { backgroundColor: brand.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "92%" },
  handle: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: brand.line, marginTop: 10 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6 },
  title: { fontFamily: display, fontSize: 23, color: brand.ink },
  subtitle: { fontSize: 15, color: brand.muted, lineHeight: 21 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  body: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, gap: 16 },
  label: { fontSize: 15, fontWeight: "700", color: brand.ink },
  hint: { fontSize: 13, color: brand.muted, lineHeight: 18 },
  input: { minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: brand.line, backgroundColor: "#FFFFFF", paddingHorizontal: 14, fontSize: 17, color: brand.ink },
  money: { flexDirection: "row", alignItems: "center", minHeight: 60, borderRadius: 16, borderWidth: 1, borderColor: brand.line, backgroundColor: "#FFFFFF", paddingHorizontal: 14, gap: 6 },
  moneySign: { fontFamily: display, fontSize: 26, color: brand.muted },
  moneyInput: { flex: 1, fontFamily: display, fontSize: 28, color: brand.ink, paddingVertical: 8 },
  segment: { flexDirection: "row", backgroundColor: "#EBE8DE", borderRadius: 16, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  segmentOn: { backgroundColor: "#FFFFFF", shadowColor: brand.forestDeep, shadowOpacity: 0.08, shadowRadius: 6, elevation: 1 },
  segmentText: { fontSize: 16, fontWeight: "700", color: brand.muted, textAlign: "center" },
  segmentTextOn: { color: brand.forest },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 38, borderRadius: 999, paddingHorizontal: 14, justifyContent: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: brand.line },
  chipOn: { backgroundColor: brand.forest, borderColor: brand.forest },
  chipText: { fontSize: 14, fontWeight: "600", color: brand.forest },
  chipTextOn: { color: "#FFFFFF" },
  dateButton: { flexDirection: "row", alignItems: "center", gap: 10 },
  dateText: { flex: 1, fontSize: 17, color: brand.ink },
  calendar: { backgroundColor: "#FFFFFF", borderRadius: 20, padding: 12, borderWidth: 1, borderColor: brand.line },
  calHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  calArrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  calTitle: { fontFamily: display, fontSize: 18, color: brand.ink, textTransform: "capitalize" },
  calRow: { flexDirection: "row" },
  calWeek: { flex: 1, textAlign: "center", fontSize: 13, fontWeight: "700", color: brand.muted, paddingVertical: 4 },
  calCell: { flex: 1, alignItems: "center", paddingVertical: 2 },
  calDay: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  calToday: { borderWidth: 1.5, borderColor: brand.gold },
  calOn: { backgroundColor: brand.forest, borderColor: brand.forest },
  calDayText: { fontSize: 16, color: brand.ink, fontWeight: "600" },
  calLink: { minHeight: 40, justifyContent: "center", paddingHorizontal: 10 },
  linkText: { fontSize: 15, fontWeight: "700", color: brand.forest },
  primary: { minHeight: 56, borderRadius: 18, backgroundColor: brand.forest, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryText: { fontFamily: display, fontSize: 18, color: "#FFFFFF", textAlign: "center" },
  ghost: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  ghostText: { fontSize: 16, fontWeight: "700", color: brand.forest },
  error: { flexDirection: "row", gap: 8, backgroundColor: "#FDECEA", borderRadius: 14, padding: 12, alignItems: "flex-start" },
  errorText: { flex: 1, fontSize: 15, color: "#B42318", lineHeight: 20 },
  note: { fontSize: 14, color: brand.muted, lineHeight: 20, backgroundColor: "#EFEDE5", borderRadius: 14, padding: 12 },
});
