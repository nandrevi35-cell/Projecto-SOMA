import React, { useState } from "react";
import { ActivityIndicator, FlatList, Image, Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, apiOrigin, type Session } from "../api";
import { brand, display } from "../brand";
import Tap from "../components/Tap";
import DotTexture from "../components/DotTexture";
import SomaDialog, { type SomaDialogSpec } from "../components/SomaDialog";
import { longDay, money } from "../member/format";
import { Empty, s as ui } from "../member/ui";
import { useCopy } from "./useCopy";
import { DISMISS_REASONS, receiptsRequest, type MobileReceipt, type ReceiptsView } from "./receipts";

// Comprobantes de WhatsApp nativos (docs/app-nativa.md → «Comprobantes nativos»): lo que falta
// resolver primero, con su foto, y las tres decisiones del administrador: registrar el pago (en el
// panel de pago web de ese socio, `onPay`), reintentar la lectura o descartarlo. El servidor dice
// qué se puede hacer con cada uno (lib/mobileReceiptsView.ts); la app no decide nada.
type Props = { session: Session; onPay: (groupSlug: string, memberId: string) => void; onSessionEnd: () => void; refreshKey: number };

const TONE: Record<MobileReceipt["outcome"]["tone"], { color: string; wash: string }> = {
  green: { color: "#2E7D4F", wash: "#E6F2EA" },
  blue: { color: "#2F5FA8", wash: "#E7EEF8" },
  amber: { color: "#8A6512", wash: brand.goldWash },
  rose: { color: "#C2412D", wash: "#FBE9E5" },
  slate: { color: "#5B6560", wash: "#EFEDE5" },
};

const received = (iso: string) =>
  new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export default function NativeReceipts({ session, onPay, onSessionEnd, refreshKey }: Props) {
  const [bump, setBump] = useState(0);
  const { data, error, refreshing, refresh } = useCopy<ReceiptsView>(session, receiptsRequest, refreshKey + bump, onSessionEnd);
  const [tab, setTab] = useState<"open" | "recent">("open");
  const [open, setOpen] = useState<MobileReceipt | null>(null);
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
  const rows = tab === "open" ? data.open : data.recent;
  return (
    <>
      <FlatList
        style={st.screen}
        contentContainerStyle={st.content}
        data={rows}
        keyExtractor={(r) => r.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[brand.forest]} />}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 12 }}>
            {error ? <Text style={st.error}>{error}</Text> : null}
            <View style={st.hero}>
              <DotTexture />
              <Text style={st.heroEyebrow}>COMPROBANTES POR WHATSAPP</Text>
              <Text style={st.heroBig}>{data.counts.open === 0 ? "Todo resuelto" : `${data.counts.open} por resolver`}</Text>
              <Text style={st.heroText}>
                {data.counts.open === 0
                  ? "Cada comprobante que llegó ya se registró o se descartó."
                  : [
                      data.counts.unidentified ? `${data.counts.unidentified} sin identificar` : "",
                      data.counts.failures ? `${data.counts.failures} con fallo técnico` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Revisa cada uno y decide qué hacer."}
              </Text>
            </View>
            <View style={st.segment} accessibilityRole="tablist">
              {(
                [
                  ["open", `Por resolver · ${data.counts.open}`],
                  ["recent", "Resueltos"],
                ] as const
              ).map(([key, label]) => (
                <Tap key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)} style={[st.segmentItem, tab === key && st.segmentOn]}>
                  <Text style={[st.segmentText, tab === key && { color: brand.ink }]}>{label}</Text>
                </Tap>
              ))}
            </View>
          </View>
        }
        ListEmptyComponent={
          tab === "open" ? <Empty title="Nada por resolver" text="Cuando llegue un comprobante que SOMA no pudo registrar solo, aparece aquí." /> : <Empty title="Aún no hay comprobantes resueltos" />
        }
        renderItem={({ item }) => <ReceiptRow receipt={item} session={session} onPress={() => setOpen(item)} />}
      />
      <ReceiptSheet
        session={session}
        receipt={open}
        onClose={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          setBump((b) => b + 1);
        }}
        onPay={(slug, memberId) => {
          setOpen(null);
          onPay(slug, memberId);
        }}
      />
    </>
  );
}

function Thumb({ receipt, session, size }: { receipt: MobileReceipt; session: Session; size: number }) {
  const [failed, setFailed] = useState(false);
  if (!receipt.hasImage || failed)
    return (
      <View style={[st.thumb, { width: size, height: size }]}>
        <Ionicons name="receipt-outline" size={size * 0.42} color={brand.muted} />
      </View>
    );
  return (
    <Image
      source={{ uri: `${apiOrigin}/api/mobile/manage/receipts/${receipt.id}/image`, headers: { Authorization: `Bearer ${session.token}` } }}
      style={[st.thumb, { width: size, height: size }]}
      onError={() => setFailed(true)}
      accessibilityLabel="Foto del comprobante"
    />
  );
}

