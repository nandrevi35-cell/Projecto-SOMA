import React from "react";
import { StyleSheet, Text, View } from "react-native";

export type PersonalData = {
  month: string;
  summary: { personal_balance: number; balance?: number; income: string; expense: string; pending_expenses: string };
  transactions: { id: string; kind: "income" | "expense"; amount: string; description: string; occurred_on: string }[];
  obligations: { id: string; kind: "income" | "expense"; amount: string; description: string; due_on: string }[];
  loans: { id: string; borrower_name: string; outstanding_amount: string }[];
  budgets: { id: string; category_name: string; amount: string }[];
  recurrences: { id: string; description: string; kind: "income" | "expense"; amount: string; frequency: string }[];
  linked_groups: { id: string; name: string; capital_available: number }[];
};

const money = (value: string | number) => new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(Number(value || 0));
const date = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00-05:00`).toLocaleDateString("es-EC");

export default function PersonalView({ data }: { data: PersonalData }) {
  return <View style={s.container}>
    <Text style={s.eyebrow}>TUS FINANZAS</Text>
    <Text style={s.title}>Mi gestión personal</Text>
    <Text style={s.subtitle}>Consulta tus valores y movimientos registrados.</Text>
    <View style={s.hero}><Text style={s.heroLabel}>Saldo personal</Text><Text style={s.heroValue}>{money(data.summary.personal_balance)}</Text></View>
    <View style={s.metrics}>
      <View style={s.metric}><Text style={s.muted}>Ingresos del mes</Text><Text style={s.amount}>{money(data.summary.income)}</Text></View>
      <View style={s.metric}><Text style={s.muted}>Gastos del mes</Text><Text style={s.amount}>{money(data.summary.expense)}</Text></View>
    </View>
    <Section title="Valores por confirmar" empty="No tienes valores pendientes." items={data.obligations.map(item => ({ id: item.id, title: item.description, subtitle: `${item.kind === "income" ? "Por cobrar" : "Por pagar"} · ${date(item.due_on)}`, value: money(item.amount) }))} />
    <Section title="Movimientos del mes" empty="No hay movimientos en este mes." items={data.transactions.map(item => ({ id: item.id, title: item.description, subtitle: date(item.occurred_on), value: `${item.kind === "income" ? "+" : "−"}${money(item.amount)}` }))} />
    <Section title="Préstamos entregados" empty="No tienes préstamos activos." items={data.loans.map(item => ({ id: item.id, title: item.borrower_name, subtitle: "Saldo pendiente", value: money(item.outstanding_amount) }))} />
    <Section title="Registros habituales" empty="No hay registros habituales activos." items={data.recurrences.map(item => ({ id: item.id, title: item.description, subtitle: `${item.kind === "income" ? "Ingreso" : "Gasto"} · ${item.frequency}`, value: money(item.amount) }))} />
    <Section title="Presupuestos del mes" empty="No hay presupuestos definidos." items={data.budgets.map(item => ({ id: item.id, title: item.category_name, subtitle: data.month, value: money(item.amount) }))} />
    {data.linked_groups.length > 0 && <Section title="Grupos vinculados" empty="" items={data.linked_groups.map(item => ({ id: item.id, title: item.name, subtitle: "Capital disponible", value: money(item.capital_available) }))} />}
  </View>;
}

function Section({ title, empty, items }: { title: string; empty: string; items: { id: string; title: string; subtitle: string; value: string }[] }) {
  return <View style={s.card}><Text style={s.sectionTitle}>{title}</Text>{items.length === 0 ? <Text style={s.muted}>{empty}</Text> : items.map(item => <View key={item.id} style={s.line}><View style={s.lineText}><Text style={s.itemTitle}>{item.title}</Text><Text style={s.muted}>{item.subtitle}</Text></View><Text style={s.itemValue}>{item.value}</Text></View>)}</View>;
}

const s = StyleSheet.create({
  container: { gap: 16 }, eyebrow: { color: "#008663", fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  title: { color: "#172536", fontSize: 27, fontWeight: "700" }, subtitle: { color: "#62748a", marginTop: -10 },
  hero: { backgroundColor: "#075f4b", borderRadius: 22, padding: 22, gap: 8 }, heroLabel: { color: "#b6efdb", fontSize: 14 }, heroValue: { color: "white", fontSize: 29, fontWeight: "700" },
  metrics: { flexDirection: "row", gap: 10 }, metric: { flex: 1, backgroundColor: "white", borderRadius: 18, padding: 16, gap: 7 }, amount: { color: "#172536", fontSize: 18, fontWeight: "700" },
  card: { backgroundColor: "white", borderRadius: 20, padding: 18, gap: 8 }, sectionTitle: { color: "#172536", fontSize: 18, fontWeight: "700", marginBottom: 4 },
  line: { borderTopWidth: 1, borderTopColor: "#ecf0f4", paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 8 }, lineText: { flex: 1, gap: 3 }, itemTitle: { color: "#172536", fontSize: 15, fontWeight: "600" }, itemValue: { color: "#075f4b", fontSize: 15, fontWeight: "700" }, muted: { color: "#62748a", fontSize: 13 },
});
