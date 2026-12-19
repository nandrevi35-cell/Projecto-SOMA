import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../../api";
import { brand, display } from "../../brand";
import { useSession } from "../../sessionContext";
import MemberFinanceView, { type FinanceTab } from "../../member/MemberFinance";
import { FinanceDialog, type Dialog } from "../../member/finance/forms";
import { requestId, shiftPeriod, todayEcuador } from "../../member/finance/input";
import type { MyFinance } from "../../member/finance/types";
import { personalRequest } from "../../member/personalRequest";
import { sessionEndMessage } from "../../member/useMemberGroup";
import { ErrorBanner, OfflineBanner } from "../../member/parts";
import { enqueueMovement, isConnectionError, loadQueue, loadWithCopy, peekCopy, removeQueued } from "../../offline/store";
import type { QueuedMovement } from "../../offline/queue";
import { Screen } from "../../member/ui";
import Tap from "../../components/Tap";

// «Mis finanzas» (gestión personal del socio): ver y gestionar, como la web.
export default function MemberFinance() {
  const insets = useSafeAreaInsets();
  const { session, signOut, syncVersion } = useSession();
  const today = todayEcuador();
  const [month, setMonth] = useState(today.slice(0, 7));
  // Lo último que se vio de este mes (o lo que «Mis grupos» precargó) aparece al instante.
  const [data, setData] = useState<MyFinance | null>(() => peekCopy<MyFinance>(session?.user.id, personalRequest(today.slice(0, 7)).key)?.data ?? null);
  const [tab, setTab] = useState<FinanceTab>("summary");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [pending, setPending] = useState<QueuedMovement[]>([]);
  const queued = useRef(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (manual = false, target = month) => {
      if (!session) return;
      if (manual) setRefreshing(true);
      try {
        // Sin internet, la última copia de ese mes guardada en el celular (docs/app-sin-internet.md).
        const { path, key } = personalRequest(target);
        // Mientras llega, la copia de ese mes (si la hay) se dibuja sin esperar.
        const result = await loadWithCopy<MyFinance>(path, session, key, (copy) => setData((current) => (current?.month === target ? current : copy.data)));
        setData(result.data);
        setSavedAt(result.savedAt);
        setError("");
      } catch (err) {
        const ended = sessionEndMessage(err);
        if (ended) void signOut(ended);
        else setError(err instanceof Error ? err.message : "No se pudo cargar.");
      } finally {
        setPending(await loadQueue(session.user.id));
        setRefreshing(false);
      }
    },
    // syncVersion: al mandarse lo anotado sin internet, se vuelve a pedir el mes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, signOut, month, syncVersion],
  );
  useFocusEffect(useCallback(() => void load(), [load]));
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const send = useCallback(
    async (path: string, body: object, method?: "POST" | "PUT") => {
      if (!session) throw new Error("Vuelve a ingresar.");
      // Un gasto o ingreso nuevo lleva su requestId desde el primer intento: si la conexión se cae
      // a mitad de camino, la cola lo reenvía con la misma clave y el servidor no lo duplica.
      const movement = path === "transactions" && !method ? { ...(body as QueuedMovement["body"]), requestId: requestId() } : null;
      if (movement && session.offline) {
        setPending(await enqueueMovement(session.user.id, movement));
        queued.current = true;
        return null;
      }
      try {
        return await api(`personal/${path}`, session, movement ?? body, method);
      } catch (err) {
        if (movement && isConnectionError(err)) {
          setPending(await enqueueMovement(session.user.id, movement));
          queued.current = true;
          return null;
        }
        const ended = sessionEndMessage(err);
        if (ended) void signOut(ended);
        throw err;
      }
    },
    [session, signOut],
  );

  const get = useCallback(
    async (path: string) => {
      try {
        return await api(`personal/${path}`, session);
      } catch (err) {
        const ended = sessionEndMessage(err);
        if (ended) void signOut(ended);
        throw err;
      }
    },
    [session, signOut],
  );

  const done = (message: string) => {
    setDialog(null);
    const wasQueued = queued.current;
    queued.current = false;
    setNotice(wasQueued ? "Sin internet: quedó guardado en el celular y se enviará solo al volver la conexión." : message);
    if (wasQueued) {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setNotice(""), 5000);
      setTab("movements");
      return;
    }
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 3500);
    // Lo nuevo se ve en el mes actual: si estaba mirando otro mes, vuelve al de hoy.
    const current = today.slice(0, 7);
    if (month !== current) setMonth(current);
    void load(false, current);
  };

  return (
    <View style={{ flex: 1, backgroundColor: brand.paper }}>
      <StatusBar style="light" />
      <View style={[st.top, { paddingTop: insets.top + 6 }]}>
        <Tap accessibilityRole="button" accessibilityLabel="Volver a mis grupos" onPress={() => router.back()} style={st.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          <Text style={st.backText}>Mis grupos</Text>
        </Tap>
      </View>
      <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
        {error ? <ErrorBanner text={error} /> : null}
        <OfflineBanner savedAt={savedAt} />
        {data ? (
          <MemberFinanceView
            data={data}
            today={today}
            tab={tab}
            onTab={setTab}
            open={setDialog}
            pending={pending}
            onRemovePending={async (id: string) => {
              if (session) setPending(await removeQueued(session.user.id, id));
            }}
            onMonth={(delta) => {
              const next = shiftPeriod(data.month, delta);
              setMonth(next);
              void load(false, next);
            }}
          />
        ) : !error ? (
          <Text style={st.loading}>Cargando…</Text>
        ) : null}
      </Screen>
      {notice ? (
        <View style={[st.notice, { top: insets.top + 62 }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={20} color={brand.forest} />
          <Text style={st.noticeText}>{notice}</Text>
        </View>
      ) : null}
      {dialog && data ? <FinanceDialog dialog={dialog} data={data} today={today} send={send} get={get} onClose={() => setDialog(null)} onDone={done} onSwitch={setDialog} /> : null}
    </View>
  );
}

const st = StyleSheet.create({
  top: { backgroundColor: brand.forest, paddingHorizontal: 10, paddingBottom: 8 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  backText: { color: "#FFFFFF", fontSize: 17, fontWeight: "600", fontFamily: display },
  loading: { textAlign: "center", color: brand.muted, marginTop: 24 },
  // Flota sobre el contenido: si empujara la pantalla, un toque podría caer en otro botón.
  notice: { position: "absolute", left: 16, right: 16, zIndex: 10, elevation: 6, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#E4F1E7", borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, shadowColor: brand.forestDeep, shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  noticeText: { flex: 1, fontSize: 15, fontWeight: "700", color: brand.forest },
});
