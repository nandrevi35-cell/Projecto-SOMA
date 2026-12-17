import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../brand";
import { longDay, money, monthLong, plural } from "./format";
import type { Dialog } from "./finance/forms";
import type { AccountView, CashView, FlowBreakdown, FlowFields, Goal, MyFinance, Obligation, PersonalLoan, Plan, StatementRow } from "./finance/types";
import { Bar, Card, Empty, Row, s as ui } from "./ui";
import { BalanceHero, InterestTab, SomaFundTab, Summary } from "./finance/Overview";
import { MovementLine } from "./finance/Movement";
import type { QueuedMovement } from "../offline/queue";

// «Mis finanzas» del socio en la app: ver Y gestionar (como /dashboard/personal en la web).
// Cuatro pestañas, una pregunta cada una: ¿qué pasó este mes?, ¿qué viene?, ¿para qué ahorro?,
// ¿quién me debe? El dinero llega calculado del servidor; aquí solo se dibuja.
// Colores por concepto, como la web personal: ingresos verde, gastos rojo, por pagar ámbar,
// por cobrar violeta, metas dorado.
export const COLOR = { income: "#2E7D4F", expense: "#C2412D", payable: "#B7791F", receivable: "#7C5CBF" };

export type FinanceTab = "summary" | "movements" | "plans" | "goals" | "loans" | "interest" | "somaFund";

/** Las mismas secciones de la web (PersonalWorkspace.tsx); Interés y Fondos de SOMA solo si aplican. */
function tabsFor(data: MyFinance): { id: FinanceTab; label: string }[] {
  const tabs: { id: FinanceTab; label: string }[] = [
    { id: "summary", label: "Resumen" },
    { id: "movements", label: "Movimientos" },
    { id: "plans", label: "Planes" },
    { id: "goals", label: "Metas" },
    { id: "loans", label: "Me deben" },
  ];
  if (data.overview_view?.interest) tabs.push({ id: "interest", label: "Interés" });
  if ((data.soma_fund_view?.count ?? 0) > 0 || data.linked_groups.length > 0) tabs.push({ id: "somaFund", label: "Fondos de SOMA" });
  return tabs;
}

const dateOnly = (value: string) => value.slice(0, 10);
const monthTitle = (month: string) => `${monthLong(Number(month.slice(5, 7)) - 1)} ${month.slice(0, 4)}`;

type Props = {
  data: MyFinance;
  today: string;
  tab: FinanceTab;
  onTab: (tab: FinanceTab) => void;
  onMonth: (delta: number) => void;
  open: (dialog: Dialog) => void;
  /** Gastos e ingresos anotados sin internet que esperan ser enviados (docs/app-sin-internet.md). */
  pending?: QueuedMovement[];
  onRemovePending?: (id: string) => void;
};

export default function MemberFinance({ data, today, tab, onTab, onMonth, open, pending = [], onRemovePending }: Props) {
  const tabs = tabsFor(data);
  const current = tabs.some((item) => item.id === tab) ? tab : "summary";
  // Filtro de Movimientos: se conserva al cambiar de mes; el Resumen lo abre en Gastos o Ingresos.
  const [moves, setMoves] = useState<MoveFilter>(ALL_MOVES);
  return (
    <>
      <BalanceHero
        data={data}
        view={data.overview_view}
        onSomaFund={() => onTab("somaFund")}
        actions={
          <>
            <Row style={{ gap: 10, marginTop: 10 }}>
              <HeroButton icon="remove" label="Gasto" onPress={() => open({ type: "movement", kind: "expense" })} />
              <HeroButton icon="add" label="Ingreso" onPress={() => open({ type: "movement", kind: "income" })} gold />
            </Row>
            {/* Efectivo (docs/efectivo.md): opcional y discreto hasta que lo active. */}
            {data.cash_view ? (
              <Pressable accessibilityRole="button" onPress={() => open({ type: "cashTransfer" })} style={st.heroLink} hitSlop={4}>
                <Ionicons name="swap-horizontal" size={18} color="#FFFFFF" />
                <Text style={st.heroLinkText}>Retirar o depositar</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => open({ type: "cashSetup" })} style={st.heroLink} hitSlop={4}>
                <Ionicons name="cash-outline" size={18} color="rgba(255,255,255,0.8)" />
                <Text style={[st.heroLinkText, { fontWeight: "600", textDecorationLine: "underline", color: "rgba(255,255,255,0.8)" }]}>¿Tienes dinero en efectivo? Anótalo</Text>
              </Pressable>
            )}
          </>
        }
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.tabs} style={st.tabsWrap} accessibilityRole="tablist">
        {tabs.map((item) => {
          const on = item.id === current;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => {
                setMoves(ALL_MOVES);
                onTab(item.id);
              }}
              style={[st.tab, on && st.tabOn]}
            >
              <Text style={[st.tabText, on && st.tabTextOn]} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <PendingCard items={pending} today={today} onRemove={onRemovePending} />
      {current === "summary" ? (
        <Summary
          data={data}
          today={today}
          open={open}
          onTab={onTab}
          onFlow={
            data.flows_view
              ? (kind, category) => {
                  setMoves({ filter: kind, category: category ?? null });
                  onTab("movements");
                }
              : undefined
          }
        />
      ) : null}
      {current === "movements" ? <Movements data={data} today={today} onMonth={onMonth} moves={moves} onMoves={setMoves} /> : null}
      {current === "plans" ? <Plans data={data} today={today} open={open} /> : null}
      {current === "goals" ? <Goals data={data} today={today} open={open} /> : null}
      {current === "loans" ? <Loans data={data} today={today} open={open} /> : null}
      {current === "interest" ? <InterestTab data={data} today={today} /> : null}
      {current === "somaFund" ? <SomaFundTab view={data.soma_fund_view} today={today} /> : null}
      {current === "interest" ? <Text style={[ui.small, { textAlign: "center", paddingHorizontal: 16 }]}>La tasa y la cuenta del interés se configuran en la web.</Text> : null}
    </>
  );
}

