import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../../brand";
import { useMemberGroup } from "../../../member/useMemberGroup";
import { money, monthShort, plural } from "../../../member/format";
import { Bar, BigMoney, Card, Empty, Eyebrow, Hero, Row, Screen, s as ui } from "../../../member/ui";
import { ErrorBanner, OfflineBanner, Loading } from "../../../member/parts";
import { type MemberLoan } from "../../../member/types";

const STATUS: Record<string, { color: string; icon: React.ComponentProps<typeof Ionicons>["name"] }> = {
  paid: { color: "#2E7D4F", icon: "checkmark" },
  partial: { color: "#C9A24A", icon: "remove" },
  overdue: { color: "#C2412D", icon: "alert" },
  pending: { color: "#CFC9B8", icon: "ellipse" },
};

// Préstamo: cuánto capital devolvió, cuánto le falta y sus cuotas como un camino.
export default function MemberLoans() {
  const { data, savedAt, error, refreshing, refresh } = useMemberGroup();
  if (!data) return <Loading error={error} onRetry={refresh} />;
  const loans = [...data.loans].sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0));
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <ErrorBanner text={error} />
      <OfflineBanner savedAt={savedAt} />
      {loans.length === 0 ? <Empty title="No tienes préstamos" text="Cuando el grupo te preste, verás aquí tus cuotas." /> : null}
      {loans.map((loan) => (
        <LoanCard key={loan.id} loan={loan} />
      ))}
    </Screen>
  );
}

function LoanCard({ loan }: { loan: MemberLoan }) {
  const first = loan.installments[0]?.period;
  const month = first ? Number(first.slice(5, 7)) : 0;
  const done = loan.remaining <= 0;
  return (
    <>
      <Hero dots={false}>
        <Row style={{ alignItems: "center", gap: 16 }}>
          <View style={st.ring}>
            <Text style={st.ringText}>{loan.progress}%</Text>
            <Text style={st.ringLabel}>devuelto</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Eyebrow light>{month ? `Préstamo de ${monthLongName(month)}` : "Préstamo"}</Eyebrow>
            <BigMoney value={loan.original} light size={36} />
            <Text style={ui.heroText}>{done ? "Ya lo devolviste completo." : "Lo que pediste prestado."}</Text>
          </View>
        </Row>
        <View style={{ marginTop: 10 }}>
          <Bar pct={loan.progress} />
        </View>
        <Text style={[ui.heroText, { fontSize: 13 }]}>
          {String(loan.rate).replace(".", ",")} % de interés al mes · {plural(loan.term, "cuota", "cuotas")}
        </Text>
      </Hero>
      {!done ? (
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={ui.text}>Capital por devolver</Text>
            <Text style={ui.amount}>{money(loan.capitalLeft)}</Text>
          </Row>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={ui.text}>Interés por pagar</Text>
            <Text style={ui.amount}>{money(loan.interestLeft)}</Text>
          </Row>
          {loan.overdueInstallments > 0 ? (
            <Text style={ui.fine}>{plural(loan.overdueInstallments, "cuota atrasada", "cuotas atrasadas")}</Text>
          ) : null}
        </Card>
      ) : null}
      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <Text style={ui.title}>Tus {plural(loan.installments.length, "cuota", "cuotas")}</Text>
          <Text style={ui.small}>{loan.installments.filter((i) => i.status === "paid").length} pagadas</Text>
        </Row>
        <View style={{ gap: 0 }}>
          {loan.installments.map((inst, index) => {
            const status = STATUS[inst.status] ?? STATUS.pending;
            const last = index === loan.installments.length - 1;
            return (
              <View key={inst.period} style={st.step}>
                <View style={st.rail}>
                  <View style={[st.node, { backgroundColor: status.color }]}>
                    <Ionicons name={status.icon} size={14} color="#FFFFFF" />
                  </View>
                  {!last ? <View style={st.track} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: last ? 0 : 14, gap: 2 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={ui.label}>{monthShort(Number(inst.period.slice(5, 7)) - 1)} {inst.period.slice(0, 4)}</Text>
                    <Text style={ui.amount}>{money(inst.total)}</Text>
                  </Row>
                  <Text style={ui.small}>
                    Capital {money(inst.capital)} · Interés {money(inst.interest)}
                    {inst.status !== "paid" && inst.pending > 0 ? ` · falta ${money(inst.pending)}` : ""}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </Card>
    </>
  );
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// Las cuotas empiezan el mes siguiente al préstamo.
const monthLongName = (firstInstallmentMonth: number) => MONTHS[(firstInstallmentMonth + 10) % 12];

const st = StyleSheet.create({
  ring: { width: 104, height: 104, borderRadius: 52, borderWidth: 3, borderColor: "rgba(201,162,74,0.55)", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  ringText: { fontFamily: display, fontSize: 24, color: "#FFFFFF" },
  ringLabel: { fontSize: 12, color: "rgba(255,255,255,0.8)" },
  step: { flexDirection: "row", gap: 12 },
  rail: { alignItems: "center", width: 26 },
  node: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  track: { flex: 1, width: 3, backgroundColor: brand.line, marginVertical: 2 },
});