function Pill({ receipt }: { receipt: MobileReceipt }) {
  const tone = TONE[receipt.outcome.tone];
  return (
    <View style={[st.pill, { backgroundColor: tone.wash }]}>
      <Text style={[st.pillText, { color: tone.color }]}>{receipt.outcome.label}</Text>
    </View>
  );
}

function ReceiptRow({ receipt, session, onPress }: { receipt: MobileReceipt; session: Session; onPress: () => void }) {
  return (
    <Tap accessibilityRole="button" onPress={onPress} style={st.row}>
      <Thumb receipt={receipt} session={session} size={58} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Pill receipt={receipt} />
          <Text style={st.when}>{received(receipt.receivedAt)}</Text>
        </View>
        <Text style={st.name}>{receipt.member?.name ?? (receipt.phoneEnd ? `Número que termina en ${receipt.phoneEnd}` : "Remitente sin identificar")}</Text>
        <Text style={st.detail} numberOfLines={1}>
          {[receipt.group?.name, receipt.bank].filter(Boolean).join(" · ") || receipt.cause}
        </Text>
      </View>
      <Text style={st.amount}>{receipt.amount === null ? "—" : money(receipt.amount)}</Text>
    </Tap>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <View style={st.fact}>
      <Text style={st.factLabel}>{label}</Text>
      <Text style={st.factValue} selectable>
        {value}
      </Text>
    </View>
  );
}

function ReceiptSheet({
  session,
  receipt,
  onClose,
  onDone,
  onPay,
}: {
  session: Session;
  receipt: MobileReceipt | null;
  onClose: () => void;
  onDone: () => void;
  onPay: (slug: string, memberId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dialog, setDialog] = useState<SomaDialogSpec | null>(null);
  const [zoom, setZoom] = useState(false);
  async function act(path: string, body?: unknown) {
    if (!receipt) return;
    setBusy(true);
    setMessage("");
    try {
      await api(`manage/receipts/${receipt.id}/${path}`, session, body ?? {});
      onDone();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudo completar.");
    } finally {
      setBusy(false);
    }
  }
  const askDismiss = () =>
    setDialog({
      title: "Descartar comprobante",
      message: "No registra ningún pago. ¿Por qué lo descartas?",
      icon: "trash-outline",
      tone: "danger",
      actions: [
        ...DISMISS_REASONS.map((reason) => ({ label: reason, tone: "danger" as const, onPress: () => void act("dismiss", { reason }) })),
        { label: "Cancelar", tone: "cancel" as const },
      ],
    });
  return (
    <Modal visible={!!receipt} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={st.sheet}>
        <View style={[st.sheetTop, { paddingTop: 6 + insets.top }]}>
          <Tap accessibilityRole="button" accessibilityLabel="Volver a los comprobantes" onPress={onClose} style={st.iconButton} hitSlop={6}>
            <Ionicons name="arrow-back" size={24} color={brand.forest} />
          </Tap>
          <Text style={st.sheetTitle}>Comprobante</Text>
          {receipt ? <Pill receipt={receipt} /> : null}
        </View>
        {receipt ? (
          <>
            <ScrollView contentContainerStyle={[st.content, { paddingBottom: 24 }]}>
              <Tap accessibilityRole="button" accessibilityLabel="Ver la foto completa" onPress={() => receipt.hasImage && setZoom(true)} style={st.photo}>
                <ReceiptImage receipt={receipt} session={session} />
              </Tap>
              <View style={st.card}>
                <Text style={st.bigAmount}>{receipt.amount === null ? "Monto no leído" : money(receipt.amount)}</Text>
                <Fact label="Socio" value={receipt.member?.name ?? null} />
                <Fact label="Grupo" value={receipt.group?.name ?? null} />
                <Fact label="Banco" value={receipt.bank} />
                <Fact label="Fecha del pago" value={receipt.paidDay ? longDay(receipt.paidDay) : null} />
                <Fact label="N.º de transacción" value={receipt.transactionId} />
                <Fact label="Llegó" value={received(receipt.receivedAt)} />
                <Fact label="Desde" value={receipt.phoneEnd ? `Número que termina en ${receipt.phoneEnd}` : null} />
                <Fact label="Mensaje" value={receipt.caption} />
              </View>
              <View style={st.card}>
                <Text style={ui.eyebrow}>{receipt.cause}</Text>
                {receipt.summary ? <Text style={ui.label}>{receipt.summary}</Text> : null}
                {receipt.action ? <Text style={ui.text}>{receipt.action}</Text> : null}
              </View>
              {message ? <Text style={st.error}>{message}</Text> : null}
            </ScrollView>
            {receipt.canPay || receipt.canRetry || receipt.canDismiss ? (
              <View style={[st.footer, { paddingBottom: 12 + insets.bottom }]}>
                {receipt.canPay && receipt.group?.slug && receipt.member ? (
                  <Tap
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => onPay(receipt.group!.slug!, receipt.member!.id)}
                    style={st.primary}
                  >
                    <Ionicons name="cash-outline" size={20} color="#FFFFFF" />
                    <Text style={st.primaryText}>Registrar pago</Text>
                  </Tap>
                ) : null}
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {receipt.canRetry ? (
                    <Tap accessibilityRole="button" disabled={busy} onPress={() => void act("retry")} style={st.secondary}>
                      <Ionicons name="refresh" size={18} color={brand.forest} />
                      <Text style={st.secondaryText}>Reintentar lectura</Text>
                    </Tap>
                  ) : null}
                  {receipt.canDismiss ? (
                    <Tap accessibilityRole="button" disabled={busy} onPress={askDismiss} style={st.secondary}>
                      <Ionicons name="trash-outline" size={18} color="#B4321F" />
                      <Text style={[st.secondaryText, { color: "#B4321F" }]}>Descartar</Text>
                    </Tap>
                  ) : null}
                </View>
                {busy ? <ActivityIndicator color={brand.forest} /> : null}
              </View>
            ) : null}
            <Modal visible={zoom} transparent animationType="fade" onRequestClose={() => setZoom(false)} statusBarTranslucent>
              <Tap accessibilityRole="button" accessibilityLabel="Cerrar la foto" onPress={() => setZoom(false)} style={st.zoom}>
                <ReceiptImage receipt={receipt} session={session} contain />
              </Tap>
            </Modal>
          </>
        ) : null}
        <SomaDialog spec={dialog} onClose={() => setDialog(null)} />
      </View>
    </Modal>
  );
}

