import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ApiError, type Session } from "../api";
import { brand, display } from "../brand";
import Tap from "../components/Tap";
import DotTexture from "../components/DotTexture";
import { loadWithCopy, peekCopy } from "../offline/store";
import { longDay, money, periodName, plural, shortDay } from "../member/format";
import { BigMoney, Card, Empty, Row, s as ui } from "../member/ui";
import { type ChargeLine } from "../member/types";
import { cashMemberRequest, cashRequest, filterCash, initials, type CashMemberDetail, type CashMemberRow, type CashView } from "./types";

// Caja nativa (docs/app-nativa.md → «Caja nativa»): a quién cobrar hoy, dibujado por la app en vez
// de la web. Todo el dinero viene calculado del servidor (mobileCashView.ts, las mismas funciones
// del panel del socio). Registrar un pago sigue en el panel web de ese socio (`onPay`), que al
// cerrarse devuelve aquí y la lista se refresca (`refreshKey`).
type Props = {
  session: Session;
  slug: string;
  /** Cambia cuando la lista debe pedirse de nuevo (al volver del panel de pago). */
  refreshKey: number;
  onPay: (memberId: string) => void;
  onSessionEnd: () => void;
};
type Filter = "all" | "overdue" | "clear";

function useCopy<T>(session: Session, request: { path: string; key: string } | null, refreshKey: number, onSessionEnd: () => void) {
  const userId = session.user.id;
  const [data, setData] = useState<T | null>(() => (request ? peekCopy<T>(userId, request.key)?.data ?? null : null));
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Otro socio en la misma hoja: se ve su copia (si hay) en vez de la del anterior.
  const [shownKey, setShownKey] = useState(request?.key);
  if (shownKey !== request?.key) {
    setShownKey(request?.key);
    setData(request ? peekCopy<T>(userId, request.key)?.data ?? null : null);
  }
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const path = request?.path;
  const key = request?.key;
  const load = useCallback(async () => {
    if (!path || !key) return;
    try {
      const value = await loadWithCopy<T>(path, session, key, (copy) => alive.current && setData((current) => current ?? copy.data));
      if (alive.current) {
        setData(value.data);
        setError("");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionEnd();
      else if (alive.current) setError(err instanceof Error ? err.message : "No se pudo cargar la caja.");
    }
  }, [path, key, session, onSessionEnd]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  const refresh = () => {
    setRefreshing(true);
    void load().finally(() => alive.current && setRefreshing(false));
  };
  return { data, error, refreshing, refresh };
}

export default function NativeCash({ session, slug, refreshKey, onPay, onSessionEnd }: Props) {
  const { data, error, refreshing, refresh } = useCopy<CashView>(session, cashRequest(slug), refreshKey, onSessionEnd);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<CashMemberRow | null>(null);
  const rows = useMemo(() => (data ? filterCash(data.members, query, filter) : []), [data, query, filter]);

  if (!data)
    return (
      <View style={st.center}>
        {error ? (
          <>
            <Text style={[ui.text, { textAlign: "center" }]}>{error}</Text>
            <Tap accessibilityRole="button" onPress={refresh} style={st.primary}>
              <Text style={st.primaryText}>Reintentar</Text>
            </Tap>
          </>
        ) : (
          <ActivityIndicator color={brand.forest} size="large" />
        )}
      </View>
    );
  const t = data.totals;
  return (
    <>
      <FlatList
        style={st.screen}
        contentContainerStyle={st.content}
        data={rows}
        keyExtractor={(row) => row.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[brand.forest]} />}
        ItemSeparatorComponent={() => <View style={st.separator} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 12 }}>
            {error ? <Text style={st.error}>{error}</Text> : null}
            <View style={st.hero}>
              <DotTexture />
              <Text style={st.heroEyebrow}>POR COBRAR HOY</Text>
              <BigMoney value={t.overdueTotal} light />
              <Text style={st.heroText}>
                {t.overdueMembers === 0
                  ? "Nadie está atrasado. ¡Todo el grupo al día!"
                  : `${plural(t.overdueMembers, "socio atrasado", "socios atrasados")}${t.overdueFines > 0 ? ` · ${money(t.overdueFines)} son multas` : ""}`}
              </Text>
              <View style={st.heroStats}>
                <Stat label="Abierto en el año" value={money(t.openTotal)} />
                <Stat label="Al día" value={`${t.clearMembers} de ${t.members}`} />
              </View>
            </View>
            <View style={st.search}>
              <Ionicons name="search" size={20} color={brand.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Buscar socio"
                placeholderTextColor="#8A958D"
                style={st.searchInput}
                returnKeyType="search"
                autoCorrect={false}
                accessibilityLabel="Buscar socio"
              />
              {query ? (
                <Tap accessibilityRole="button" accessibilityLabel="Borrar búsqueda" onPress={() => setQuery("")} hitSlop={10}>
                  <Ionicons name="close-circle" size={20} color={brand.muted} />
                </Tap>
              ) : null}
            </View>
            <View style={st.chips} accessibilityRole="tablist">
              {(
                [
                  ["all", `Todos · ${t.members}`],
                  ["overdue", `Atrasados · ${t.overdueMembers}`],
                  ["clear", `Al día · ${t.clearMembers}`],
                ] as const
              ).map(([key, label]) => (
                <Tap key={key} accessibilityRole="tab" accessibilityState={{ selected: filter === key }} onPress={() => setFilter(key)} style={[st.chip, filter === key && st.chipOn]}>
                  <Text style={[st.chipText, filter === key && st.chipTextOn]}>{label}</Text>
                </Tap>
              ))}
            </View>
          </View>
        }
        ListEmptyComponent={
          query ? (
            <Empty title="Nadie con ese nombre" text="Prueba con otro apellido o nombre." />
          ) : (
            <Empty title={filter === "overdue" ? "Nadie atrasado" : "Sin socios aquí"} text={filter === "overdue" ? "Todo el grupo está al día." : undefined} />
          )
        }
        renderItem={({ item }) => <MemberRow row={item} today={data.today} onPress={() => setOpen(item)} />}
      />
      <MemberSheet
        session={session}
        slug={slug}
        row={open}
        refreshKey={refreshKey}
        onClose={() => setOpen(null)}
        onPay={(id) => {
          setOpen(null);
          onPay(id);
        }}
        onSessionEnd={onSessionEnd}
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={st.statLabel}>{label}</Text>
      <Text style={st.statValue}>{value}</Text>
    </View>
  );
}

