import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../../brand";
import { useSession } from "../../../sessionContext";
import { useMemberGroup } from "../../../member/useMemberGroup";
import {
  daysBetween,
  longDay,
  money,
  monthShort,
  plural,
} from "../../../member/format";
import {
  Bar,
  BigMoney,
  Card,
  Dot,
  Eyebrow,
  Hero,
  Row,
  Screen,
  s as ui,
} from "../../../member/ui";
import { ErrorBanner, OfflineBanner, Loading, STATE_COLOR } from "../../../member/parts";
import { type MemberGroupView } from "../../../member/types";

// Inicio: ¿cuánto llevo ahorrado? ¿cuánto debo? (y, si ya se aprobó, su cierre del año).
export default function MemberGroupHome() {
  const { session } = useSession();
  const { data, savedAt, error, refreshing, refresh } = useMemberGroup();
  if (!data) return <Loading error={error} onRetry={refresh} />;
  const first = session?.user.firstName?.trim().split(/\s+/)[0] || "";
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <ErrorBanner text={error} />
      <OfflineBanner savedAt={savedAt} />
      {data.closeout ? <CloseoutCard data={data} /> : null}
      <SavingsHero data={data} name={first} />
      <DueCard data={data} />
      <LoanBrief data={data} />
    </Screen>
  );
}

function CloseoutCard({ data }: { data: MemberGroupView }) {
  const c = data.closeout!;
  return (
    <>
      <Hero>
        <Eyebrow light>Tu cierre del año {c.year}</Eyebrow>
        <Text style={ui.heroText}>Te corresponden</Text>
        <BigMoney value={c.entitlement} light size={48} />
        <View style={{ marginTop: 8 }}>
          <Bar pct={c.deliveredPct} />
        </View>
        <Text style={ui.heroText}>
          {c.remaining > 0 ? (
            <>
              Falta entregarte{" "}
              <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>
                {money(c.remaining)}
              </Text>
            </>
          ) : (
            "Ya recibiste todo lo que te corresponde."
          )}
        </Text>
      </Hero>
      <Card>
        {c.lines.map((line, index) => (
          <View key={line.key} style={{ gap: 10 }}>
            {index > 0 ? <View style={ui.divider} /> : null}
            <Row style={{ justifyContent: "space-between" }}>
              <Row style={{ flex: 1 }}>
                <Dot color={line.color} />
                <Text style={ui.label}>{line.label}</Text>
              </Row>
              <Text style={ui.amount}>{money(line.amount)}</Text>
            </Row>
          </View>
        ))}
        {c.interestLines.length ? (
          <View style={st.why}>
            <Text style={[ui.label, { color: brand.forest }]}>
              ¿Por qué recibes ese interés?
            </Text>
            {c.interestLines.map((text, i) => (
              <Text key={i} style={ui.text}>
                {text}
              </Text>
            ))}
          </View>
        ) : null}
      </Card>
    </>
  );
}

function SavingsHero({ data, name }: { data: MemberGroupView; name: string }) {
  const { savings } = data;
  return (
    <Hero style={{ paddingBottom: 18 }} dots={false}>
      <Eyebrow light>{name ? `Hola, ${name}` : "Tu ahorro"}</Eyebrow>
      <Text style={ui.heroText}>{data.group.name}</Text>
      <Row style={{ alignItems: "flex-start", marginTop: 4 }}>
        <View style={{ flex: 1, gap: 6 }}>
          <BigMoney value={savings.saved} light size={46} />
          <Text style={ui.heroText}>
            de {money(savings.target)} que ahorras en el ciclo
          </Text>
          <Row>
            <Dot color="#6FCF97" />
            <Text style={st.legend}>Cuotas {money(savings.fee)}</Text>
          </Row>
          <Row>
            <Dot color="#C8A6E8" />
            <Text style={st.legend}>Agasajo {money(savings.agasajo)}</Text>
          </Row>
        </View>
        <Jar pct={savings.pct} />
      </Row>
      <View style={st.pips}>
        {data.months.map((month) => (
          <View
            key={month.period}
            style={[
              st.pip,
              {
                backgroundColor:
                  month.state === "none"
                    ? "rgba(255,255,255,0.15)"
                    : STATE_COLOR[month.state],
              },
            ]}
          />
        ))}
      </View>
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={st.axis}>{monthShort(0)}</Text>
        <Text style={st.axis}>Tu año</Text>
        <Text style={st.axis}>{monthShort(11)}</Text>
      </Row>
    </Hero>
  );
}

