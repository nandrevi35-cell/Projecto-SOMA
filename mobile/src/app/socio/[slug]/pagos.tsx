import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../../brand";
import { useMemberGroup } from "../../../member/useMemberGroup";
import { longDay, money, monthLong, monthShort, periodName, plural, shortDay } from "../../../member/format";
import { Card, Dot, Empty, Row, Screen, s as ui } from "../../../member/ui";
import { ErrorBanner, OfflineBanner, Loading, STATE_COLOR, STATE_LABEL } from "../../../member/parts";
import { type ChargeLine, type MemberGroupView, type MonthState } from "../../../member/types";
import Tap from "../../../components/Tap";

// Pagos: su año mes a mes, lo que falta pagar (atrasado primero, cada multa explicada) y lo pagado.
export default function MemberPayments() {
  const { data, savedAt, error, refreshing, refresh } = useMemberGroup();
  const [tab, setTab] = useState<"due" | "paid">("due");
  const [month, setMonth] = useState<number | null>(null);
  if (!data) return <Loading error={error} onRetry={refresh} />;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <ErrorBanner text={error} />
      <OfflineBanner savedAt={savedAt} />
      <YearCard data={data} selected={month} onSelect={(i) => setMonth(month === i ? null : i)} />
      <View style={st.segment} accessibilityRole="tablist">
        {(["due", "paid"] as const).map((key) => (
          <Tap key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)} style={[st.segmentItem, tab === key && st.segmentActive]}>
            <Text style={[st.segmentText, tab === key && { color: brand.ink }]}>{key === "due" ? "Por pagar" : "Pagados"}</Text>
          </Tap>
        ))}
      </View>
      {tab === "due" ? <DueList data={data} /> : <PaidList data={data} />}
    </Screen>
  );
}

function YearCard({ data, selected, onSelect }: { data: MemberGroupView; selected: number | null; onSelect: (index: number) => void }) {
  const counted = data.months.filter((m) => m.state !== "none");
  const ok = counted.filter((m) => m.state === "paid").length;
  const states = Array.from(new Set(counted.map((m) => m.state))) as MonthState[];
  const detail = selected === null ? null : data.months[selected];
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={ui.title}>Tu año {data.year}</Text>
        <Text style={[ui.small, { fontWeight: "700" }]}>{ok} de {counted.length} meses al día</Text>
      </Row>
      <View style={st.grid}>
        {data.months.map((m) => (
          <Tap
            key={m.period}
            accessibilityRole="button"
            accessibilityLabel={`${monthLong(m.index)}: ${STATE_LABEL[m.state]}`}
            accessibilityState={{ selected: selected === m.index }}
            onPress={() => onSelect(m.index)}
            style={[st.month, selected === m.index && { borderColor: brand.forest, borderWidth: 2 }]}
          >
            <Text style={st.monthText}>{monthShort(m.index)}</Text>
            <View style={[st.monthBar, { backgroundColor: STATE_COLOR[m.state] }]} />
          </Tap>
        ))}
      </View>
      <View style={st.legend}>
        {states.map((state) => (
          <Row key={state} style={{ gap: 6 }}>
            <Dot color={STATE_COLOR[state]} />
            <Text style={ui.small}>{STATE_LABEL[state]}</Text>
          </Row>
        ))}
      </View>
      {detail ? (
        <View style={st.detail}>
          <Text style={ui.label}>{periodName(detail.period).replace(/^./, (c) => c.toUpperCase())}</Text>
          {detail.lines.length === 0 ? <Text style={ui.text}>Este mes no tiene valores.</Text> : null}
          {detail.lines.map((line) => (
            <Row key={line.id} style={{ justifyContent: "space-between" }}>
              <Row style={{ flex: 1 }}>
                <Dot color={line.color} />
                <Text style={ui.text}>{line.label}</Text>
              </Row>
              {line.status === "paid" ? (
                <Row style={{ gap: 4, flexShrink: 0 }}>
                  <Text style={ui.label}>{money(line.paid)}</Text>
                  <Ionicons name="checkmark-circle" size={18} color="#2E7D4F" accessibilityLabel="pagado" />
                </Row>
              ) : (
                <Text style={[ui.label, { flexShrink: 0, color: "#B42318" }]}>Falta {money(line.pending)}</Text>
              )}
            </Row>
          ))}
        </View>
      ) : (
        <Text style={ui.small}>Toca un mes para ver qué tiene.</Text>
      )}
    </Card>
  );
}

