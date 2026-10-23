import AdminWorkspace from "./AdminWorkspace";
import { UpdateProvider, useUpdates } from "./UpdateProvider";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import {
  api,
  ApiError,
  type Charge,
  type Group,
  type Session,
  type Summary,
} from "../api";
import { readSession, saveSession } from "../session";
import PersonalView, { type PersonalData } from "./PersonalView";

const green = "#008663";
const labels: Record<string, string> = {
  fee: "Cuota de ahorro",
  agasajo: "Agasajo",
  adminFee: "Administración",
  loan_capital: "Capital de préstamo",
  loan_interest: "Interés de préstamo",
  loan_payment: "Cuota de préstamo",
  fine: "Multa",
  extra_activity: "Actividad",
};
const statuses: Record<string, string> = {
  paid: "Pagado",
  partial: "Abono parcial",
  overdue: "Vencido",
  pending: "Pendiente",
  active: "Activo",
  completed: "Saldado",
  suspended: "Suspendido",
  settled: "Liquidado",
};
const money = (value: number) =>
  new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(
    value,
  );
const date = (value?: string) =>
  value
    ? new Intl.DateTimeFormat("es-EC", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "America/Guayaquil",
      }).format(
        new Date(value.length === 10 ? `${value}T12:00:00-05:00` : value),
      )
    : "—";
const period = (value: string) =>
  /^\d{4}-\d{2}$/.test(value)
    ? new Intl.DateTimeFormat("es-EC", {
        month: "long",
        year: "numeric",
        timeZone: "America/Guayaquil",
      }).format(new Date(`${value}-15T12:00:00-05:00`))
    : value;
type Icon = React.ComponentProps<typeof Ionicons>["name"];
function Button({
  title,
  onPress,
  secondary,
  disabled,
  icon,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  icon?: Icon;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        (disabled || pressed) && { opacity: 0.65 },
      ]}
    >
      {icon && (
        <Ionicons name={icon} size={19} color={secondary ? green : "#fff"} />
      )}
      <Text style={[s.buttonText, secondary && { color: green }]}>{title}</Text>
    </Pressable>
  );
}
function Badge({ status }: { status: string }) {
  const bad = ["overdue", "suspended"].includes(status);
  return (
    <View style={[s.badge, bad && { backgroundColor: "#fff0f2" }]}>
      <Text style={[s.badgeText, bad && { color: "#c12149" }]}>
        {statuses[status] || status}
      </Text>
    </View>
  );
}
function Metric({
  label,
  value,
  icon,
  dark,
}: {
  label: string;
  value: string;
  icon: Icon;
  dark?: boolean;
}) {
  return (
    <View style={[s.metric, dark && s.dark]}>
      <Ionicons name={icon} size={22} color={dark ? "#7bdfbd" : green} />
      <Text style={[s.metricLabel, dark && s.whiteMuted]}>{label}</Text>
      <Text style={[s.metricValue, dark && s.white]}>{value}</Text>
    </View>
  );
}
function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.line}>
      <Text style={[s.muted, s.lineLabel]}>{label}</Text>
      <Text style={s.lineValue}>{value}</Text>
    </View>
  );
}