const STATE = {
  overdue: { color: "#C2412D", wash: "#FBE9E5" },
  due: { color: brand.gold, wash: brand.goldWash },
  clear: { color: "#2E7D4F", wash: "#E6F2EA" },
} as const;

function MemberRow({ row, today, onPress }: { row: CashMemberRow; today: string; onPress: () => void }) {
  const tone = STATE[row.state];
  const detail =
    row.state === "overdue"
      ? `Atrasado desde el ${shortDay(row.overdueSince ?? today)} · ${plural(row.overdueCount, "valor", "valores")}`
      : row.next
        ? `Próximo pago el ${shortDay(row.next.dueDay)}`
        : "Al día con todo";
  const amount = row.state === "overdue" ? row.overdueTotal : row.next?.total ?? 0;
  return (
    <Tap accessibilityRole="button" accessibilityLabel={`${row.name}. ${detail}`} onPress={onPress} style={st.row}>
      <View style={[st.avatar, { backgroundColor: tone.wash }]}>
        <Text style={[st.avatarText, { color: tone.color }]}>{initials(row.name)}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={st.name}>{row.name}</Text>
        <Text style={[st.detail, row.state === "overdue" && { color: tone.color, fontWeight: "700" }]}>{detail}</Text>
        {row.status !== "active" || row.isSoma ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            {row.status === "suspended" ? <Badge text="Suspendido" /> : row.status === "settled" ? <Badge text="Liquidado" /> : null}
            {row.isSoma ? <Badge text="SOMA" /> : null}
          </View>
        ) : null}
      </View>
      {row.state === "clear" ? (
        <Ionicons name="checkmark-circle" size={24} color={tone.color} accessibilityLabel="al día" />
      ) : (
        <Text style={[st.amount, row.state === "overdue" && { color: tone.color }]}>{money(amount)}</Text>
      )}
      <Ionicons name="chevron-forward" size={18} color="#A8B0AA" />
    </Tap>
  );
}