// En un grupo con fecha, la fecha ya está en el título: cada número en un solo lugar.
function LineRow({ line, showDue }: { line: ChargeLine; showDue: boolean }) {
  return (
    <View style={st.line}>
      <View style={[st.tag, { backgroundColor: line.color }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.label}>{line.label}</Text>
        <Text style={ui.small}>
          {periodName(line.period)}
          {line.partial ? " · ya abonaste una parte" : ""}
        </Text>
        {line.fine > 0 ? (
          <Text style={ui.fine}>+{money(line.fine)} de multa · {plural(line.daysOverdue, "día", "días")} de atraso</Text>
        ) : showDue && line.daysOverdue > 0 ? (
          <Text style={ui.small}>Venció el {shortDay(line.dueDay)} · sin multa</Text>
        ) : null}
      </View>
      <Text style={ui.amount}>{money(line.amount)}</Text>
    </View>
  );
}

function DueList({ data }: { data: MemberGroupView }) {
  if (data.due.groups.length === 0) return <Empty title="No tienes nada por pagar" text="Estás al día con todo lo de este grupo." />;
  return (
    <>
      {data.due.groups.map((group) => (
        <Card key={group.key} style={group.overdue ? { borderWidth: 1.5, borderColor: "#F2C4BC" } : undefined}>
          <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <Row style={{ flex: 1 }}>
              {group.overdue ? <Ionicons name="alert-circle" size={20} color="#C2412D" /> : <Ionicons name="calendar-outline" size={20} color={brand.forest} />}
              <Text style={[ui.label, { fontWeight: "800", flexShrink: 1 }]}>{group.overdue ? "Atrasado" : `Vence el ${longDay(group.dueDay!, data.today)}`}</Text>
            </Row>
            <Text style={st.total}>{money(group.total)}</Text>
          </Row>
          {group.lines.map((line) => (
            <LineRow key={line.id} line={line} showDue={group.overdue} />
          ))}
        </Card>
      ))}
    </>
  );
}

function PaidList({ data }: { data: MemberGroupView }) {
  if (data.paid.length === 0) return <Empty title="Todavía no hay pagos" text="Aquí verás cada pago que registres." />;
  return (
    <>
      {data.paid.map((group) => (
        <Card key={group.key}>
          <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <Row style={{ flex: 1 }}>
              <Ionicons name="checkmark-circle" size={20} color="#2E7D4F" />
              <Text style={[ui.label, { fontWeight: "800", flexShrink: 1 }]}>{group.day ? `Pagado el ${longDay(group.day, data.today)}` : periodName(group.period)}</Text>
            </Row>
            <Text style={st.total}>{money(group.total)}</Text>
          </Row>
          {group.lines.map((line) => (
            <View key={line.id} style={st.line}>
              <View style={[st.tag, { backgroundColor: line.color }]} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={ui.label}>{line.label}</Text>
                <Text style={ui.small}>
                  {periodName(line.period)}
                  {line.partial ? " · abono" : ""}
                </Text>
                {line.fine > 0 ? <Text style={ui.fine}>Multa {money(line.fine)}</Text> : null}
              </View>
              <Text style={ui.amount}>{money(line.amount)}</Text>
            </View>
          ))}
        </Card>
      ))}
    </>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  month: { width: "14.5%", flexGrow: 1, minHeight: 52, borderRadius: 14, backgroundColor: brand.paper, alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: brand.line },
  monthText: { fontSize: 14, fontWeight: "700", color: brand.ink },
  monthBar: { width: 22, height: 4, borderRadius: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  detail: { backgroundColor: brand.paper, borderRadius: 16, padding: 12, gap: 8 },
  segment: { flexDirection: "row", backgroundColor: "#E8E5DA", borderRadius: 18, padding: 4 },
  segmentItem: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  segmentActive: { backgroundColor: "#FFFFFF", elevation: 1 },
  segmentText: { fontSize: 16, fontWeight: "700", color: brand.muted },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  tag: { width: 6, alignSelf: "stretch", borderRadius: 3 },
  total: { fontFamily: display, fontSize: 20, color: brand.ink, flexShrink: 0, marginLeft: 10 },
});