/** La vasija de marca: se llena con lo ahorrado frente a lo de todo el ciclo. */
function Jar({ pct }: { pct: number }) {
  return (
    <View
      style={st.jarWrap}
      accessibilityLabel={`Llevas el ${pct} % de tu ahorro del ciclo`}
    >
      <View style={st.jarLid} />
      <View style={st.jar}>
        <View style={[st.jarFill, { height: `${Math.max(4, pct)}%` }]} />
        <Text style={st.jarText}>{pct}%</Text>
      </View>
    </View>
  );
}

function DueCard({ data }: { data: MemberGroupView }) {
  const { due } = data;
  if (due.overdueTotal > 0) {
    // La composición la calcula el servidor (dueComposition, la misma barra de la web).
    const list = due.groups.find((g) => g.overdue)?.composition ?? [];
    return (
      <>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate(`/socio/${data.group.slug}/pagos`)}
        >
          <Card style={{ borderWidth: 1.5, borderColor: "#F2C4BC" }}>
            <Eyebrow>Tienes atrasado</Eyebrow>
            <BigMoney value={due.overdueTotal} size={40} />
            {due.overdueFines > 0 ? (
              <Text style={ui.fine}>
                Incluye {money(due.overdueFines)} de multa
              </Text>
            ) : null}
            <View style={st.stack}>
              {list.map((part) => (
                <View
                  key={part.key}
                  style={{
                    flex: Math.max(part.amount, 0.01),
                    backgroundColor: part.color,
                  }}
                />
              ))}
            </View>
            <View style={{ gap: 6 }}>
              {list.map((part) => (
                <Row key={part.key} style={{ justifyContent: "space-between" }}>
                  <Row>
                    <Dot color={part.color} />
                    <Text style={ui.text}>{part.label}</Text>
                  </Row>
                  <Text style={ui.label}>{money(part.amount)}</Text>
                </Row>
              ))}
            </View>
            {due.finePerDay > 0 ? (
              <View style={st.warn}>
                <Ionicons name="trending-up" size={18} color="#C2412D" />
                <Text style={st.warnText}>
                  La multa sube {money(due.finePerDay)} cada día
                </Text>
              </View>
            ) : null}
            <Text style={[ui.label, { color: brand.forest }]}>
              Ver qué debo →
            </Text>
          </Card>
        </Pressable>
        <NextPayment data={data} />
      </>
    );
  }
  if (!due.next)
    return (
      <Card style={{ backgroundColor: "#E9F1EA" }}>
        <Row>
          <Ionicons name="checkmark-circle" size={28} color="#2E7D4F" />
          <View style={{ flex: 1 }}>
            <Text style={ui.title}>Estás al día</Text>
            <Text style={ui.text}>No tienes nada por pagar en este grupo.</Text>
          </View>
        </Row>
      </Card>
    );
  return <NextPayment data={data} />;
}