function Badge({ text }: { text: string }) {
  return (
    <View style={st.badge}>
      <Text style={st.badgeText}>{text}</Text>
    </View>
  );
}

function MemberSheet({
  session,
  slug,
  row,
  refreshKey,
  onClose,
  onPay,
  onSessionEnd,
}: {
  session: Session;
  slug: string;
  row: CashMemberRow | null;
  refreshKey: number;
  onClose: () => void;
  onPay: (id: string) => void;
  onSessionEnd: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { data, error } = useCopy<CashMemberDetail>(session, row ? cashMemberRequest(slug, row.id) : null, refreshKey, onSessionEnd);
  const view = data && data.member.id === row?.id ? data.view : null;
  return (
    <Modal visible={!!row} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={st.sheet}>
        <View style={[st.sheetTop, { paddingTop: 6 + insets.top }]}>
          <Tap accessibilityRole="button" accessibilityLabel="Volver a la caja" onPress={onClose} style={st.iconButton} hitSlop={6}>
            <Ionicons name="arrow-back" size={24} color={brand.forest} />
          </Tap>
          <Text style={st.sheetTitle}>{row?.name}</Text>
        </View>
        {!view ? (
          <View style={st.center}>{error ? <Text style={ui.text}>{error}</Text> : <ActivityIndicator color={brand.forest} size="large" />}</View>
        ) : (
          <ScrollView contentContainerStyle={[st.content, { paddingBottom: 24 }]}>
            <View style={st.hero}>
              <DotTexture />
              <Text style={st.heroEyebrow}>{view.due.overdueTotal > 0 ? "ATRASADO HOY" : "DEBE HOY"}</Text>
              <BigMoney value={view.due.overdueTotal} light />
              <Text style={st.heroText}>
                {view.due.overdueTotal > 0
                  ? `Desde el ${longDay(view.due.overdueSince ?? view.today)}${view.due.finePerDay > 0 ? ` · la multa sube ${money(view.due.finePerDay)} cada día` : ""}`
                  : view.due.next
                    ? `Al día. Próximo pago: ${money(view.due.next.total)} el ${longDay(view.due.next.dueDay, view.today)}.`
                    : "Al día con todo en este grupo."}
              </Text>
              <View style={st.heroStats}>
                <Stat label="Ahorrado" value={money(view.savings.saved)} />
                <Stat label="Abierto en el año" value={money(view.due.total)} />
              </View>
            </View>
            {view.loans
              .filter((loan) => loan.remaining > 0)
              .map((loan) => (
                <Card key={loan.id} style={{ gap: 6 }}>
                  <Text style={ui.eyebrow}>Préstamo de {money(loan.original)}</Text>
                  <Text style={ui.label}>{loanLeftText(loan.capitalLeft, loan.interestLeft)}</Text>
                  <Text style={ui.small}>
                    {plural(loan.installmentsLeft, "cuota pendiente", "cuotas pendientes")}
                    {loan.overdueInstallments > 0 ? ` · ${plural(loan.overdueInstallments, "atrasada", "atrasadas")}` : ""}
                  </Text>
                </Card>
              ))}
            {view.due.groups.length === 0 ? (
              <Empty title="No debe nada" text="Está al día con todo lo de este grupo." />
            ) : (
              view.due.groups.map((group) => (
                <Card key={group.key}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={[ui.title, { fontSize: 18, flex: 1 }, group.overdue && { color: "#C2412D" }]}>
                      {group.overdue ? "Atrasado" : `Vence el ${longDay(group.dueDay ?? view.today, view.today)}`}
                    </Text>
                    <Text style={[ui.amount, group.overdue && { color: "#C2412D" }]}>{money(group.total)}</Text>
                  </Row>
                  {group.lines.map((line) => (
                    <Line key={line.id} line={line} />
                  ))}
                </Card>
              ))
            )}
          </ScrollView>
        )}
        {row ? (
          <View style={[st.footer, { paddingBottom: 12 + insets.bottom }]}>
            <Tap accessibilityRole="button" onPress={() => onPay(row.id)} style={[st.primary, { alignSelf: "stretch" }]}>
              <Ionicons name="cash-outline" size={20} color="#FFFFFF" />
              <Text style={st.primaryText}>Registrar pago</Text>
            </Tap>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export function loanLeftText(capital: number, interest: number) {
  const parts = [capital > 0 ? `${money(capital)} de capital` : "", interest > 0 ? `${money(interest)} de interés` : ""].filter(Boolean);
  return parts.length ? `Le falta ${parts.join(" y ")}` : "Préstamo pagado";
}

function Line({ line }: { line: ChargeLine }) {
  return (
    <View style={st.line}>
      <View style={[st.tag, { backgroundColor: line.color }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.label}>{line.label}</Text>
        <Text style={ui.small}>
          {periodName(line.period)}
          {line.partial ? " · abonado en parte" : ""}
        </Text>
        {line.fine > 0 ? <Text style={ui.fine}>+{money(line.fine)} de multa · {plural(line.daysOverdue, "día", "días")} de atraso</Text> : null}
      </View>
      <Text style={ui.amount}>{money(line.amount)}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: brand.paper },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: brand.paper },
  error: { color: "#B42318", fontSize: 14, fontWeight: "600" },
  hero: { backgroundColor: brand.forest, borderRadius: 26, padding: 20, overflow: "hidden", gap: 6 },
  heroEyebrow: { color: brand.gold, fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  heroText: { color: "rgba(255,255,255,0.88)", fontSize: 15, lineHeight: 21 },
  heroStats: { flexDirection: "row", gap: 12, marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.16)" },
  statLabel: { color: "rgba(255,255,255,0.7)", fontSize: 12, fontWeight: "700" },
  statValue: { color: "#FFFFFF", fontFamily: display, fontSize: 18 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 14, minHeight: 50, borderWidth: 1, borderColor: brand.line },
  searchInput: { flex: 1, fontSize: 16, color: brand.ink, paddingVertical: 10 },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { borderRadius: 999, paddingHorizontal: 14, minHeight: 40, justifyContent: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: brand.line },
  chipOn: { backgroundColor: brand.forest, borderColor: brand.forest },
  chipText: { fontSize: 14, fontWeight: "700", color: brand.muted },
  chipTextOn: { color: "#FFFFFF" },
  separator: { height: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#FFFFFF", borderRadius: 20, padding: 14, minHeight: 72 },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: display, fontSize: 16 },
  name: { fontSize: 16, fontWeight: "700", color: brand.ink },
  detail: { fontSize: 13, color: brand.muted },
  amount: { fontFamily: display, fontSize: 18, color: brand.ink },
  badge: { backgroundColor: "#EFEDE5", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 12, fontWeight: "700", color: brand.muted },
  sheet: { flex: 1, backgroundColor: brand.paper },
  sheetTop: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#FFFFFF", paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderColor: brand.line },
  sheetTitle: { flex: 1, fontFamily: display, fontSize: 19, color: brand.ink },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  tag: { width: 6, alignSelf: "stretch", borderRadius: 3 },
  footer: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderColor: brand.line },
  primary: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: brand.forest, borderRadius: 16, minHeight: 54, paddingHorizontal: 22 },
  primaryText: { color: "#FFFFFF", fontWeight: "800", fontSize: 17 },
});