function ReceiptImage({ receipt, session, contain }: { receipt: MobileReceipt; session: Session; contain?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!receipt.hasImage || failed)
    return (
      <View style={st.noPhoto}>
        <Ionicons name="image-outline" size={36} color={brand.muted} />
        <Text style={ui.small}>{receipt.hasImage ? "No se pudo abrir la foto." : "Este comprobante no trae foto."}</Text>
      </View>
    );
  return (
    <Image
      source={{ uri: `${apiOrigin}/api/mobile/manage/receipts/${receipt.id}/image`, headers: { Authorization: `Bearer ${session.token}` } }}
      style={contain ? { width: "100%", height: "100%" } : { width: "100%", height: 320 }}
      resizeMode="contain"
      onError={() => setFailed(true)}
      accessibilityLabel="Foto del comprobante"
    />
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: brand.paper },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: brand.paper },
  error: { color: "#B42318", fontSize: 14, fontWeight: "600" },
  hero: { backgroundColor: brand.forest, borderRadius: 26, padding: 20, overflow: "hidden", gap: 6 },
  heroEyebrow: { color: brand.gold, fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  heroBig: { color: "#FFFFFF", fontFamily: display, fontSize: 32 },
  heroText: { color: "rgba(255,255,255,0.88)", fontSize: 15, lineHeight: 21 },
  segment: { flexDirection: "row", backgroundColor: "#ECE9DF", borderRadius: 16, padding: 4 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: "#FFFFFF" },
  segmentText: { fontSize: 15, fontWeight: "800", color: brand.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#FFFFFF", borderRadius: 20, padding: 12, minHeight: 82 },
  thumb: { borderRadius: 14, backgroundColor: "#EFEDE5", alignItems: "center", justifyContent: "center" },
  pill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 12, fontWeight: "800" },
  when: { fontSize: 12, color: brand.muted },
  name: { fontSize: 16, fontWeight: "700", color: brand.ink },
  detail: { fontSize: 13, color: brand.muted },
  amount: { fontFamily: display, fontSize: 18, color: brand.ink },
  sheet: { flex: 1, backgroundColor: brand.paper },
  sheetTop: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#FFFFFF", paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1, borderColor: brand.line },
  sheetTitle: { flex: 1, fontFamily: display, fontSize: 19, color: brand.ink },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  photo: { backgroundColor: "#FFFFFF", borderRadius: 22, overflow: "hidden" },
  noPhoto: { height: 160, alignItems: "center", justifyContent: "center", gap: 8 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 22, padding: 18, gap: 8 },
  bigAmount: { fontFamily: display, fontSize: 34, color: brand.ink },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 2 },
  factLabel: { fontSize: 14, color: brand.muted },
  factValue: { fontSize: 15, color: brand.ink, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 10, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderColor: brand.line },
  primary: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: brand.forest, borderRadius: 16, minHeight: 54, paddingHorizontal: 22 },
  primaryText: { color: "#FFFFFF", fontWeight: "800", fontSize: 17 },
  secondary: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", borderRadius: 14, minHeight: 48, borderWidth: 1, borderColor: brand.line, backgroundColor: "#FFFFFF" },
  secondaryText: { color: brand.forest, fontWeight: "800", fontSize: 15 },
  zoom: { flex: 1, backgroundColor: "#000000", padding: 8 },
});