function HeroButton({ icon, label, onPress, gold }: { icon: "add" | "remove"; label: string; onPress: () => void; gold?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Registrar ${label.toLowerCase()}`} onPress={onPress} style={[st.heroButton, gold && { backgroundColor: brand.gold }]}>
      <Ionicons name={icon} size={20} color={gold ? brand.forestDeep : "#FFFFFF"} />
      <Text style={[st.heroButtonText, gold && { color: brand.forestDeep }]}>{label}</Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ por enviar
// Lo anotado sin internet: se lista tal cual, sin sumarlo a ningún saldo (el saldo lo da el
// servidor cuando llega). Si el servidor rechazó uno, se ve el motivo y se puede quitar.
function PendingCard({ items, today, onRemove }: { items: QueuedMovement[]; today: string; onRemove?: (id: string) => void }) {
  if (!items.length) return null;
  const failed = items.some((item) => item.error);
  return (
    <Card style={[{ gap: 10 }, st.pending]}>
      <Row style={{ gap: 10, alignItems: "center" }}>
        <View style={st.pendingIcon}>
          <Ionicons name={failed ? "alert-circle-outline" : "cloud-upload-outline"} size={20} color="#7A5B14" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[ui.label, { fontWeight: "800" }]}>Por enviar ({items.length})</Text>
          <Text style={ui.small}>Anotado sin internet. Se envía solo al volver la conexión; aún no cuenta en tu saldo.</Text>
        </View>
      </Row>
      {items.map((item) => {
        const income = item.body.kind === "income";
        return (
          <View key={item.id} style={st.pendingRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={ui.label} numberOfLines={2}>{item.body.description}</Text>
              <Text style={ui.small}>{longDay(item.body.occurredOn, today)}</Text>
              {item.error ? <Text style={st.pendingError}>No se pudo guardar: {item.error}</Text> : null}
            </View>
            <Text style={[st.pendingAmount, { color: income ? COLOR.income : COLOR.expense }]}>
              {income ? "+" : "−"}
              {money(item.body.amount)}
            </Text>
            {item.error && onRemove ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Quitar ${item.body.description}`} onPress={() => onRemove(item.id)} style={st.pendingRemove}>
                <Ionicons name="trash-outline" size={20} color="#B42318" />
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

// ------------------------------------------------------------------ movimientos
// Filtros de Movimientos, como la web: Gastos e Ingresos muestran uno por uno con su total (y sus
// categorías); el total y las categorías llegan calculados en `flows_view`, aquí solo se compara.
type MoveKind = "all" | "income" | "expense" | "groups";
type MoveFilter = { filter: MoveKind; category: string | null };
const ALL_MOVES: MoveFilter = { filter: "all", category: null };

function passes(row: FlowFields, moves: MoveFilter) {
  if (moves.filter === "all") return true;
  if (moves.filter === "groups") return false;
  return row.flow === moves.filter && (!moves.category || row.categoryKey === moves.category);
}

function MoveChips({ moves, onMoves, groups, flows }: { moves: MoveFilter; onMoves: (moves: MoveFilter) => void; groups: boolean; flows: boolean }) {
  const options: { id: MoveKind; label: string }[] = [
    { id: "all", label: "Todos" },
    ...(flows ? [{ id: "expense" as const, label: "Gastos" }, { id: "income" as const, label: "Ingresos" }] : []),
    ...(groups ? [{ id: "groups" as const, label: "Grupos" }] : []),
  ];
  if (options.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
      {options.map((option) => {
        const on = option.id === moves.filter;
        return (
          <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onMoves({ filter: option.id, category: null })} style={[st.tab, on && st.tabOn]}>
            <Text style={[st.tabText, on && st.tabTextOn]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** El total de los gastos (o ingresos) del mes, cuántos son y sus categorías para quedarse con una. */
function FlowCard({ breakdown, category, onCategory }: { breakdown: FlowBreakdown; category: string | null; onCategory: (key: string | null) => void }) {
  const income = breakdown.kind === "income";
  const color = income ? COLOR.income : COLOR.expense;
  const selected = category ? breakdown.categories.find((c) => c.key === category) : undefined;
  const amount = selected ? selected.amount : breakdown.total;
  const count = selected ? selected.count : breakdown.count;
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ gap: 12, alignItems: "center" }}>
        <View style={[st.flowIcon, { backgroundColor: `${color}1A` }]}>
          <Ionicons name={income ? "arrow-down" : "arrow-up"} size={20} color={color} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={ui.small} numberOfLines={1}>{selected ? selected.name : income ? "Total de ingresos" : "Total de gastos"}</Text>
          <Text style={[st.flowTotal, { color }]} numberOfLines={1} adjustsFontSizeToFit>{money(amount)}</Text>
          <Text style={ui.small}>
            {plural(count, income ? "ingreso" : "gasto", income ? "ingresos" : "gastos")}
            {selected && breakdown.total > 0 ? ` · ${Math.round(selected.share * 100)} % de ${money(breakdown.total)}` : ""}
          </Text>
        </View>
      </Row>
      {!selected && breakdown.others > 0 ? (
        <Text style={ui.small}>
          {income ? `Además entraron ${money(breakdown.others)} de interés del banco y abonos de préstamos.` : `Además salieron ${money(breakdown.others)} en préstamos a otros.`}
        </Text>
      ) : null}
      {breakdown.categories.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[{ key: null, name: "Todas", color: brand.ink, amount: null as number | null }, ...breakdown.categories].map((c) => {
            const on = c.key === category;
            return (
              <Pressable
                key={c.key ?? "all"}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={c.amount === null ? "Todas las categorías" : `${c.name}: ${money(c.amount)}`}
                onPress={() => onCategory(on ? null : c.key)}
                style={[st.chip, on && st.chipOn]}
              >
                {c.amount !== null ? <View style={[st.chipDot, { backgroundColor: c.color }]} /> : null}
                <Text style={[st.chipText, on && { color: "#FFFFFF" }]}>{c.name}</Text>
                {c.amount !== null ? <Text style={[st.chipAmount, on && { color: "rgba(255,255,255,0.8)" }]}>{money(c.amount)}</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </Card>
  );
}

type MovesProps = { data: MyFinance; today: string; onMonth: (delta: number) => void; moves: MoveFilter; onMoves: (moves: MoveFilter) => void };

/** Cómo se describe una fila del estado de cuenta: su categoría, o qué es (y si fue en efectivo). */
function rowSubtitle(row: StatementRow, account?: "bank" | "cash") {
  if (row.transfer) return row.account === "cash" ? (row.kind === "income" ? "Entró al efectivo" : "Salió del efectivo") : row.kind === "income" ? "Entró al banco" : "Salió del banco";
  const base = row.category ?? (row.kind === "income" ? "Ingreso" : "Gasto");
  return row.account === "cash" && account !== "cash" ? `${base} · Efectivo` : base;
}

function StatementLine({ row, account }: { row: StatementRow; account?: "bank" | "cash" }) {
  const color = row.transfer ? brand.muted : row.kind === "income" ? COLOR.income : COLOR.expense;
  return <Line color={color} title={row.description} subtitle={rowSubtitle(row, account)} value={`${row.kind === "income" ? "+" : "−"}${money(row.amount)}`} valueColor={color} />;
}

/** Gastos o Ingresos con efectivo: los de las dos cuentas, por día (llegan armados en `flows_view.days`). */
function flowDaysFor(data: MyFinance, moves: MoveFilter) {
  const days = data.cash_view && (moves.filter === "income" || moves.filter === "expense") ? data.flows_view?.days : undefined;
  return days?.map((day) => ({ ...day, rows: day.rows.filter((row) => passes(row, moves)) })).filter((day) => day.rows.length > 0) ?? null;
}

function FlowDays({ days, today }: { days: { day: string; rows: StatementRow[] }[]; today: string }) {
  if (!days.length) return <Empty title="Sin movimientos" text="Ningún movimiento coincide con el filtro." />;
  return (
    <>
      {days.map((day) => (
        <Card key={day.day} style={{ gap: 6 }}>
          <Text style={[ui.label, { fontWeight: "800" }]}>{longDay(day.day, today)}</Text>
          {day.rows.map((row) => <StatementLine key={row.id} row={row} />)}
        </Card>
      ))}
    </>
  );
}

/** Con efectivo, Movimientos tiene dos estados de cuenta: la cuenta del banco y el efectivo. */
function Movements(props: MovesProps) {
  const { data } = props;
  const [account, setAccount] = useState<"bank" | "cash">("bank");
  const cash = data.cash_view;
  const picker = cash ? (
    <View style={{ flexDirection: "row", gap: 10 }} accessibilityRole="tablist">
      {([
        { id: "bank" as const, label: "Cuenta del banco", icon: "business-outline" as const, value: cash.bank },
        { id: "cash" as const, label: "Efectivo", icon: "cash-outline" as const, value: cash.cash },
      ]).map((option) => {
        const on = account === option.id;
        return (
          <Pressable key={option.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setAccount(option.id)} style={[st.accountCard, on && st.accountCardOn]}>
            <Row style={{ gap: 6 }}>
              <Ionicons name={option.icon} size={15} color={on ? brand.gold : brand.muted} />
              <Text style={[ui.small, { fontWeight: "700" }, on && { color: brand.gold }]} numberOfLines={1}>{option.label}</Text>
            </Row>
            <Text style={[st.accountValue, on && { color: "#FFFFFF" }]} numberOfLines={1} adjustsFontSizeToFit>{money(option.value)}</Text>
          </Pressable>
        );
      })}
    </View>
  ) : null;
  const body = cash && account === "cash" ? <CashMovements {...props} cash={cash} /> : data.account_view ? <AccountMovements {...props} view={data.account_view} /> : <BankMovements {...props} />;
  return (
    <>
      {picker}
      {body}
    </>
  );
}

/** El estado de cuenta del efectivo: con lo que empezó el mes, lo que entró y salió, y cada movimiento. */
function CashMovements({ data, today, onMonth, moves, onMoves, cash }: MovesProps & { cash: CashView }) {
  const current = data.month >= today.slice(0, 7);
  const flows = data.flows_view;
  const breakdown = flows && (moves.filter === "income" || moves.filter === "expense") ? flows[moves.filter] : null;
  const flowDays = flowDaysFor(data, moves);
  const days = cash.statement.days;
  return (
    <>
      <MonthNav month={data.month} current={current} onMonth={onMonth} />
      {cash.monthStart !== null && cash.monthEnd !== null ? (
        <Card>
          <Row style={{ alignItems: "flex-start", gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={ui.small}>Efectivo al empezar</Text>
              <Text style={[st.metricValue, { color: brand.ink }]} numberOfLines={1} adjustsFontSizeToFit>{money(cash.monthStart)}</Text>
            </View>
            <View style={{ flex: 1, gap: 2, alignItems: "flex-end" }}>
              <Text style={ui.small}>{current ? "Efectivo hoy" : "Al cerrar"}</Text>
              <Text style={[st.metricValue, { color: brand.forest }]} numberOfLines={1} adjustsFontSizeToFit>{money(cash.monthEnd)}</Text>
            </View>
          </Row>
        </Card>
      ) : null}
      <Row style={{ gap: 12, alignItems: "stretch" }}>
        <Metric icon="arrow-down" color={COLOR.income} label="Entró" value={cash.income} />
        <Metric icon="arrow-up" color={COLOR.expense} label="Salió" value={cash.expense} />
      </Row>
      <MoveChips moves={moves} onMoves={onMoves} groups={false} flows={!!flows} />
      {breakdown ? <FlowCard breakdown={breakdown} category={moves.category} onCategory={(category) => onMoves({ ...moves, category })} /> : null}
      {flowDays ? (
        <FlowDays days={flowDays} today={today} />
      ) : days.length === 0 ? (
        <Empty title="Sin movimientos en efectivo" text="Al anotar un gasto o un ingreso, elige «Efectivo»." />
      ) : (
        days.map((day) => (
          <Card key={day.day} style={{ gap: 6 }}>
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <Text style={[ui.label, { fontWeight: "800", flexShrink: 1 }]}>{longDay(day.day, today)}</Text>
              {day.closing !== null ? <Text style={[ui.small, { marginLeft: 8 }]}>Quedó {money(day.closing)}</Text> : null}
            </Row>
            {day.rows.map((row) => <StatementLine key={row.id} row={row} account="cash" />)}
          </Card>
        ))
      )}
    </>
  );
}

function BankMovements({ data, today, onMonth, moves, onMoves }: MovesProps) {
  const view = data.statement_view;
  const current = data.month >= today.slice(0, 7);
  // Con grupos vinculados, el estado de cuenta es el de TODA la cuenta del banco (como la web).
  if (data.account_view) return <AccountMovements data={data} view={data.account_view} today={today} onMonth={onMonth} moves={moves} onMoves={onMoves} />;
  const flows = data.flows_view;
  const breakdown = flows && (moves.filter === "income" || moves.filter === "expense") ? flows[moves.filter] : null;
  const flowDays = flowDaysFor(data, moves);
  const days = (view?.days ?? []).map((day) => ({ ...day, rows: day.rows.filter((row) => passes(row, moves)) })).filter((day) => day.rows.length > 0);
  return (
    <>
      <MonthNav month={data.month} current={current} onMonth={onMonth} />
      <Row style={{ gap: 12, alignItems: "stretch" }}>
        <Metric icon="arrow-down" color={COLOR.income} label="Entró" value={Number(data.summary.income) || 0} />
        <Metric icon="arrow-up" color={COLOR.expense} label="Salió" value={Number(data.summary.expense) || 0} />
      </Row>
      <MoveChips moves={moves} onMoves={onMoves} groups={false} flows={!!flows} />
      {breakdown ? <FlowCard breakdown={breakdown} category={moves.category} onCategory={(category) => onMoves({ ...moves, category })} /> : null}
      {view?.interest && moves.filter === "all" ? <InterestLine interest={view.interest} /> : null}
      {flowDays ? (
        <FlowDays days={flowDays} today={today} />
      ) : days.length === 0 ? (
        <Empty
          title="Sin movimientos"
          text={view?.days.length ? "Ningún movimiento coincide con el filtro." : current ? "Usa los botones Gasto e Ingreso para anotar lo que pasa con tu dinero." : "Este mes no tiene movimientos."}
        />
      ) : (
        days.map((day) => (
          <Card key={day.day} style={{ gap: 6 }}>
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <Text style={[ui.label, { fontWeight: "800", flexShrink: 1 }]}>{longDay(day.day, today)}</Text>
              {day.closing !== null ? <Text style={[ui.small, { marginLeft: 8 }]}>Saldo {money(day.closing)}</Text> : null}
            </Row>
            {day.rows.map((row) => <StatementLine key={row.id} row={row} account="bank" />)}
          </Card>
        ))
      )}
    </>
  );
}

function MonthNav({ month, current, onMonth }: { month: string; current: boolean; onMonth: (delta: number) => void }) {
  return (
    <View style={st.monthNav}>
      <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" onPress={() => onMonth(-1)} style={st.monthArrow} hitSlop={6}>
        <Ionicons name="chevron-back" size={22} color={brand.forest} />
      </Pressable>
      <Text style={st.monthTitle}>{monthTitle(month)}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" disabled={current} onPress={() => onMonth(1)} style={[st.monthArrow, current && { opacity: 0.3 }]} hitSlop={6}>
        <Ionicons name="chevron-forward" size={22} color={brand.forest} />
      </Pressable>
    </View>
  );
}

function InterestLine({ interest }: { interest: { total: number; count: number } }) {
  return (
    <Card style={{ paddingVertical: 14 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Row style={{ flex: 1 }}>
          <Ionicons name="trending-up" size={20} color={COLOR.income} />
          <View style={{ flex: 1 }}>
            <Text style={ui.label}>Interés del banco</Text>
            <Text style={ui.small}>{plural(interest.count, "día", "días")} este mes</Text>
          </View>
        </Row>
        <Text style={[ui.amount, { color: COLOR.income }]}>+{money(interest.total)}</Text>
      </Row>
    </Card>
  );
}

/**
 * Estado de cuenta de toda la cuenta del banco (AccountMovementsPanel de la web): lo propio y
 * cada pago de los grupos vinculados, con el saldo de la cuenta y la multa al Fondo SOMA debajo.
 */
function AccountMovements({ data, view, today, onMonth, moves, onMoves }: Omit<MovesProps, "data"> & { data: MyFinance; view: AccountView }) {
  const current = data.month >= today.slice(0, 7);
  const filter = moves.filter;
  const flows = data.flows_view;
  const breakdown = flows && (filter === "income" || filter === "expense") ? flows[filter] : null;
  const flowDays = flowDaysFor(data, moves);
  const days = view.days
    .map((day) => ({ ...day, items: day.items.filter((item) => (filter === "groups" ? item.type === "group" : item.type === "personal" ? passes(item, moves) : filter === "all")) }))
    .filter((day) => day.items.length > 0);
  return (
    <>
      <MonthNav month={data.month} current={current} onMonth={onMonth} />
      <Card>
        <Text style={ui.small}>Toda la cuenta: tu dinero, la caja de los grupos y los Fondos de SOMA.</Text>
        <Row style={{ alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={ui.small}>Saldo al empezar</Text>
            <Text style={[st.metricValue, { color: brand.ink }]} numberOfLines={1} adjustsFontSizeToFit>{money(view.monthStart)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2, alignItems: "flex-end" }}>
            <Text style={ui.small}>{current ? "Saldo hoy" : "Saldo al cerrar"}</Text>
            <Text style={[st.metricValue, { color: brand.forest }]} numberOfLines={1} adjustsFontSizeToFit>{money(view.monthEnd)}</Text>
          </View>
        </Row>
      </Card>
      <Row style={{ gap: 12, alignItems: "stretch" }}>
        <Metric icon="arrow-down" color={COLOR.income} label="Entró" value={view.income} />
        <Metric icon="arrow-up" color={COLOR.expense} label="Salió" value={view.expense} />
      </Row>
      {view.groupsIncome > 0 || view.groupsExpense > 0 || view.somaFines > 0 ? (
        <Text style={[ui.small, { paddingHorizontal: 4 }]}>
          De los grupos: +{money(view.groupsIncome)} / −{money(view.groupsExpense)}
          {view.somaFines > 0 ? ` · ${money(view.somaFines)} de multas pasaron al Fondo SOMA (no cambian el saldo)` : ""}
        </Text>
      ) : null}
      {view.interest && filter === "all" ? <InterestLine interest={view.interest} /> : null}
      <MoveChips moves={moves} onMoves={onMoves} groups flows={!!flows} />
      {breakdown ? <FlowCard breakdown={breakdown} category={moves.category} onCategory={(category) => onMoves({ ...moves, category })} /> : null}
      {flowDays ? (
        <FlowDays days={flowDays} today={today} />
      ) : days.length === 0 ? (
        <Empty title="Sin movimientos" text={view.days.length ? "Ningún movimiento coincide con el filtro." : "Este mes no tiene movimientos."} />
      ) : (
        days.map((day) => (
          <Card key={day.day} style={{ gap: 6 }}>
            <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <Text style={[ui.label, { fontWeight: "800", flexShrink: 1 }]}>{longDay(day.day, today)}</Text>
              <Text style={[ui.small, { marginLeft: 8 }]}>Saldo {money(day.closing)}</Text>
            </Row>
            {day.items.map((item) => (
              <MovementLine key={item.id} item={item} />
            ))}
          </Card>
        ))
      )}
    </>
  );
}

// ------------------------------------------------------------------ planes
type Upcoming = { key: string; date: string; kind: "income" | "expense"; description: string; amount: number; repeats: boolean; plan?: Plan; obligation?: Obligation };

function Plans({ data, today, open }: { data: MyFinance; today: string; open: (dialog: Dialog) => void }) {
  const items: Upcoming[] = [
    ...data.obligations.map((o) => ({ key: `o${o.id}`, date: dateOnly(o.due_on), kind: o.kind, description: o.description, amount: Number(o.amount), repeats: o.frequency !== "one_time", obligation: o })),
    ...(data.plans ?? []).filter((p) => p.status === "planned").map((p) => ({ key: `p${p.id}`, date: dateOnly(p.planned_on), kind: p.kind, description: p.description, amount: Number(p.amount), repeats: false, plan: p })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return (
    <>
      <Row style={{ gap: 10 }}>
        <ActionButton icon="arrow-up" label="Por pagar" onPress={() => open({ type: "plan", kind: "expense" })} />
        <ActionButton icon="arrow-down" label="Por recibir" onPress={() => open({ type: "plan", kind: "income" })} />
      </Row>
      {items.length === 0 ? (
        <Empty title="Nada planificado" text="Anota lo que vas a pagar o recibir (arriendo, matrícula, sueldo) y te lo recordamos por WhatsApp." />
      ) : (
        items.map((item) => {
          const late = item.date < today;
          const income = item.kind === "income";
          return (
            <Card key={item.key} style={late ? { borderWidth: 1.5, borderColor: "#F2C4BC" } : undefined}>
              <Row style={{ alignItems: "flex-start" }}>
                <View style={[st.tag, { backgroundColor: income ? COLOR.receivable : COLOR.payable }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={ui.label}>{item.description}</Text>
                  <Text style={[ui.small, late && { color: "#B42318", fontWeight: "700" }]}>
                    {late ? "Atrasado · " : ""}
                    {income ? "Llega" : "Pagas"} el {longDay(item.date, today)}
                    {item.repeats ? " · se repite" : ""}
                  </Text>
                </View>
                <Text style={[ui.amount, { color: income ? COLOR.income : brand.ink }]}>{income ? "+" : ""}{money(item.amount)}</Text>
              </Row>
              <Row style={{ gap: 8, flexWrap: "wrap" }}>
                {item.obligation ? (
                  <>
                    <SmallButton primary label="Ya pagué" onPress={() => open({ type: "confirmObligation", obligation: item.obligation! })} />
                    <SmallButton label="Más tarde" onPress={() => open({ type: "postponeObligation", obligation: item.obligation! })} />
                    <SmallButton label="Quitar" danger onPress={() => open({ type: "deleteObligation", obligation: item.obligation! })} />
                  </>
                ) : (
                  <>
                    <SmallButton primary label={income ? "Ya lo recibí" : "Ya pagué"} onPress={() => open({ type: "completePlan", plan: item.plan! })} />
                    <SmallButton label="Editar" onPress={() => open({ type: "plan", kind: item.kind, plan: item.plan })} />
                    <SmallButton label="Cancelar" danger onPress={() => open({ type: "cancelPlan", plan: item.plan! })} />
                  </>
                )}
              </Row>
            </Card>
          );
        })
      )}
    </>
  );
}

// ------------------------------------------------------------------ metas
function Goals({ data, today, open }: { data: MyFinance; today: string; open: (dialog: Dialog) => void }) {
  const block = data.goals;
  if (!block) return <Empty title="Metas no disponibles" text="Intenta más tarde." />;
  return (
    <>
      <Card>
        <Row style={{ gap: 12, alignItems: "stretch" }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={ui.small}>Apartado para metas</Text>
            <Text style={[st.metricValue, { color: "#8A6A1F" }]} numberOfLines={1} adjustsFontSizeToFit>{money(block.totalSaved)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={ui.small}>Libre para usar</Text>
            <Text style={[st.metricValue, { color: brand.forest }]} numberOfLines={1} adjustsFontSizeToFit>{money(Math.max(block.free, 0))}</Text>
          </View>
        </Row>
        {block.shortfall > 0 ? <Text style={ui.fine}>Tu saldo bajó de lo apartado: faltan {money(block.shortfall)} para cubrir tus metas.</Text> : null}
      </Card>
      <ActionButton icon="flag-outline" label="Nueva meta" onPress={() => open({ type: "goal" })} />
      {block.goals.length === 0 ? (
        <Empty title="Sin metas todavía" text="Aparta dinero para algo (Navidad, útiles, emergencias) sin sacarlo de tu cuenta." />
      ) : (
        block.goals.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} open={open} />)
      )}
    </>
  );
}

function GoalCard({ goal, today, open }: { goal: Goal; today: string; open: (dialog: Dialog) => void }) {
  const p = goal.plan;
  const pct = Math.round(p.progress * 100);
  return (
    <Card>
      <Row style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={ui.label}>{goal.name}</Text>
          <Text style={ui.small}>
            {p.achieved ? "¡Meta cumplida!" : `Te faltan ${money(p.remaining)}`}
            {goal.target_on ? ` · para el ${longDay(dateOnly(goal.target_on), today)}` : ""}
          </Text>
        </View>
        <Text style={[ui.amount, { color: "#8A6A1F" }]}>{pct} %</Text>
      </Row>
      <Bar pct={Math.min(pct, 100)} color={brand.gold} track="#EFE7D1" />
      <Text style={ui.text}>
        {money(p.saved)} de {money(Number(goal.target_amount))}
        {!p.achieved && p.perMonth ? ` · aparta ${money(p.perMonth)} al mes` : ""}
      </Text>
      {p.late ? <Text style={ui.fine}>La fecha ya pasó: puedes cambiarla en Editar.</Text> : null}
      <Row style={{ gap: 8, flexWrap: "wrap" }}>
        {!p.achieved ? <SmallButton primary label="Apartar" onPress={() => open({ type: "goalMove", goal, kind: "deposit" })} /> : null}
        {p.saved > 0 ? <SmallButton label="Sacar" onPress={() => open({ type: "goalMove", goal, kind: "withdrawal" })} /> : null}
        <SmallButton label="Editar" onPress={() => open({ type: "goal", goal })} />
        <SmallButton label="Archivar" danger onPress={() => open({ type: "archiveGoal", goal })} />
      </Row>
    </Card>
  );
}

// ------------------------------------------------------------------ me deben
function Loans({ data, today, open }: { data: MyFinance; today: string; open: (dialog: Dialog) => void }) {
  const active = data.loans.filter((loan) => Number(loan.outstanding_amount) > 0);
  return (
    <>
      <ActionButton icon="hand-left-outline" label="Le presté a alguien" onPress={() => open({ type: "loan" })} />
      {active.length === 0 ? (
        <Empty title="Nadie te debe" text="Si le prestas dinero a alguien, anótalo aquí y registra cada abono." />
      ) : (
        active.map((loan) => <LoanCard key={loan.id} loan={loan} today={today} open={open} />)
      )}
    </>
  );
}

function LoanCard({ loan, today, open }: { loan: PersonalLoan; today: string; open: (dialog: Dialog) => void }) {
  const outstanding = Number(loan.outstanding_amount);
  return (
    <Card style={loan.reminder_due ? { borderWidth: 1.5, borderColor: "#D9C9F2" } : undefined}>
      <Row style={{ alignItems: "flex-start" }}>
        <View style={[st.tag, { backgroundColor: COLOR.receivable }]} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={ui.label}>{loan.borrower_name}</Text>
          <Text style={ui.small}>
            Le prestaste {money(Number(loan.original_amount))} el {longDay(dateOnly(loan.lent_on), today)}
            {loan.description ? ` · ${loan.description}` : ""}
          </Text>
          {loan.reminder_due ? <Text style={[ui.small, { color: COLOR.receivable, fontWeight: "700" }]}>Ya es momento de cobrar</Text> : null}
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={ui.small}>Te debe</Text>
          <Text style={[ui.amount, { color: COLOR.receivable }]}>{money(outstanding)}</Text>
        </View>
      </Row>
      {loan.payments.length ? (
        <Text style={ui.small}>
          {plural(loan.payments.length, "abono", "abonos")} · el último el {longDay(dateOnly(loan.payments[0].paid_on), today)}
        </Text>
      ) : null}
      <Row style={{ gap: 8, flexWrap: "wrap" }}>
        <SmallButton primary label="Me devolvió" onPress={() => open({ type: "loanPayment", loan })} />
        <SmallButton label="Recordar después" onPress={() => open({ type: "postponeLoan", loan })} />
      </Row>
    </Card>
  );
}

// ------------------------------------------------------------------ piezas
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

function ActionButton({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={st.action}>
      <Ionicons name={icon} size={19} color={brand.forest} />
      <Text style={st.actionText}>{label}</Text>
    </Pressable>
  );
}

function SmallButton({ label, onPress, primary, danger }: { label: string; onPress: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[st.small, primary && st.smallPrimary]}>
      <Text style={[st.smallText, primary && { color: "#FFFFFF" }, danger && { color: "#B42318" }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  heroLink: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginTop: 6, alignSelf: "flex-start" },
  heroLinkText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  accountCard: { flex: 1, minHeight: 64, gap: 4, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "rgba(19,37,26,0.08)" },
  accountCardOn: { backgroundColor: brand.forest, borderColor: brand.forest },
  accountValue: { fontFamily: display, fontSize: 19, color: brand.ink },
  flowIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  flowTotal: { fontFamily: display, fontSize: 28 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: "#F1EFE7" },
  chipOn: { backgroundColor: brand.ink },
  chipDot: { width: 9, height: 9, borderRadius: 5 },
  chipText: { fontSize: 14, fontWeight: "700", color: brand.ink },
  chipAmount: { fontSize: 13, color: brand.muted },
  pending: { backgroundColor: "#FBF1DD", borderWidth: 1, borderColor: "#EAD7A6" },
  pendingIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: "#F3E2B8", alignItems: "center", justifyContent: "center" },
  pendingRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: "#EAD7A6" },
  pendingAmount: { fontFamily: display, fontSize: 16 },
  pendingError: { color: "#B42318", fontSize: 13, fontWeight: "600", marginTop: 2 },
  pendingRemove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  heroButton: { flex: 1, minHeight: 50, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.14)" },
  heroButtonText: { fontFamily: display, fontSize: 17, color: "#FFFFFF" },
  // Siete secciones no caben a lo ancho: una fila que se desliza, como las pestañas de la web en el celular.
  tabsWrap: { marginHorizontal: -16, flexGrow: 0 },
  tabs: { paddingHorizontal: 16, gap: 8 },
  tab: { minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, backgroundColor: "#EBE8DE" },
  tabOn: { backgroundColor: brand.forest },
  tabText: { fontSize: 14, fontWeight: "700", color: brand.muted },
  tabTextOn: { color: "#FFFFFF" },
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthArrow: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  monthTitle: { fontFamily: display, fontSize: 20, color: brand.ink, textTransform: "capitalize" },
  metricIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  metricValue: { fontFamily: display, fontSize: 22 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  tag: { width: 6, alignSelf: "stretch", borderRadius: 3, minHeight: 36 },
  action: { flex: 1, minHeight: 52, borderRadius: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#FFFFFF", borderWidth: 1.5, borderColor: brand.forest, paddingHorizontal: 10 },
  actionText: { fontFamily: display, fontSize: 16, color: brand.forest, textAlign: "center", flexShrink: 1 },
  // Los botones de una tarjeta se reparten el ancho: ninguno queda solo en una segunda fila.
  small: { flexGrow: 1, flexBasis: 0, minWidth: 72, minHeight: 44, borderRadius: 14, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#F1EFE7" },
  smallPrimary: { backgroundColor: brand.forest },
  smallText: { fontSize: 15, fontWeight: "700", color: brand.forest, textAlign: "center" },
});
