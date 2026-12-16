import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../brand";
import { type PersonalData } from "../components/PersonalView";
import { longDay, money } from "./format";
import { BigMoney, Card, Eyebrow, Hero, Row, s as ui } from "./ui";

// «Mis finanzas» del socio, solo lectura, con la marca del panel (antes usaba la vista
// genérica de la 0.3, con otro verde, otro formato de dinero y secciones que la web ya quitó).
// Colores por concepto, como la web personal: ingresos verde, gastos rojo, por pagar ámbar,
// por cobrar violeta.
const COLOR = { income: "#2E7D4F", expense: "#C2412D", payable: "#B7791F", receivable: "#7C5CBF" };
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const day = (value: string) => value.slice(0, 10);
const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? "";

export default function MemberFinance({ data, today }: { data: PersonalData; today: string }) {
  const income = Number(data.summary.income) || 0;
  const expense = Number(data.summary.expense) || 0;
  return (
    <>
      <Hero>
        <Eyebrow light>Mis finanzas</Eyebrow>
        <Text style={ui.heroText}>Tu saldo hoy</Text>
        <BigMoney value={Number(data.summary.personal_balance) || 0} light size={44} />
      </Hero>
      <Row style={{ gap: 12, alignItems: "stretch" }}>
        <Metric icon="arrow-down" color={COLOR.income} label={`Ingresos de ${monthName(data.month)}`} value={income} />
        <Metric icon="arrow-up" color={COLOR.expense} label={`Gastos de ${monthName(data.month)}`} value={expense} />
      </Row>
      {data.obligations.length ? (
        <Card>
          <Text style={ui.title}>Por confirmar</Text>
          {data.obligations.map((item) => {
            const payable = item.kind === "expense";
            return (
              <Line
                key={item.id}
                color={payable ? COLOR.payable : COLOR.receivable}
                title={item.description}
                subtitle={`${payable ? "Por pagar" : "Por cobrar"} · ${longDay(day(item.due_on), today)}`}
                value={money(Number(item.amount))}
              />
            );
          })}
        </Card>
      ) : null}
      <Card>
        <Text style={ui.title}>Movimientos de {monthName(data.month)}</Text>
        {data.transactions.length === 0 ? <Text style={ui.text}>Todavía no hay movimientos este mes.</Text> : null}
        {data.transactions.map((item) => {
          const isIncome = item.kind === "income";
          return (
            <Line
              key={item.id}
              color={isIncome ? COLOR.income : COLOR.expense}
              title={item.description}
              subtitle={longDay(day(item.occurred_on), today)}
              value={`${isIncome ? "+" : "−"}${money(Number(item.amount))}`}
              valueColor={isIncome ? COLOR.income : COLOR.expense}
            />
          );
        })}
      </Card>
      {data.loans.length ? (
        <Card>
          <Text style={ui.title}>Préstamos que diste</Text>
          {data.loans.map((item) => (
            <Line key={item.id} color={COLOR.receivable} title={item.borrower_name} subtitle="Te falta cobrar" value={money(Number(item.outstanding_amount))} />
          ))}
        </Card>
      ) : null}
      {data.linked_groups.length ? (
        <Card>
          <Text style={ui.title}>Grupos vinculados</Text>
          {data.linked_groups.map((item) => (
            <Line key={item.id} color={brand.forest} title={item.name} subtitle="Dinero disponible del grupo" value={money(item.capital_available)} />
          ))}
        </Card>
      ) : null}
      <Text style={[ui.small, { textAlign: "center", paddingHorizontal: 12 }]}>Para registrar o cambiar movimientos, entra a SOMA desde la web.</Text>
    </>
  );
}

function Metric({ icon, color, label, value }: { icon: React.ComponentProps<typeof Ionicons>["name"]; color: string; label: string; value: number }) {
  return (
    <Card style={{ flex: 1, padding: 16, gap: 6 }}>
      <View style={[st.metricIcon, { backgroundColor: `${color}1A` }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={ui.small}>{label}</Text>
      <Text style={[st.metricValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {money(value)}
      </Text>
    </Card>
  );
}

function Line({ color, title, subtitle, value, valueColor }: { color: string; title: string; subtitle: string; value: string; valueColor?: string }) {
  return (
    <View style={st.line}>
      <View style={[st.tag, { backgroundColor: color }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.label}>{title}</Text>
        <Text style={ui.small}>{subtitle}</Text>
      </View>
      <Text style={[ui.amount, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  metricIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  metricValue: { fontFamily: display, fontSize: 22 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  tag: { width: 6, alignSelf: "stretch", borderRadius: 3 },
});