function Soma() {
  const updates = useUpdates();
  const [session, setSession] = useState<Session | null>(null);
  const [boot, setBoot] = useState(true);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [summaryData, setSummary] = useState<Summary | null>(null);
  const [personal, setPersonal] = useState<PersonalData | null>(null);
  const [personalOpen, setPersonalOpen] = useState(false);
  const params = useLocalSearchParams<{
    group?: string;
    member?: string;
    view?: string;
    mode?: string;
  }>();
  const selected = groups.find((group) => group.slug === params.group) || null;
  const memberId = params.member;
  const summary =
    summaryData?.group.id === selected?.id &&
    (session?.role !== "admin" ||
      (memberId
        ? summaryData?.member?.id === memberId
        : !!summaryData?.members))
      ? summaryData
      : null;
  const tab = ["Resumen", "Aportes", "Préstamos", "Movimientos"].includes(
    params.view || "",
  )
    ? params.view!
    : "Resumen";
  const setSelected = useCallback(
    (group: Group | null) =>
      router.setParams({
        group: group?.slug,
        member: undefined,
        view: undefined,
      }),
    [],
  );
  const setMemberId = useCallback(
    (id: string | undefined) =>
      router.setParams({ member: id, view: undefined }),
    [],
  );
  const setTab = useCallback((view: string) => router.setParams({ view }), []);
  const [filter, setFilter] = useState("Pendientes");
  const [charge, setCharge] = useState<Charge | null>(null);
  const [logoutDialog, setLogoutDialog] = useState(false);
  const generation = useRef(0);
  const scroll = useRef<ScrollView>(null);

  const invalidate = useCallback(
    async (message: string) => {
      generation.current++;
      setSession(null);
      setBusy(false);
      setGroups([]);
      setSelected(null);
      setSummary(null);
      setPersonal(null);
      setPersonalOpen(false);
      setCharge(null);
      setMemberId(undefined);
      setError(message);
      await saveSession(null);
    },
    [setSelected, setMemberId],
  );
  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401)
        void invalidate(
          error.code === "SESSION_REPLACED"
            ? "Se inició sesión en otro dispositivo. Vuelve a ingresar para continuar aquí."
            : "Tu sesión terminó. Vuelve a ingresar.",
        );
      else
        setError(
          error instanceof Error
            ? error.message
            : "No se pudo completar la consulta.",
        );
    },
    [invalidate],
  );

  useEffect(() => {
    let mounted = true;
    readSession()
      .then((value) => {
        if (mounted) setSession(value);
      })
      .catch(() => {
        if (mounted)
          setError("No se pudo recuperar tu sesión. Vuelve a ingresar.");
      })
      .finally(() => {
        if (mounted) setBoot(false);
      });
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const check = async () => {
      if (AppState.currentState !== "active") return;
      try {
        await api("auth/session", session);
      } catch (error) {
        if (!cancelled && error instanceof ApiError && error.status === 401)
          handleError(error);
      }
    };
    void check();
    const timer = setInterval(check, 15000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [session, handleError]);

  const load = useCallback(async () => {
    if (!session) return;
    const ticket = ++generation.current;
    setBusy(true);
    setError("");
    try {
      if (personalOpen) {
        try {
          const result = await api<PersonalData>("personal", session);
          if (ticket === generation.current) setPersonal(result);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            if (ticket === generation.current) { setPersonal(null); setPersonalOpen(false); }
          } else throw error;
        }
      } else if (selected) {
        const result = await api<Summary>(
          `groups/${encodeURIComponent(selected.slug)}${memberId ? `?member=${encodeURIComponent(memberId)}` : ""}`,
          session,
        );
        if (ticket === generation.current) setSummary(result);
      } else {
        const result = await api<Group[]>("groups", session);
        if (ticket === generation.current) setGroups(result);
        if (session.role === "user") {
          try {
            const own = await api<PersonalData>("personal", session);
            if (ticket === generation.current) setPersonal(own);
          } catch (error) {
            if (error instanceof ApiError && error.status === 404) {
              if (ticket === generation.current) setPersonal(null);
            } else if (ticket === generation.current) handleError(error);
          }
        }
      }
    } catch (error) {
      if (ticket === generation.current) handleError(error);
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }, [session, selected, memberId, personalOpen, handleError]);
  useEffect(() => {
    // Route and session changes start an external request with its own loading state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (session?.role !== "admin" || params.mode === "consultas") void load();
  }, [load, session?.role, params.mode]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" && (session?.role !== "admin" || params.mode === "consultas")) void load();
    });
    return () => listener.remove();
  }, [load, session?.role, params.mode]);
  const back = useCallback(() => {
    if (charge) {
      setCharge(null);
      return true;
    }
    if (logoutDialog) {
      setLogoutDialog(false);
      return true;
    }
    if (personalOpen) {
      setPersonalOpen(false);
      return true;
    }
    if (memberId) {
      setMemberId(undefined);
      return true;
    }
    if (selected) {
      setSelected(null);
      setSummary(null);
      return true;
    }
    return false;
  }, [charge, logoutDialog, personalOpen, memberId, selected, setSelected, setMemberId]);
  useEffect(() => {
    if (session?.role === "admin" && params.mode !== "consultas") return;
    const listener = BackHandler.addEventListener("hardwareBackPress", back);
    return () => listener.remove();
  }, [back, session?.role, params.mode]);

  async function login() {
    setBusy(true);
    setError("");
    try {
      const result = await api<Session>("auth/login", null, {
        identifier: identifier.trim(),
        password,
      });
      await saveSession(result);
      setPassword("");
      setSession(result);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se pudo iniciar sesión.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setLogoutDialog(false);
    setBusy(true);
    try {
      await api("auth/logout", session, {});
      await invalidate("");
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }
  if (boot)
    return (
      <View style={s.center}>
        <ActivityIndicator color={green} size="large" />
      </View>
    );
  if (!session)
    return (
      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={s.login}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.logo}>
            <Ionicons name="shield-checkmark-outline" size={30} color="#fff" />
          </View>
          <Text style={s.brand}>SOMA</Text>
          <Text style={s.loginSubtitle}>Tu ahorro, siempre contigo.</Text>
          <View style={s.loginCard}>
            <Text style={s.title}>Bienvenido</Text>
            <Text style={s.muted}>Ingresa con tu cuenta de SOMA</Text>
            <Text style={s.fieldLabel}>Cédula o usuario</Text>
            <TextInput
              accessibilityLabel="Cédula o usuario"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              style={s.input}
              placeholder="Tu identificación"
            />
            <Text style={s.fieldLabel}>Contraseña</Text>
            <View style={s.password}>
              <TextInput
                accessibilityLabel="Contraseña"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoComplete="current-password"
                autoCapitalize="none"
                style={[s.input, s.flex, { borderWidth: 0 }]}
                placeholder="Tu contraseña"
                onSubmitEditing={() => {
                  if (!busy && password && identifier.trim()) void login();
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                }
                onPress={() => setShowPassword(!showPassword)}
                style={{ padding: 14 }}
              >
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={22}
                  color="#62748a"
                />
              </Pressable>
            </View>
            {!!error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            <Button
              title={busy ? "Ingresando…" : "Iniciar sesión"}
              disabled={busy || !identifier.trim() || !password}
              onPress={() => void login()}
              icon="arrow-forward"
            />
            <Pressable
              accessibilityRole="link"
              onPress={() => Linking.openURL("https://bancasoma.online/login")}
              style={s.link}
            >
              <Text style={s.linkText}>Recuperar acceso</Text>
            </Pressable>
          </View>
          <Text style={s.footer}>Ahorro · Crédito · Comunidad</Text>
          <Pressable accessibilityRole="button" onPress={updates.check} style={s.link}><Text style={s.linkText}>Versión {updates.version} · Buscar actualizaciones</Text></Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    );

  if (session.role === "admin" && params.mode !== "consultas")
    return <AdminWorkspace session={session} error={error} busy={busy} onLogout={logout} onSessionEnd={() => void invalidate("Tu sesión terminó. Vuelve a ingresar.")} />;

  const charges = summary?.charges || [];
  const visible = charges
    .filter(
      (c) =>
        tab !== "Aportes" ||
        !["loan_capital", "loan_interest", "loan_payment"].includes(c.type),
    )
    .filter(
      (c) =>
        filter === "Todos" ||
        (filter === "Pagados"
          ? c.liveStatus === "paid"
          : c.liveStatus !== "paid"),
    )
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  return (
    <View style={s.flex}>
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={selected || personalOpen ? "Volver" : "SOMA"}
          onPress={back}
          style={s.headerIcon}
        >
          <Ionicons
            name={selected || personalOpen ? "arrow-back" : "shield-checkmark-outline"}
            size={24}
            color={green}
          />
        </Pressable>
        <View style={s.flex}>
          <Text style={s.headerTitle}>
            SOMA{session.role === "admin" ? " Admin" : ""}
          </Text>
          <Text numberOfLines={1} style={s.small}>
            {summary?.member?.name || session.user.name}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={session.role === "admin" ? "Abrir gestión completa" : "Buscar actualizaciones"}
          onPress={session.role === "admin" ? () => router.setParams({ mode: undefined }) : updates.check}
          style={s.headerIcon}
        >
          <Ionicons name="cloud-download-outline" size={23} color="#008663" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cerrar sesión"
          onPress={() => setLogoutDialog(true)}
          style={s.headerIcon}
        >
          <Ionicons name="log-out-outline" size={23} color="#516376" />
        </Pressable>
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl
            refreshing={busy}
            onRefresh={() => void load()}
            tintColor={green}
          />
        }
      >
        {!!error && (
          <View style={s.errorBox}>
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
            <Button title="Reintentar" secondary onPress={() => void load()} />
          </View>
        )}
        {personalOpen && personal ? (
          <PersonalView data={personal} />
        ) : !selected ? (
          <>
            {personal && session.role === "user" && (
              <Pressable accessibilityRole="button" accessibilityLabel="Abrir mi gestión personal" onPress={() => setPersonalOpen(true)} style={s.groupCard}>
                <View style={s.groupIcon}><Ionicons name="wallet-outline" size={28} color={green} /></View>
                <View style={s.flex}><Text style={s.cardTitle}>Mi gestión personal</Text><Text style={s.small}>Movimientos, valores pendientes y presupuesto</Text></View>
                <Ionicons name="chevron-forward" size={21} color="#8495a8" />
              </Pressable>
            )}
            <Text style={s.eyebrow}>TU COMUNIDAD</Text>
            <Text style={s.bigTitle}>
              {session.role === "admin" ? "Grupos de ahorro" : "Mis grupos"}
            </Text>
            <Text style={s.muted}>
              {groups.length} {groups.length === 1 ? "grupo" : "grupos"}
            </Text>
            {groups.map((group) => (
              <Pressable
                accessibilityRole="button"
                key={group.id}
                onPress={() => {
                  setSelected(group);
                  setMemberId(undefined);
                }}
                style={s.groupCard}
              >
                <View style={s.groupIcon}>
                  <Ionicons name="people-outline" size={28} color={green} />
                </View>
                <View style={s.flex}>
                  <Text style={s.cardTitle}>{group.name}</Text>
                  <Text style={s.small}>
                    Ciclo {group.cycleYear} · {group.memberCount} miembros
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={21} color="#8495a8" />
              </Pressable>
            ))}
            {!busy && !error && !groups.length && (
              <View style={s.empty}>
                <Ionicons name="people-outline" size={42} color="#bcc9d6" />
                <Text style={s.cardTitle}>Aún no tienes grupos</Text>
              </View>
            )}
          </>
        ) : (
          <>
            <Text style={s.eyebrow}>CICLO {selected.cycleYear}</Text>
            <Text style={s.bigTitle}>{selected.name}</Text>
            {summary?.members ? (
              <>
                <Text style={s.section}>Socios</Text>
                {summary.members.map((member) => (
                  <Pressable
                    accessibilityRole="button"
                    key={member.id}
                    onPress={() => setMemberId(member.id)}
                    style={s.card}
                  >
                    <View style={s.row}>
                      <Text style={[s.cardTitle, s.flex]}>{member.name}</Text>
                      <Ionicons
                        name="chevron-forward"
                        size={19}
                        color={green}
                      />
                    </View>
                    <Badge status={member.status} />
                  </Pressable>
                ))}
              </>
            ) : summary?.kpis ? (
              <>
                {summary.member && summary.member.status !== "active" && (
                  <View style={s.notice}>
                    <Badge status={summary.member.status} />
                  </View>
                )}
                {tab === "Resumen" ? (
                  <>
                    <View style={[s.hero, s.dark]}>
                      <View style={s.row}>
                        <Text
                          style={[s.eyebrow, { color: "#9aecd0", flex: 1 }]}
                        >
                          AHORRO ACUMULADO
                        </Text>
                        <Ionicons
                          name="wallet-outline"
                          size={26}
                          color="#96e9cc"
                        />
                      </View>
                      <Text style={s.heroAmount}>
                        {money(summary.kpis.ahorroTotal)}
                      </Text>
                      <View style={s.heroBottom}>
                        <View>
                          <Text style={s.whiteMuted}>Cuotas</Text>
                          <Text style={s.heroDetail}>
                            {money(summary.kpis.ahorroCuotas)}
                          </Text>
                        </View>
                        <View>
                          <Text style={s.whiteMuted}>Agasajo</Text>
                          <Text style={s.heroDetail}>
                            {money(summary.kpis.ahorroAgasajo)}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <View style={s.row}>
                      <Metric
                        label="Por cubrir"
                        value={money(summary.kpis.deudaPendiente)}
                        icon="time-outline"
                      />
                      <Metric
                        label="Préstamos pendientes"
                        value={money(summary.kpis.saldoPrestamo)}
                        icon="business-outline"
                      />
                    </View>
                    {summary.kpis.deudaMulta > 0 && (
                      <View style={s.card}>
                        <Line
                          label="Multas pendientes"
                          value={money(summary.kpis.deudaMulta)}
                        />
                      </View>
                    )}
                    <Text style={s.section}>Próximos pagos</Text>
                    {charges
                      .filter((c) => c.liveStatus !== "paid")
                      .sort((a, b) => a.due_date.localeCompare(b.due_date))
                      .slice(0, 3)
                      .map((c) => (
                        <ChargeRow
                          key={c.id}
                          charge={c}
                          onPress={() => setCharge(c)}
                        />
                      ))}
                    {!charges.some((c) => c.liveStatus !== "paid") && (
                      <View style={s.empty}>
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={36}
                          color={green}
                        />
                        <Text style={s.cardTitle}>Todo al día</Text>
                      </View>
                    )}
                  </>
                ) : tab === "Préstamos" ? (
                  <>
                    <Text style={s.section}>Tus préstamos</Text>
                    {summary.loans?.map((loan) => (
                      <View style={s.card} key={loan.id}>
                        <View style={s.row}>
                          <Text style={[s.cardTitle, s.flex]}>
                            {money(loan.original)}
                          </Text>
                          <Badge status={loan.status} />
                        </View>
                        <Text style={s.small}>
                          {loan.term} meses · {loan.rate}% mensual
                        </Text>
                        <View style={s.track}>
                          <View
                            style={[s.progress, { width: `${loan.progress}%` }]}
                          />
                        </View>
                        <Line
                          label="Capital devuelto"
                          value={money(loan.capitalPaid)}
                        />
                        <Line
                          label="Intereses pagados"
                          value={money(loan.interestPaid)}
                        />
                        <Line
                          label="Saldo del préstamo"
                          value={money(loan.remaining)}
                        />
                        <Text style={s.subsection}>Plan de pagos</Text>
                        {loan.installments.map((inst) => (
                          <View style={s.installment} key={inst.period}>
                            <View style={s.row}>
                              <Text style={[s.cardTitle, s.flex]}>
                                {inst.label}
                              </Text>
                              <Text style={s.lineValue}>
                                {money(
                                  inst.totalPending > 0
                                    ? inst.totalPending
                                    : inst.totalAmt,
                                )}
                              </Text>
                            </View>
                            <View style={s.row}>
                              <Text style={[s.small, s.flex]}>
                                {date(inst.due_date)}
                              </Text>
                              <Badge status={inst.status} />
                            </View>
                          </View>
                        ))}
                      </View>
                    ))}
                    {!summary.loans?.length && (
                      <View style={s.empty}>
                        <Ionicons
                          name="business-outline"
                          size={40}
                          color="#bcc9d6"
                        />
                        <Text style={s.cardTitle}>
                          No tienes préstamos registrados
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <View style={s.filters}>
                      {["Pendientes", "Pagados", "Todos"].map((value) => (
                        <Pressable
                          key={value}
                          accessibilityRole="button"
                          accessibilityState={{ selected: value === filter }}
                          onPress={() => setFilter(value)}
                          style={[s.filter, filter === value && s.filterActive]}
                        >
                          <Text
                            style={[
                              s.filterText,
                              filter === value && { color: green },
                            ]}
                          >
                            {value}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {visible.map((c) => (
                      <ChargeRow
                        key={c.id}
                        charge={c}
                        onPress={() => setCharge(c)}
                      />
                    ))}
                    {!visible.length && (
                      <View style={s.empty}>
                        <Text style={s.muted}>
                          No hay registros en esta vista.
                        </Text>
                      </View>
                    )}
                  </>
                )}
                <Text style={s.footer}>Actualizado {date(summary.asOf)}</Text>
              </>
            ) : busy ? (
              <ActivityIndicator style={{ marginTop: 40 }} color={green} />
            ) : null}
          </>
        )}
      </ScrollView>
      {summary?.kpis && (
        <View style={s.tabs}>
          {(
            [
              { name: "Resumen", icon: "grid-outline" },
              { name: "Aportes", icon: "wallet-outline" },
              { name: "Préstamos", icon: "business-outline" },
              { name: "Movimientos", icon: "receipt-outline" },
            ] as { name: string; icon: Icon }[]
          ).map((item) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityLabel={item.name}
              accessibilityState={{ selected: tab === item.name }}
              key={item.name}
              onPress={() => {
                setTab(item.name);
                scroll.current?.scrollTo({ y: 0, animated: false });
              }}
              style={s.tab}
            >
              <Ionicons
                name={item.icon}
                size={23}
                color={tab === item.name ? green : "#8594a6"}
              />
              <Text style={[s.tabText, tab === item.name && { color: green }]}>
                {item.name}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <Modal
        visible={!!charge || logoutDialog}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setCharge(null);
          setLogoutDialog(false);
        }}
      >
        <View style={s.overlay}>
          <ScrollView style={s.dialog} contentContainerStyle={s.dialogContent}>
            {charge ? (
              <>
                <View style={s.row}>
                  <Text style={[s.title, s.flex]}>
                    {labels[charge.type] || "Obligación"}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cerrar detalle"
                    onPress={() => setCharge(null)}
                    style={s.headerIcon}
                  >
                    <Ionicons name="close" size={24} color="#516376" />
                  </Pressable>
                </View>
                <Text style={s.muted}>{period(charge.period)}</Text>
                <Text style={s.detailAmount}>{money(charge.amountNum)}</Text>
                <Badge status={charge.liveStatus} />
                <Line label="Vencimiento" value={date(charge.due_date)} />
                <Line
                  label="Abonado a la obligación"
                  value={money(charge.paidNum)}
                />
                {Number(charge.fine_amount) > 0 && (
                  <Line
                    label="Multa pagada"
                    value={money(Number(charge.fine_amount))}
                  />
                )}
                <Line
                  label="Saldo de la obligación"
                  value={money(charge.pendingBase)}
                />
                {charge.fine > 0 && (
                  <>
                    <Line
                      label="Días de mora"
                      value={String(charge.daysOverdue)}
                    />
                    <Line label="Multa pendiente" value={money(charge.fine)} />
                  </>
                )}
                <Line
                  label="Total pendiente"
                  value={money(charge.totalPending)}
                />
                {charge.paid_at && (
                  <Line label="Último pago" value={date(charge.paid_at)} />
                )}
                <Button
                  title="Cerrar"
                  secondary
                  onPress={() => setCharge(null)}
                />
              </>
            ) : (
              <>
                <Text style={s.title}>Cerrar sesión</Text>
                <Text style={[s.muted, { marginVertical: 16 }]}>
                  ¿Quieres salir de tu cuenta en este dispositivo?
                </Text>
                <Button title="Cerrar sesión" onPress={() => void logout()} />
                <Button
                  title="Continuar en SOMA"
                  secondary
                  onPress={() => setLogoutDialog(false)}
                />
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
function ChargeRow({
  charge,
  onPress,
}: {
  charge: Charge;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={s.card}>
      <View style={s.row}>
        <View style={s.flex}>
          <Text style={s.cardTitle}>{labels[charge.type] || "Obligación"}</Text>
          <Text style={s.small}>{period(charge.period)}</Text>
        </View>
        <Text style={s.rowAmount}>
          {money(
            charge.liveStatus === "paid"
              ? charge.amountNum
              : charge.totalPending,
          )}
        </Text>
        <Ionicons name="chevron-forward" size={17} color="#97a4b5" />
      </View>
      <View style={s.row}>
        <Text style={[s.small, s.flex]}>Vence {date(charge.due_date)}</Text>
        <Badge status={charge.liveStatus} />
      </View>
    </Pressable>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.safe}>
        <StatusBar style="dark" />
        <UpdateProvider><Soma /></UpdateProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: "#f6f9fb" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  login: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 18,
    paddingVertical: 28,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  logo: {
    backgroundColor: green,
    borderRadius: 20,
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  brand: {
    fontSize: 34,
    fontWeight: "800",
    color: "#162b26",
    textAlign: "center",
    marginTop: 10,
    letterSpacing: 3,
  },
  loginSubtitle: {
    fontSize: 16,
    color: "#60758b",
    textAlign: "center",
    marginTop: 6,
    marginBottom: 22,
  },
  loginCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e0e8ee",
    borderRadius: 24,
    padding: 20,
    gap: 8,
  },
  title: { fontSize: 23, fontWeight: "800", color: "#192638" },
  bigTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "800",
    color: "#192638",
    marginBottom: 4,
  },
  muted: { color: "#61748b", fontSize: 14, lineHeight: 21 },
  small: { color: "#61748b", fontSize: 12, lineHeight: 18 },
  fieldLabel: {
    color: "#374c60",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 14,
    marginBottom: 3,
  },
  input: {
    borderWidth: 1,
    borderColor: "#dce5ec",
    borderRadius: 12,
    backgroundColor: "#f8fafc",
    minHeight: 52,
    padding: 14,
    fontSize: 16,
    color: "#1d2c3b",
  },
  password: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#dce5ec",
    borderRadius: 12,
    backgroundColor: "#f8fafc",
  },
  button: {
    backgroundColor: green,
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: 13,
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  secondary: {
    backgroundColor: "#eafaF3",
    borderColor: "#c7eadc",
    borderWidth: 1,
  },
  link: { alignItems: "center", paddingVertical: 15 },
  linkText: { color: green, fontSize: 14, fontWeight: "600" },
  footer: {
    textAlign: "center",
    fontSize: 11,
    color: "#7c8ea3",
    marginVertical: 16,
  },
  error: { color: "#c12149", fontSize: 13, lineHeight: 19 },
  errorBox: {
    backgroundColor: "#fff0f2",
    padding: 16,
    borderRadius: 14,
    marginBottom: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#fff",
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 56,
    borderBottomWidth: 1,
    borderColor: "#e6edf1",
  },
  headerIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 16, fontWeight: "800", color: "#1b302b" },
  content: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 24,
    maxWidth: 700,
    width: "100%",
    alignSelf: "center",
  },
  eyebrow: {
    color: green,
    fontSize: 11,
    letterSpacing: 1.7,
    fontWeight: "800",
    marginBottom: 8,
  },
  groupCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#dce7ec",
    backgroundColor: "#fff",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 12,
  },
  groupIcon: { padding: 11, backgroundColor: "#e8faf2", borderRadius: 14 },
  cardTitle: {
    color: "#1b293c",
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 22,
  },
  card: {
    padding: 15,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#dfe7ee",
    backgroundColor: "#fff",
    marginTop: 10,
    gap: 8,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowAmount: { color: "#1b293c", fontWeight: "800", fontSize: 16 },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: "#e9faf2",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeText: { color: green, fontSize: 11, fontWeight: "700" },
  section: {
    fontSize: 18,
    fontWeight: "800",
    color: "#192638",
    marginTop: 22,
    marginBottom: 3,
  },
  subsection: {
    fontSize: 14,
    fontWeight: "700",
    color: "#192638",
    marginTop: 18,
  },
  hero: { padding: 18, borderRadius: 20, marginTop: 14, marginBottom: 12 },
  dark: { backgroundColor: "#086851" },
  white: { color: "#fff" },
  whiteMuted: { color: "#b4dbcf", fontSize: 12 },
  heroAmount: { color: "#fff", fontSize: 34, fontWeight: "800", marginTop: 6 },
  heroBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopColor: "#378773",
    borderTopWidth: 1,
    marginTop: 16,
    paddingTop: 13,
  },
  heroDetail: { color: "#fff", fontSize: 16, fontWeight: "700", marginTop: 3 },
  metric: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#dfe7ee",
    padding: 14,
    gap: 6,
    minWidth: 0,
    minHeight: 110,
  },
  metricLabel: { color: "#61748b", fontSize: 12, lineHeight: 17 },
  metricValue: { color: "#192638", fontSize: 20, fontWeight: "800" },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderColor: "#edf1f4",
  },
  lineLabel: { flex: 1, minWidth: 0 },
  lineValue: {
    color: "#192638",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
    flexShrink: 1,
  },
  track: {
    backgroundColor: "#e8f2ed",
    height: 6,
    borderRadius: 5,
    marginTop: 9,
    overflow: "hidden",
  },
  progress: { height: 6, backgroundColor: green, borderRadius: 5 },
  installment: {
    paddingVertical: 12,
    gap: 6,
    borderTopWidth: 1,
    borderColor: "#edf1f4",
  },
  filters: { flexDirection: "row", gap: 6, marginTop: 14, marginBottom: 4 },
  filter: { paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12 },
  filterActive: { backgroundColor: "#e4f7ee" },
  filterText: { fontSize: 13, color: "#6a7e93", fontWeight: "700" },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderColor: "#e5ecf1",
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  tab: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", gap: 3, minHeight: 51 },
  tabText: { fontSize: 11, fontWeight: "700", color: "#61748b", textAlign: "center" },
  empty: { alignItems: "center", paddingVertical: 40, gap: 14 },
  notice: { paddingTop: 10 },
  overlay: {
    flex: 1,
    backgroundColor: "#10291f99",
    justifyContent: "center",
    alignItems: "center",
    padding: 22,
  },
  dialog: {
    backgroundColor: "#fff",
    borderRadius: 24,
    maxHeight: "88%",
    maxWidth: 450,
    width: "100%",
  },
  dialogContent: {
    padding: 24,
    gap: 2,
  },
  detailAmount: {
    fontSize: 34,
    fontWeight: "800",
    color: green,
    marginVertical: 16,
  },
});
