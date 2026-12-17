import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, display } from "../../brand";
import { longDay, money, monthLong, plural, shortDay } from "../format";
import { BigMoney, Bar, Card, Empty, Eyebrow, Hero, Row, s as ui } from "../ui";
import type { Dialog } from "./forms";
import { MovementLine } from "./Movement";
import type { MyFinance, OverviewView, SomaFundView } from "./types";

// Resumen, Interés y Fondos de SOMA de «Mis finanzas»: lo mismo que la web (Overview.tsx,
// InterestPanel.tsx, SomaFundPanel.tsx), ya calculado en el gateway (mobilePersonalView.ts).
// Aquí no se suma nada: anchos y alturas también llegan listos.

export const COLOR = { income: "#2E7D4F", expense: "#C2412D", payable: "#B7791F", receivable: "#7C5CBF", interest: "#0F766E" };
const PART_COLOR = { own: "#F6F5F0", groups: brand.gold, soma: "#9FD3AE" } as const;

const monthTitle = (month: string) => `${monthLong(Number(month.slice(5, 7)) - 1)} ${month.slice(0, 4)}`;
const signed = (value: number) => `${value >= 0 ? "+" : "−"}${money(Math.abs(value))}`;

// ------------------------------------------------------------------ héroe
/** «Total bajo gestión» en tres partes (dinero propio, grupos y Fondos de SOMA) o «Tu saldo». */
export function BalanceHero({ data, view, onSomaFund, actions }: { data: MyFinance; view?: OverviewView; onSomaFund: () => void; actions: React.ReactNode }) {
  const hero = view?.hero;
  const withGroups = !!hero?.withGroups;
  return (
    <Hero>
      <Eyebrow light>{withGroups ? "Total bajo gestión" : "Tu saldo"}</Eyebrow>
      <BigMoney value={hero ? hero.total : Number(data.summary.personal_balance) || 0} light size={44} />
      <Text style={[ui.heroText, { fontSize: 14 }]}>
        {withGroups ? "Tu dinero, la caja de los grupos que administras y los Fondos de SOMA." : "Lo que tienes hoy, según tus movimientos."}
      </Text>
      {hero && hero.history.length > 1 ? (
        <View style={{ marginTop: 8, gap: 4 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={st.heroSmall}>{hero.historyLabel ?? (withGroups ? "Tu dinero personal" : "Tu saldo")} desde {hero.since ? shortDay(hero.since) : ""}</Text>
            <Text style={[st.heroSmall, { fontWeight: "800", color: hero.change >= 0 ? "#9FD3AE" : "#F4B4BE" }]}>{signed(hero.change)}</Text>
          </Row>
          <View style={st.spark} accessibilityLabel={`${hero.historyLabel ?? "Tu saldo"}: pasó de ${money(hero.history[0].balance)} a ${money(hero.history[hero.history.length - 1].balance)}.`}>
            {hero.history.map((point) => (
              <View key={point.date} style={[st.sparkBar, { height: `${Math.round(point.height * 100)}%` }]} />
            ))}
          </View>
        </View>
      ) : null}
      {hero?.split && !withGroups ? (
        <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }} accessibilityLabel={`En el banco ${money(hero.split.bank)}, en efectivo ${money(hero.split.cash)}`}>
          {[
            { icon: "business-outline" as const, label: "En el banco", value: hero.split.bank },
            { icon: "cash-outline" as const, label: "En efectivo", value: hero.split.cash },
          ].map((box) => (
            <View key={box.label} style={st.splitBox}>
              <Row style={{ gap: 6 }}>
                <Ionicons name={box.icon} size={14} color="rgba(246,245,240,0.75)" />
                <Text style={st.heroSmall}>{box.label}</Text>
              </Row>
              <Text style={st.partValue} numberOfLines={1} adjustsFontSizeToFit>{money(box.value)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {withGroups && hero ? (
        <View style={{ marginTop: 10, gap: 10 }}>
          <View style={st.parts} accessibilityLabel={hero.parts.map((p) => `${p.label} ${money(p.value)}`).join(", ")}>
            {hero.parts.map((part) => (
              <View key={part.key} style={{ flex: part.share, backgroundColor: PART_COLOR[part.key] }} />
            ))}
          </View>
          <View style={st.partList}>
            {hero.parts.map((part) => {
              const tappable = part.key === "soma" && part.value > 0;
              const body = (
                <>
                  {/* La etiqueta ocupa siempre dos líneas: así los tres montos quedan en la misma fila. */}
                  <View style={st.partLabel}>
                    <View style={[st.partDot, { backgroundColor: PART_COLOR[part.key] }]} />
                    <Text style={[st.heroSmall, { flex: 1 }]} numberOfLines={2}>
                      {part.label}
                    </Text>
                  </View>
                  <Text style={[st.partValue, tappable && { textDecorationLine: "underline" }]} numberOfLines={1} adjustsFontSizeToFit>
                    {money(part.value)}
                  </Text>
                  {part.key === "own" && hero.split ? (
                    <Text style={[st.heroSmall, { fontSize: 12 }]} numberOfLines={2}>
                      {money(hero.split.bank)} banco · {money(hero.split.cash)} efectivo
                    </Text>
                  ) : null}
                </>
              );
              return tappable ? (
                <Pressable key={part.key} accessibilityRole="button" accessibilityHint="Ver los Fondos de SOMA" onPress={onSomaFund} style={st.part}>
                  {body}
                </Pressable>
              ) : (
                <View key={part.key} style={st.part}>
                  {body}
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
      {actions}
    </Hero>
  );
}

// ------------------------------------------------------------------ últimos movimientos
/** Como el Resumen de la web: con grupos vinculados, los de toda la cuenta (pagos de los grupos incluidos). */
function Recent({ recent, onAll }: { recent: NonNullable<OverviewView["recent"]>; onAll: () => void }) {
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Eyebrow>Últimos movimientos</Eyebrow>
        <Pressable accessibilityRole="button" onPress={onAll} hitSlop={8} style={st.linkButton}>
          <Text style={st.link}>Ver todos</Text>
        </Pressable>
      </Row>
      <Text style={[ui.small, { marginTop: -6 }]}>{recent.wholeAccount ? "De toda la cuenta, con el saldo que dejó cada uno." : "Con el saldo que dejó cada uno."}</Text>
      {recent.items.length === 0 && !recent.interest ? <Text style={ui.text}>Aún no hay movimientos este mes.</Text> : null}
      {recent.items.map((item) => (
        <MovementLine key={item.id} item={item} />
      ))}
      {recent.interest ? (
        <View style={st.recentInterest}>
          <View style={[st.recentIcon, { backgroundColor: `${COLOR.interest}1A` }]}>
            <Ionicons name="trending-up" size={18} color={COLOR.interest} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={ui.label}>Interés del mes</Text>
            <Text style={ui.small}>{plural(recent.interest.count, "día", "días")}</Text>
          </View>
          <Text style={[ui.amount, { color: COLOR.interest }]}>+{money(recent.interest.total)}</Text>
        </View>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ resumen
export function Summary({ data, today, open, onTab, onFlow }: { data: MyFinance; today: string; open: (dialog: Dialog) => void; onTab: (tab: "movements" | "plans" | "loans" | "interest" | "goals") => void; onFlow?: (kind: "income" | "expense", category?: string) => void }) {
  const view = data.overview_view;
  if (!view) return <Empty title="Resumen no disponible" text="Desliza hacia abajo para actualizar." />;
  const month = view.month;
  const goals = data.goals;
  return (
    <>
      <Card>
        <Eyebrow>¿Cómo va tu mes?</Eyebrow>
        <Text style={[ui.small, { textTransform: "capitalize", marginTop: -6 }]}>{monthTitle(data.month)}</Text>
        {/* Tocar «Entró», «Salió» o una categoría abre Movimientos con solo esos y su total. */}
        <FlowRow label="Entró" hint={month.interest > 0 ? `con ${money(month.interest)} de interés` : null} value={month.income} share={month.incomeShare} color={COLOR.income} onPress={onFlow ? () => onFlow("income") : undefined} />
        <FlowRow label="Salió" value={month.expense} share={month.expenseShare} color={COLOR.expense} onPress={onFlow ? () => onFlow("expense") : undefined} />
        <View style={[st.net, { backgroundColor: month.net >= 0 ? "#E4F1E7" : "#FBE7E3" }]}>
          <Text style={{ fontSize: 15, color: month.net >= 0 ? brand.forest : "#9B2C1C" }}>
            {month.net >= 0 ? "Te quedan " : "Gastaste más de lo que entró: "}
            <Text style={{ fontWeight: "800" }}>{signed(month.net)}</Text>
            {month.net >= 0 ? " este mes." : "."}
          </Text>
        </View>
        <Text style={[ui.label, { marginTop: 6 }]}>¿En qué se fue?</Text>
        {month.categories.length ? (
          month.categories.map((c) => (
            <Pressable
              key={c.key}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}: ${money(c.amount)}. Ver estos gastos`}
              disabled={!onFlow}
              onPress={() => onFlow?.("expense", c.key)}
              style={({ pressed }) => [{ gap: 4, paddingVertical: 2 }, pressed && { opacity: 0.6 }]}
            >
              <Row style={{ justifyContent: "space-between" }}>
                <Text style={[ui.text, { flex: 1, color: brand.ink }]}>{c.name}</Text>
                <Text style={ui.text}>
                  <Text style={{ fontWeight: "800", color: brand.ink }}>{money(c.amount)}</Text> · {Math.round(c.share * 100)} %
                </Text>
                {onFlow ? <Ionicons name="chevron-forward" size={16} color={brand.muted} /> : null}
              </Row>
              <Bar pct={Math.max(c.width * 100, 2)} color="#E58A7A" track="#F3EFE6" height={8} />
            </Pressable>
          ))
        ) : (
          <Text style={ui.text}>Aún no hay gastos este mes.</Text>
        )}
      </Card>

      <Row style={{ gap: 12, alignItems: "stretch" }}>
        <Stat icon="receipt-outline" color={COLOR.payable} label="Por pagar" value={view.payables.total} hint={view.payables.count ? plural(view.payables.count, "pago pendiente", "pagos pendientes") : "Sin pagos pendientes"} onPress={() => onTab("plans")} />
        <Stat icon="hand-left-outline" color={COLOR.receivable} label="Por cobrar" value={view.receivables.total} hint={view.receivables.count ? plural(view.receivables.count, "préstamo activo", "préstamos activos") : "Nadie te debe"} onPress={() => onTab("loans")} />
      </Row>

      <Card>
        <Eyebrow>Requiere atención</Eyebrow>
        {view.attention.length === 0 ? (
          <Row>
            <Ionicons name="checkmark-circle" size={22} color={brand.forest} />
            <Text style={[ui.text, { flex: 1 }]}>Todo al día: no tienes pagos vencidos ni cobros por recordar.</Text>
          </Row>
        ) : (
          view.attention.map((item) => {
            const obligation = item.kind === "payment" ? data.obligations.find((o) => o.id === item.id) : undefined;
            const loan = item.kind === "loan" ? data.loans.find((l) => l.id === item.id) : undefined;
            return (
              <View key={`${item.kind}${item.id}`} style={st.attention}>
                <View style={[st.attentionIcon, { backgroundColor: item.kind === "payment" ? "#FBF1DD" : "#EEE7FA" }]}>
                  <Ionicons name={item.kind === "payment" ? "alert-circle-outline" : "notifications-outline"} size={19} color={item.kind === "payment" ? COLOR.payable : COLOR.receivable} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={ui.label}>{item.title}</Text>
                  <Text style={ui.small}>{item.kind === "payment" ? `Venció el ${longDay(item.detail, today)}` : item.detail}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 6 }}>
                  <Text style={[ui.amount, item.kind === "loan" && { color: COLOR.receivable }]}>{money(item.amount)}</Text>
                  {obligation ? <Tiny label="Ya pagué" onPress={() => open({ type: "confirmObligation", obligation })} /> : null}
                  {loan ? <Tiny label="Me devolvió" onPress={() => open({ type: "loanPayment", loan })} /> : null}
                </View>
              </View>
            );
          })
        )}
      </Card>

      {view.recent ? <Recent recent={view.recent} onAll={() => onTab("movements")} /> : null}

      {goals && goals.goals.length ? (
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <Eyebrow>Tus metas</Eyebrow>
            <Pressable accessibilityRole="button" onPress={() => onTab("goals")} hitSlop={10}>
              <Text style={st.link}>Ver metas</Text>
            </Pressable>
          </Row>
          {goals.goals.slice(0, 3).map((goal) => (
            <View key={goal.id} style={{ gap: 4 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Text style={[ui.label, { flex: 1 }]}>{goal.name}</Text>
                <Text style={ui.small}>
                  <Text style={{ fontWeight: "800", color: brand.ink }}>{money(goal.plan.saved)}</Text> de {money(Number(goal.target_amount))}
                </Text>
              </Row>
              <Bar pct={Math.min(goal.plan.progress * 100, 100)} color={brand.gold} track="#EFE7D1" height={8} />
            </View>
          ))}
          <Text style={ui.small}>
            Libre para gastar: <Text style={{ fontWeight: "800", color: brand.forest }}>{money(goals.free)}</Text> · apartado {money(goals.totalSaved)}
          </Text>
        </Card>
      ) : null}

      {view.interest ? <InterestSnapshot interest={view.interest} today={today} onMore={() => onTab("interest")} /> : null}

      <GroupsCard view={view} open={open} />
    </>
  );
}

function FlowRow({ label, hint, value, share, color, onPress }: { label: string; hint?: string | null; value: number; share: number; color: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${money(value)}: ver el detalle`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [{ gap: 5, paddingVertical: 2 }, pressed && { opacity: 0.6 }]}
    >
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={[ui.label, { flex: 1 }]}>
          {label} {hint ? <Text style={ui.small}>{hint}</Text> : null}
        </Text>
        <Text style={[ui.amount, { color: brand.ink }]}>{money(value)}</Text>
        {onPress ? <Ionicons name="chevron-forward" size={18} color={brand.muted} /> : null}
      </Row>
      <Bar pct={value > 0 ? Math.max(share * 100, 2) : 0} color={color} track="#F1EFE7" height={12} />
    </Pressable>
  );
}

function Stat({ icon, color, label, value, hint, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; color: string; label: string; value: number; hint: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flex: 1 }}>
      <Card style={{ flex: 1, padding: 16, gap: 6 }}>
        <View style={[st.statIcon, { backgroundColor: `${color}1A` }]}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
        <Text style={ui.small}>{label}</Text>
        <Text style={[st.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
          {money(value)}
        </Text>
        <Text style={ui.small}>{hint}</Text>
      </Card>
    </Pressable>
  );
}

function Tiny({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={st.tiny}>
      <Text style={st.tinyText}>{label}</Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ grupos
function GroupsCard({ view, open }: { view: OverviewView; open: (dialog: Dialog) => void }) {
  return (
    <Card>
      <Eyebrow>Grupos que administras</Eyebrow>
      {view.groups.length === 0 ? (
        <Text style={ui.text}>Si administras un grupo, súmalo para ver su caja dentro de tu total.</Text>
      ) : (
        view.groups.map((group) => (
          <View key={group.id} style={st.groupRow}>
            <View style={[st.attentionIcon, { backgroundColor: "#F4EEDC" }]}>
              <Ionicons name="people-outline" size={19} color="#8A6A1F" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={ui.label}>{group.name}</Text>
              <Text style={ui.small}>Caja disponible{group.somaFund > 0 ? ` · Fondos de SOMA ${money(group.somaFund)}` : ""}</Text>
            </View>
            <Text style={ui.amount}>{money(group.capital)}</Text>
          </View>
        ))
      )}
      <Pressable accessibilityRole="button" onPress={() => open({ type: "groups" })} style={st.outline}>
        <Ionicons name="link-outline" size={19} color={brand.forest} />
        <Text style={st.outlineText}>{view.groups.length ? "Sumar o quitar grupos" : "Sumar un grupo que administro"}</Text>
      </Pressable>
    </Card>
  );
}

// ------------------------------------------------------------------ interés
type InterestView = NonNullable<OverviewView["interest"]>;

function InterestSnapshot({ interest, today, onMore }: { interest: InterestView; today: string; onMore: () => void }) {
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Eyebrow>Interés del banco</Eyebrow>
        <Pressable accessibilityRole="button" onPress={onMore} hitSlop={10}>
          <Text style={st.link}>Ver detalle</Text>
        </Pressable>
      </Row>
      {interest.enabled && interest.next ? (
        <>
          <Text style={ui.small}>Próximo interés · {longDay(interest.next.on, today)}</Text>
          <Text style={[st.statValue, { color: COLOR.interest, fontSize: 28 }]}>+{money(interest.next.amount)}</Text>
        </>
      ) : (
        <Text style={ui.text}>{interest.enabled ? "Calculando el próximo interés." : "El interés diario se activa desde la web."}</Text>
      )}
      <Row style={{ gap: 12 }}>
        <MiniFigure label="Este mes" value={interest.monthTotal} tinted />
        <MiniFigure label="Este año" value={interest.yearTotal} tinted />
      </Row>
    </Card>
  );
}

/** `tinted` dentro de una tarjeta blanca: la cifra se ve como un recuadro, no como un margen suelto. */
function MiniFigure({ label, value, tinted }: { label: string; value: number; tinted?: boolean }) {
  return (
    <View style={[st.mini, tinted && st.miniTinted]}>
      <Text style={ui.small}>{label}</Text>
      <Text style={[st.miniValue, { color: COLOR.interest }]} numberOfLines={1} adjustsFontSizeToFit>
        +{money(value)}
      </Text>
    </View>
  );
}

export function InterestTab({ data, today }: { data: MyFinance; today: string }) {
  const interest = data.overview_view?.interest;
  if (!interest) return <Empty title="Interés no disponible" text="No pudimos leer el interés del banco. Desliza hacia abajo para actualizar." />;
  return (
    <>
      <Card style={{ backgroundColor: "#E6F2EF" }}>
        <Eyebrow>{interest.enabled ? "Próximo interés" : "Interés diario"}</Eyebrow>
        {interest.enabled && interest.next ? (
          <>
            <Text style={[st.statValue, { color: COLOR.interest, fontSize: 34 }]}>+{money(interest.next.amount)}</Text>
            <Text style={ui.text}>
              Llega el {longDay(interest.next.on, today)} y cubre {plural(interest.next.days, "día", "días")}, sobre {money(interest.next.base)}.
            </Text>
          </>
        ) : (
          <Text style={ui.text}>{interest.enabled ? "Todavía no hay un próximo interés calculado." : "Aún no está activado. Se activa y se configura desde la web."}</Text>
        )}
        <Text style={ui.small}>{interest.rateLabel}</Text>
      </Card>
      <Row style={{ gap: 10 }}>
        <MiniFigure label="Este mes" value={interest.monthTotal} />
        <MiniFigure label="Este año" value={interest.yearTotal} />
        <MiniFigure label="Desde el inicio" value={interest.lifetimeTotal} />
      </Row>
      {interest.bars.length > 1 ? (
        <Card>
          <Eyebrow>Últimos días</Eyebrow>
          <View style={st.interestBars}>
            {interest.bars.map((bar) => (
              <View key={bar.on} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <View style={{ flex: 1, width: "70%", justifyContent: "flex-end" }}>
                  <View style={{ height: `${Math.max(bar.height * 100, 4)}%`, backgroundColor: COLOR.interest, borderRadius: 4 }} />
                </View>
                <Text style={st.barLabel}>{bar.on.slice(8, 10)}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      {interest.months.length === 0 ? (
        <Empty title="Sin interés todavía" text="Cuando el banco acredite el interés diario, aparece aquí día por día." />
      ) : (
        interest.months.map((month) => (
          <Card key={month.month} style={{ gap: 6 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text style={[ui.label, { fontWeight: "800", textTransform: "capitalize" }]}>{monthTitle(month.month)}</Text>
              <Text style={[ui.amount, { color: COLOR.interest }]}>+{money(month.total)}</Text>
            </Row>
            {month.days.map((day) => (
              <Row key={day.on} style={{ justifyContent: "space-between", paddingVertical: 3 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[ui.text, { color: brand.ink }]}>{longDay(day.on, today)}</Text>
                  <Text style={ui.small}>
                    {plural(day.days, "día", "días")} sobre {money(day.base)}
                    {day.estimated ? " · estimado" : ""}
                  </Text>
                </View>
                <Text style={[ui.text, { color: COLOR.interest, fontWeight: "700" }]}>+{money(day.amount)}</Text>
              </Row>
            ))}
          </Card>
        ))
      )}
    </>
  );
}

// ------------------------------------------------------------------ Fondos de SOMA
export function SomaFundTab({ view, today }: { view?: SomaFundView; today: string }) {
  if (!view || view.count === 0) {
    return <Empty title="Todavía no hay Fondos de SOMA" text="Cuando un grupo que administras manda sus multas al Fondo SOMA, cada multa cobrada aparece aquí." />;
  }
  return (
    <>
      <Hero>
        <Eyebrow light>Fondos de SOMA</Eyebrow>
        <BigMoney value={view.total} light size={40} />
        <Text style={[ui.heroText, { fontSize: 14 }]}>
          {plural(view.count, "multa cobrada", "multas cobradas")}
          {view.withSavings > 0 ? ` · ${money(view.withSavings)} pagados con ahorro` : ""}
        </Text>
      </Hero>
      {view.byGroup.length > 1 ? (
        <Card>
          <Eyebrow>Por grupo</Eyebrow>
          {view.byGroup.map((g) => (
            <Row key={g.label} style={{ justifyContent: "space-between" }}>
              <Text style={[ui.text, { flex: 1, color: brand.ink }]}>{g.label}</Text>
              <Text style={ui.amount}>{money(g.amount)}</Text>
            </Row>
          ))}
        </Card>
      ) : null}
      <Card>
        <Eyebrow>Por tipo de multa</Eyebrow>
        {view.byConcept.map((c) => (
          <View key={c.label} style={{ gap: 4 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text style={[ui.text, { flex: 1, color: brand.ink }]}>{c.label}</Text>
              <Text style={[ui.text, { fontWeight: "800", color: brand.ink }]}>{money(c.amount)}</Text>
            </Row>
            <Bar pct={Math.max(c.width * 100, 2)} color="#3E8E5A" track="#E9F1EB" height={8} />
          </View>
        ))}
      </Card>
      {view.months.map((month) => (
        <Card key={month.month} style={{ gap: 6 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={[ui.label, { fontWeight: "800", textTransform: "capitalize" }]}>{monthTitle(month.month)}</Text>
            <Text style={[ui.amount, { color: brand.forest }]}>+{money(month.total)}</Text>
          </Row>
          {month.rows.map((row) => (
            <View key={row.id} style={st.fundRow}>
              <View style={[st.fundTag]} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={ui.label}>{row.concept}</Text>
                <Text style={ui.small}>
                  {row.member ? `${row.member} · ` : ""}
                  {row.group} · {longDay(row.day, today)}
                  {row.viaSavings ? " · con ahorro" : ""}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={[ui.text, { color: brand.forest, fontWeight: "800" }]}>+{money(row.amount)}</Text>
                <Text style={ui.small}>Saldo {money(row.balanceAfter)}</Text>
              </View>
            </View>
          ))}
        </Card>
      ))}
    </>
  );
}

const st = StyleSheet.create({
  splitBox: { flex: 1, gap: 2, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: "rgba(255,255,255,0.1)" },
  heroSmall: { fontSize: 13, color: "rgba(255,255,255,0.72)" },
  spark: { height: 54, flexDirection: "row", alignItems: "flex-end", gap: 2 },
  sparkBar: { flex: 1, backgroundColor: "rgba(201,162,74,0.75)", borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  parts: { height: 8, borderRadius: 8, overflow: "hidden", flexDirection: "row", backgroundColor: "rgba(255,255,255,0.1)" },
  partList: { flexDirection: "row", gap: 10 },
  part: { flex: 1, minWidth: 0, gap: 4 },
  partLabel: { flexDirection: "row", alignItems: "flex-start", gap: 6, minHeight: 36 },
  partDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  partValue: { fontFamily: display, fontSize: 18, color: "#FFFFFF" },
  net: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  statIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  statValue: { fontFamily: display, fontSize: 22 },
  attention: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  attentionIcon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  tiny: { minHeight: 36, borderRadius: 12, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", backgroundColor: brand.forest },
  tinyText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  link: { color: brand.forest, fontWeight: "800", fontSize: 14 },
  linkButton: { minHeight: 44, justifyContent: "center" },
  // Mismas medidas que una fila de MovementLine, para que los íconos queden en una columna.
  recentInterest: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 6 },
  recentIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  groupRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  outline: { minHeight: 50, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1.5, borderColor: brand.forest, paddingHorizontal: 12 },
  outlineText: { fontFamily: display, fontSize: 16, color: brand.forest, textAlign: "center", flexShrink: 1 },
  mini: { flex: 1, backgroundColor: "#FFFFFF", borderRadius: 18, padding: 12, gap: 2 },
  miniValue: { fontFamily: display, fontSize: 18 },
  miniTinted: { backgroundColor: "#F3F7F5" },
  interestBars: { height: 110, flexDirection: "row", alignItems: "stretch", gap: 3 },
  barLabel: { fontSize: 11, color: brand.muted },
  fundRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 5 },
  fundTag: { width: 6, alignSelf: "stretch", minHeight: 36, borderRadius: 3, backgroundColor: "#3E8E5A" },
});