function NextPayment({ data }: { data: MemberGroupView }) {
  const { due, today } = data;
  if (!due.next) return null;
  const [, m, d] = due.next.dueDay.split("-").map(Number);
  const days = daysBetween(today, due.next.dueDay);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate(`/socio/${data.group.slug}/pagos`)}
    >
      <Card>
        <Eyebrow>Tu próximo pago</Eyebrow>
        <Row style={{ gap: 16 }}>
          <View style={st.tile}>
            <Text style={st.tileMonth}>{monthShort(m - 1).toUpperCase()}</Text>
            <Text style={st.tileDay}>{d}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <BigMoney value={due.next.total} size={32} />
            <Text style={ui.text}>Vence el {longDay(due.next.dueDay, today)}</Text>
            <Row style={{ gap: 8, marginTop: 4, flexWrap: "wrap" }}>
              {days >= 0 ? (
                <View style={[st.when, days <= 3 && st.whenSoon]}>
                  <Text style={[st.whenText, days <= 3 && st.whenSoonText]}>
                    {days === 0 ? "Hoy" : days === 1 ? "Mañana" : `En ${days} días`}
                  </Text>
                </View>
              ) : null}
              <Text style={ui.small}>{plural(due.next.count, "valor por pagar", "valores por pagar")}</Text>
            </Row>
          </View>
        </Row>
      </Card>
    </Pressable>
  );
}

function LoanBrief({ data }: { data: MemberGroupView }) {
  const loan = data.loans.find((l) => l.remaining > 0);
  if (!loan) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate(`/socio/${data.group.slug}/prestamo`)}
    >
      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <Eyebrow>Tu préstamo</Eyebrow>
          <Text style={[ui.small, { fontWeight: "700" }]}>
            {loan.progress}% devuelto
          </Text>
        </Row>
        <Bar pct={loan.progress} color="#2F5FA8" track="#E6ECF5" />
        <Row style={{ justifyContent: "space-between" }}>
          <Text style={ui.text}>Capital por devolver</Text>
          <Text style={ui.amount}>{money(loan.capitalLeft)}</Text>
        </Row>
        {loan.interestLeft > 0 ? (
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={ui.text}>Interés por pagar</Text>
            <Text style={ui.amount}>{money(loan.interestLeft)}</Text>
          </Row>
        ) : null}
      </Card>
    </Pressable>
  );
}

const st = StyleSheet.create({
  legend: { color: "rgba(255,255,255,0.9)", fontSize: 14 },
  pips: { flexDirection: "row", gap: 4, marginTop: 14 },
  pip: { flex: 1, height: 8, borderRadius: 4 },
  axis: { color: "rgba(255,255,255,0.7)", fontSize: 12 },
  jarWrap: { alignItems: "center", width: 112 },
  jarLid: {
    width: 64,
    height: 12,
    borderRadius: 4,
    backgroundColor: "#C8A6E8",
    marginBottom: -2,
    zIndex: 1,
    borderWidth: 2,
    borderColor: "#F6F5F0",
  },
  jar: {
    width: 108,
    height: 112,
    borderRadius: 48,
    borderWidth: 3,
    borderColor: "#F6F5F0",
    backgroundColor: "rgba(255,255,255,0.12)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  jarFill: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#6FCF97",
  },
  jarText: {
    fontFamily: display,
    fontSize: 24,
    color: "#FFFFFF",
    textShadowColor: "rgba(0,0,0,0.35)",
    textShadowRadius: 4,
  },
  stack: {
    flexDirection: "row",
    height: 14,
    borderRadius: 7,
    overflow: "hidden",
    gap: 2,
  },
  warn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FDECEA",
    borderRadius: 14,
    padding: 10,
  },
  warnText: { color: "#C2412D", fontWeight: "700", fontSize: 14 },
  why: { backgroundColor: brand.paper, borderRadius: 16, padding: 12, gap: 6 },
  when: { backgroundColor: brand.goldWash, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  whenText: { color: "#7A5B14", fontWeight: "700", fontSize: 13 },
  whenSoon: { backgroundColor: "#FDECEA" },
  whenSoonText: { color: "#B42318" },
  tile: {
    width: 72,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: brand.line,
    alignItems: "center",
  },
  tileMonth: {
    width: "100%",
    textAlign: "center",
    backgroundColor: brand.forest,
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
    paddingVertical: 4,
  },
  tileDay: {
    fontFamily: display,
    fontSize: 30,
    color: brand.ink,
    paddingVertical: 6,
  },
});
