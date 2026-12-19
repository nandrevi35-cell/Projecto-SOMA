import React, { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, type Session } from "../../api";
import { brand, display } from "../../brand";
import { useSession } from "../../sessionContext";
import { sessionEndMessage } from "../../member/useMemberGroup";
import { Loading } from "../../member/parts";
import { loadWithCopy, peekCopy, saveCopy } from "../../offline/store";
import { Card, Eyebrow, Hero, Screen, s as ui } from "../../member/ui";
import { Field, FormError, GhostButton, Note, PrimaryButton, Segmented, Sheet, TextBox, DateField } from "../../member/finance/kit";
import { Avatar } from "../../member/Avatar";
import { passwordChecks, passwordReady } from "../../passwordRules";
import { NO_AUTOFILL } from "../../components/access/noAutofill";
import SomaDialog, { type SomaDialogSpec } from "../../components/SomaDialog";
import Tap from "../../components/Tap";

// Perfil del socio (docs/perfil.md). La app solo dibuja: el gateway manda `view` con cada dato
// ya en palabras (frontend/src/lib/profile.ts, buildMobileProfileView), como la web.

type Row = {
  key: "nombres" | "cedula" | "fecha_nacimiento" | "sexo" | "email" | "telefono";
  kind: "request" | "email" | "phone";
  label: string;
  value: string;
  action: string;
  hint: string | null;
  badge: string | null;
  pending: { id: string; text: string } | null;
};
type ProfileView = {
  greeting: string;
  fullName: string;
  since: string | null;
  initials: string;
  avatar: string | null;
  nickname: string | null;
  firstName: string;
  cedula: string;
  rows: Row[];
  pendingPhone: { changeId: string; phone: string; phoneText: string } | null;
  phoneText: string;
  history: { id: string; status: string; statusText: string; text: string; note: string | null }[];
  editValues: Record<string, string>;
  avatars: { id: string; label: string }[];
  /** «Eliminar mi cuenta» (docs/eliminar-cuenta.md); falta si la web todavía no lo tiene. */
  deletion?: {
    requestId: string | null;
    status: { tone: "pending" | "info"; title: string; text: string; canCancel: boolean } | null;
    explainer: string[];
  };
};
type Profile = { view: ProfileView };
type RequestField = "nombres" | "cedula" | "fecha_nacimiento" | "sexo";
type Dialog = { kind: "avatar" } | { kind: "nickname" } | { kind: "email" } | { kind: "phone" } | { kind: "password" } | { kind: "delete" } | { kind: "request"; field: RequestField; label: string } | null;

const PRIVACY_URL = "https://bancasoma.online/privacidad";

const ICON: Record<Row["key"], React.ComponentProps<typeof Ionicons>["name"]> = {
  nombres: "person-outline",
  cedula: "card-outline",
  fecha_nacimiento: "gift-outline",
  sexo: "male-female-outline",
  email: "mail-outline",
  telefono: "logo-whatsapp",
};

function todayEcuador() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function MemberProfileScreen() {
  const insets = useSafeAreaInsets();
  const { session, signIn, signOut, updateUser } = useSession();
  // El último perfil visto (o el que «Mis grupos» precargó) aparece al instante.
  const [profile, setProfile] = useState<ProfileView | null>(() => peekCopy<Profile>(session?.user.id, "profile")?.data.view ?? null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirm, setConfirm] = useState<SomaDialogSpec | null>(null);

  const apply = useCallback((data: Profile) => {
    setProfile(data.view);
    void updateUser({ firstName: data.view.greeting, nickname: data.view.nickname, avatar: data.view.avatar });
  }, [updateUser]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const result = await loadWithCopy<Profile>("profile", session, "profile", (copy) => setProfile((current) => current ?? copy.data.view));
      if (result.savedAt === null) apply(result.data);
      else setProfile(result.data.view);
      setError("");
    } catch (err) {
      const ended = sessionEndMessage(err);
      if (ended) void signOut(ended);
      else setError(err instanceof Error ? err.message : "No pudimos abrir tu perfil.");
    }
    // Solo al abrir: `apply` cambia la sesión y no debe volver a pedir el perfil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const send = useCallback(async (path: string, body?: object, method?: "POST" | "PUT" | "DELETE") => {
    const data = await api<Profile>(path, session, body, method);
    if (session) void saveCopy(session.user.id, "profile", data);
    apply(data);
    return data;
  }, [apply, session]);

  function logout() {
    setConfirm({
      icon: "log-out-outline",
      title: "¿Salir de SOMA?",
      message: "Tu cuenta sigue vinculada a este celular: vuelves a entrar como la vinculaste.",
      actions: [
        {
          label: "Salir",
          tone: "primary",
          onPress: () => {
            if (session && !session.offline) void api("auth/logout", session, {}).catch(() => undefined);
            void signOut("");
          },
        },
        { label: "Quedarme", tone: "cancel" },
      ],
    });
  }

  function cancelRequest(row: Row) {
    if (!row.pending) return;
    const id = row.pending.id;
    setConfirm({
      icon: "close-circle-outline",
      title: "¿Cancelar la solicitud?",
      message: `Ya no se revisará el cambio de ${row.label.toLowerCase()}.`,
      actions: [
        { label: "Cancelar solicitud", tone: "danger", onPress: () => void send(`profile/requests/${id}`, undefined, "DELETE").catch((e) => setError(e instanceof Error ? e.message : "No se pudo cancelar.")) },
        { label: "Dejarla", tone: "cancel" },
      ],
    });
  }

  function cancelDeletion() {
    const id = profile?.deletion?.requestId;
    if (!id) return;
    setConfirm({
      icon: "close-circle-outline",
      title: "¿Cancelar el pedido?",
      message: "Tu cuenta seguirá activa.",
      actions: [
        { label: "Sí, cancelar", tone: "primary", onPress: () => void send(`profile/deletion/${id}`, undefined, "DELETE").catch((e) => setError(e instanceof Error ? e.message : "No se pudo cancelar.")) },
        { label: "Dejarlo", tone: "cancel" },
      ],
    });
  }

  const offline = !!session?.offline;
  return (
    <View style={{ flex: 1, backgroundColor: brand.paper }}>
      <StatusBar style="light" />
      <View style={[st.top, { paddingTop: insets.top + 8 }]}>
        <Tap accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} hitSlop={10} style={st.back}>
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          <Text style={st.topText}>Mi perfil</Text>
        </Tap>
      </View>
      {!profile ? (
        <Loading error={offline ? "Tu perfil se ve con internet." : error} onRetry={offline ? undefined : () => void load()} />
      ) : (
        <Screen>
          <Hero>
            <View style={{ alignItems: "center", gap: 10 }}>
              <Tap accessibilityRole="button" accessibilityLabel="Cambiar avatar" onPress={() => setDialog({ kind: "avatar" })} style={st.avatarRing}>
                <Avatar avatar={profile.avatar} initials={profile.initials} size={96} />
                <View style={st.pencil}><Ionicons name="pencil" size={16} color={brand.forestDeep} /></View>
              </Tap>
              <Text style={st.hello}>Hola, {profile.greeting}</Text>
              <Text style={[ui.heroText, { textAlign: "center" }]}>{profile.fullName}</Text>
              {profile.since ? <Text style={[ui.heroText, { fontSize: 14 }]}>{profile.since}</Text> : null}
            </View>
          </Hero>

          <Card>
            <Eyebrow>¿Cómo quieres que te llamemos?</Eyebrow>
            <Tap accessibilityRole="button" onPress={() => setDialog({ kind: "nickname" })} style={st.rowPress}>
              <View style={st.rowIcon}><Ionicons name="happy-outline" size={22} color={brand.forest} /></View>
              <View style={{ flex: 1 }}>
                <Text style={ui.label}>{profile.nickname || "Sin apodo"}</Text>
                <Text style={ui.small}>Así te saludamos: Hola, {profile.greeting}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={brand.forest} />
            </Tap>
          </Card>

          <Card>
            <Eyebrow>Tus datos</Eyebrow>
            {profile.rows.map((row, index) => (
              <View key={row.key}>
                {index ? <View style={ui.divider} /> : null}
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`${row.label}: ${row.value}. ${row.pending ? "En revisión" : row.action}`}
                  disabled={!!row.pending}
                  onPress={() => {
                    if (row.kind === "email") setDialog({ kind: "email" });
                    else if (row.kind === "phone") setDialog({ kind: "phone" });
                    else setDialog({ kind: "request", field: row.key as RequestField, label: row.label });
                  }}
                  style={st.rowPress}
                >
                  <View style={st.rowIcon}><Ionicons name={ICON[row.key]} size={21} color={brand.forest} /></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={st.rowLabel}>{row.label}</Text>
                    <Text style={ui.label}>
                      {row.value}
                      {row.badge ? <Text style={st.badge}>{`  ${row.badge}`}</Text> : null}
                    </Text>
                    {row.hint ? <Text style={ui.small}>{row.hint}</Text> : null}
                    {!row.pending ? <Text style={st.action}>{row.action}</Text> : null}
                  </View>
                  {!row.pending ? <Ionicons name="chevron-forward" size={20} color={brand.forest} /> : null}
                </Tap>
                {row.pending ? (
                  <View style={st.pending}>
                    <Text style={st.pendingText}>{row.pending.text} La respuesta aparecerá aquí, en tu perfil.</Text>
                    <Tap accessibilityRole="button" onPress={() => cancelRequest(row)} hitSlop={8} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
                      <Text style={st.cancel}>Cancelar solicitud</Text>
                    </Tap>
                  </View>
                ) : null}
              </View>
            ))}
          </Card>

          {profile.history.length ? (
            <Card>
              <Eyebrow>Tus solicitudes recientes</Eyebrow>
              {profile.history.map((item) => (
                <View key={item.id} style={st.history}>
                  <Text style={[st.status, item.status === "approved" ? st.statusOk : item.status === "rejected" ? st.statusNo : null]}>{item.statusText}</Text>
                  <Text style={ui.text}>{item.text}</Text>
                  {item.note ? <Text style={ui.small}>«{item.note}»</Text> : null}
                </View>
              ))}
            </Card>
          ) : null}

          <Card>
            <Eyebrow>Seguridad</Eyebrow>
            <Tap accessibilityRole="button" onPress={() => setDialog({ kind: "password" })} style={st.rowPress}>
              <View style={st.rowIcon}><Ionicons name="key-outline" size={21} color={brand.forest} /></View>
              <View style={{ flex: 1 }}>
                <Text style={ui.label}>Contraseña</Text>
                <Text style={ui.small}>Con ella entras en la web y cuando el celular la pide.</Text>
                <Text style={st.action}>Cambiar</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={brand.forest} />
            </Tap>
            <View style={ui.divider} />
            <Tap accessibilityRole="button" onPress={logout} style={st.logout}>
              <Ionicons name="log-out-outline" size={20} color="#C2412D" />
              <Text style={st.logoutText}>Salir de SOMA</Text>
            </Tap>
          </Card>

          {profile.deletion && !offline ? (
            <Card>
              <Eyebrow>Tu cuenta</Eyebrow>
              {profile.deletion.status ? (
                <View style={[st.pending, { marginLeft: 0 }, profile.deletion.status.tone === "info" && { backgroundColor: brand.paper }]}>
                  <Text style={[st.pendingText, { fontWeight: "800" }]}>{profile.deletion.status.title}</Text>
                  <Text style={st.pendingText}>{profile.deletion.status.text}</Text>
                  {profile.deletion.status.canCancel ? (
                    <Tap accessibilityRole="button" onPress={cancelDeletion} hitSlop={8} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
                      <Text style={st.cancel}>Cancelar el pedido</Text>
                    </Tap>
                  ) : null}
                </View>
              ) : null}
              {!profile.deletion.status?.canCancel ? (
                <Tap accessibilityRole="button" onPress={() => setDialog({ kind: "delete" })} style={st.logout}>
                  <Ionicons name="person-remove-outline" size={20} color="#C2412D" />
                  <Text style={st.logoutText}>Eliminar mi cuenta</Text>
                </Tap>
              ) : null}
            </Card>
          ) : null}

          <Tap accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
            <Text style={[st.action, { textDecorationLine: "underline" }]}>Política de privacidad</Text>
          </Tap>
        </Screen>
      )}

      {profile && dialog?.kind === "avatar" ? <AvatarSheet profile={profile} send={send} onClose={() => setDialog(null)} /> : null}
      {profile && dialog?.kind === "nickname" ? <NicknameSheet profile={profile} send={send} onClose={() => setDialog(null)} /> : null}
      {profile && dialog?.kind === "email" ? <EmailSheet profile={profile} send={send} onClose={() => setDialog(null)} /> : null}
      {profile && dialog?.kind === "phone" ? <PhoneSheet profile={profile} session={session} send={send} onClose={() => setDialog(null)} /> : null}
      {profile && dialog?.kind === "request" ? <RequestSheet profile={profile} field={dialog.field} label={dialog.label} send={send} onClose={() => setDialog(null)} /> : null}
      {profile?.deletion && dialog?.kind === "delete" ? <DeleteSheet explainer={profile.deletion.explainer} send={send} onClose={() => setDialog(null)} /> : null}
      {profile && dialog?.kind === "password" ? (
        <PasswordSheet
          profile={profile}
          onClose={() => setDialog(null)}
          onDone={async (password) => {
            // Cambiar la contraseña cierra la sesión: se vuelve a entrar con la nueva.
            const next = await api<Session>("auth/login", null, { identifier: profile.cedula, password });
            await signIn(next);
          }}
        />
      ) : null}
      <SomaDialog spec={confirm} onClose={() => setConfirm(null)} />
    </View>
  );
}

type Send = (path: string, body?: object, method?: "POST" | "PUT" | "DELETE") => Promise<Profile>;
const message = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(message(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function AvatarSheet({ profile, send, onClose }: { profile: ProfileView; send: Send; onClose: () => void }) {
  const [choice, setChoice] = useState<string | null>(profile.avatar);
  const { busy, error, run } = useBusy();
  const options = [{ id: null as string | null, label: "Mis iniciales" }, ...profile.avatars];
  return (
    <Sheet visible title="Elige tu avatar" busy={busy} onClose={onClose}>
      <View style={st.grid}>
        {options.map((option) => {
          const on = choice === option.id;
          return (
            <Tap key={option.id ?? "iniciales"} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={option.label} onPress={() => setChoice(option.id)} style={[st.option, on && st.optionOn]}>
              <Avatar avatar={option.id} initials={profile.initials} size={64} />
              <Text style={[st.optionText, on && { color: brand.forest }]} numberOfLines={1}>{option.label}</Text>
            </Tap>
          );
        })}
      </View>
      <FormError text={error} />
      <PrimaryButton label="Usar este avatar" busy={busy} disabled={choice === profile.avatar} onPress={() => void run(async () => { await send("profile", { avatar: choice }, "PUT"); onClose(); }, "No se pudo guardar.")} />
    </Sheet>
  );
}

function DeleteSheet({ explainer, send, onClose }: { explainer: string[]; send: Send; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, run } = useBusy();
  return (
    <Sheet visible title="Eliminar mi cuenta" busy={busy} onClose={onClose}>
      {explainer.map((line) => <Note key={line}>{`• ${line}`}</Note>)}
      <Field label="¿Por qué te vas? (opcional)">
        <TextBox value={reason} onChangeText={setReason} multiline maxLength={300} />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Pedir que eliminen mi cuenta" tone="danger" busy={busy} onPress={() => void run(async () => { await send("profile/deletion", reason.trim() ? { reason: reason.trim() } : {}, "POST"); onClose(); }, "No se pudo enviar.")} />
    </Sheet>
  );
}

function NicknameSheet({ profile, send, onClose }: { profile: ProfileView; send: Send; onClose: () => void }) {
  const [value, setValue] = useState(profile.nickname ?? "");
  const { busy, error, run } = useBusy();
  const clean = value.replace(/\s+/g, " ").trim();
  const tooLong = clean.length > 30;
  return (
    <Sheet visible title="Tu apodo" subtitle="Aparece en tus saludos de la app, la web y los WhatsApp de SOMA. En las listas del grupo sigue tu nombre completo." busy={busy} onClose={onClose}>
      <Field label="Apodo" hint={tooLong ? "Máximo 30 caracteres." : `Así te saludamos: Hola, ${clean || profile.firstName}`}>
        <TextBox value={value} onChangeText={setValue} placeholder={`Si lo dejas vacío: ${profile.firstName}`} maxLength={40} autoFocus autoCapitalize="words" />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Guardar apodo" busy={busy} disabled={tooLong || clean === (profile.nickname ?? "")} onPress={() => void run(async () => { await send("profile", { nickname: clean || null }, "PUT"); onClose(); }, "No se pudo guardar.")} />
    </Sheet>
  );
}

function EmailSheet({ profile, send, onClose }: { profile: ProfileView; send: Send; onClose: () => void }) {
  const [email, setEmail] = useState(profile.editValues.email ?? "");
  const { busy, error, run } = useBusy();
  return (
    <Sheet visible title="Tu correo" busy={busy} onClose={onClose}>
      <Field label="Correo">
        <TextBox value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoFocus />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Guardar correo" busy={busy} disabled={!email.trim() || email.trim().toLowerCase() === (profile.editValues.email ?? "").toLowerCase()} onPress={() => void run(async () => { await send("profile", { email: email.trim() }, "PUT"); onClose(); }, "No se pudo guardar.")} />
    </Sheet>
  );
}

function PhoneSheet({ profile, session, send, onClose }: { profile: ProfileView; session: Session | null; send: Send; onClose: () => void }) {
  const [phone, setPhone] = useState(profile.pendingPhone?.phone ?? "");
  const [change, setChange] = useState<{ id: string; phoneText: string } | null>(profile.pendingPhone ? { id: profile.pendingPhone.changeId, phoneText: profile.pendingPhone.phoneText } : null);
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const { busy, error, run } = useBusy();
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const start = () => run(async () => {
    const body = await api<{ changeId: string; phone: string; phoneText?: string; resendAfter?: number }>("profile/phone", session, { phone });
    setChange({ id: body.changeId, phoneText: body.phone });
    setPhone(body.phone);
    setCode("");
    setWait(Number(body.resendAfter) || 60);
  }, "No pudimos enviar el código.");
  return (
    <Sheet visible title="Cambiar tu WhatsApp" busy={busy} onClose={onClose}>
      {!change ? (
        <>
          <Note>Te enviaremos un código a tu número nuevo. Hasta que lo escribas, tus avisos siguen llegando al {profile.phoneText}.</Note>
          <Field label="Tu número nuevo">
            <TextBox value={phone} onChangeText={(t) => setPhone(t.replace(/[^\d+ ]/g, "").slice(0, 16))} keyboardType="phone-pad" placeholder="09…" autoFocus />
          </Field>
          <FormError text={error} />
          <PrimaryButton label="Enviarme el código" busy={busy} disabled={phone.replace(/\D/g, "").length < 9} onPress={() => void start()} />
        </>
      ) : (
        <>
          <Note>Escribe el código de 6 números que llegó por WhatsApp al {change.phoneText}. Vence en 10 minutos.</Note>
          <Field label="Código">
            <TextBox {...NO_AUTOFILL} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} autoFocus style={st.code} />
          </Field>
          <FormError text={error} />
          <PrimaryButton label="Confirmar mi número" busy={busy} disabled={code.length !== 6} onPress={() => void run(async () => { await send("profile/phone/verify", { changeId: change.id, code }); onClose(); }, "No pudimos verificar el código.")} />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <GhostButton label="Otro número" onPress={() => { setChange(null); setCode(""); }} />
            <GhostButton label={wait > 0 ? `Reenviar en ${wait} s` : "Reenviar código"} disabled={wait > 0 || busy} onPress={() => void start()} />
          </View>
        </>
      )}
    </Sheet>
  );
}

function RequestSheet({ profile, field, label, send, onClose }: { profile: ProfileView; field: RequestField; label: string; send: Send; onClose: () => void }) {
  const [value, setValue] = useState<Record<string, string>>(() => {
    const v = profile.editValues;
    if (field === "nombres") return { first_name: v.first_name, middle_name: v.middle_name, last_name: v.last_name, second_last_name: v.second_last_name };
    return { [field]: v[field] ?? "" };
  });
  const [note, setNote] = useState("");
  const { busy, error, run } = useBusy();
  const set = (key: string) => (text: string) => setValue((current) => ({ ...current, [key]: text }));
  const correction = field === "nombres" || field === "cedula";
  return (
    <Sheet
      visible
      title={`${correction ? "Corregir" : "Cambiar"} ${label.toLowerCase()}`}
      subtitle={correction ? "Escribe el dato correcto. La administración lo comparará con tu documento antes de cambiarlo." : "La administración revisará el cambio antes de guardarlo."}
      busy={busy}
      onClose={onClose}
    >
      {field === "fecha_nacimiento" ? (
        <Field label="Fecha de nacimiento">
          <DateField value={value.fecha_nacimiento} onChange={set("fecha_nacimiento")} today={todayEcuador()} max={todayEcuador()} />
        </Field>
      ) : null}
      {field === "sexo" ? <Segmented value={value.sexo || "F"} options={[{ value: "F", label: "Mujer" }, { value: "M", label: "Hombre" }]} onChange={set("sexo")} /> : null}
      {field === "nombres" ? (
        <>
          <Field label="Primer nombre"><TextBox value={value.first_name} onChangeText={set("first_name")} autoCapitalize="words" /></Field>
          <Field label="Segundo nombre"><TextBox value={value.middle_name} onChangeText={set("middle_name")} autoCapitalize="words" /></Field>
          <Field label="Primer apellido"><TextBox value={value.last_name} onChangeText={set("last_name")} autoCapitalize="words" /></Field>
          <Field label="Segundo apellido"><TextBox value={value.second_last_name} onChangeText={set("second_last_name")} autoCapitalize="words" /></Field>
        </>
      ) : null}
      {field === "cedula" ? (
        <Field label="Cédula"><TextBox {...NO_AUTOFILL} value={value.cedula} onChangeText={(t) => setValue({ cedula: t.replace(/\D/g, "").slice(0, 10) })} keyboardType="number-pad" maxLength={10} /></Field>
      ) : null}
      <Field label="Comentario para la administración (opcional)">
        <TextBox value={note} onChangeText={setNote} multiline maxLength={300} />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Enviar solicitud" busy={busy} onPress={() => void run(async () => { await send("profile/requests", { field, value, ...(note.trim() ? { note: note.trim() } : {}) }); onClose(); }, "No se pudo enviar.")} />
    </Sheet>
  );
}

function PasswordSheet({ profile, onClose, onDone }: { profile: ProfileView; onClose: () => void; onDone: (password: string) => Promise<void> }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, run } = useBusy();
  const checks = passwordChecks(next, again, profile.cedula);
  return (
    <Sheet visible title="Cambiar contraseña" busy={busy} onClose={onClose}>
      <Field label="Contraseña actual"><TextBox {...NO_AUTOFILL} value={current} onChangeText={setCurrent} secureTextEntry /></Field>
      <Field label="Contraseña nueva"><TextBox {...NO_AUTOFILL} value={next} onChangeText={setNext} secureTextEntry /></Field>
      <Field label="Repite la contraseña nueva"><TextBox {...NO_AUTOFILL} value={again} onChangeText={setAgain} secureTextEntry /></Field>
      <View style={{ gap: 4 }}>
        {checks.map((check) => (
          <Text key={check.id} style={[ui.small, check.ok && { color: brand.forest, fontWeight: "700" }]}>{check.ok ? "✓" : "○"} {check.label}</Text>
        ))}
      </View>
      <FormError text={error} />
      <PrimaryButton
        label="Cambiar contraseña"
        busy={busy}
        disabled={!current || !passwordReady(next, again, profile.cedula)}
        onPress={() => void run(async () => {
          await api("auth/change-password", null, { cedula: profile.cedula, currentPassword: current, newPassword: next });
          await onDone(next);
          onClose();
        }, "No se pudo cambiar la contraseña.")}
      />
    </Sheet>
  );
}

const st = StyleSheet.create({
  top: { backgroundColor: brand.forest, paddingHorizontal: 12, paddingBottom: 12 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  topText: { fontFamily: display, fontSize: 20, color: "#FFFFFF" },
  avatarRing: { borderRadius: 60, borderWidth: 4, borderColor: "rgba(201,162,74,0.45)" },
  pencil: { position: "absolute", right: -4, bottom: -4, width: 34, height: 34, borderRadius: 17, backgroundColor: brand.gold, alignItems: "center", justifyContent: "center" },
  hello: { fontFamily: display, fontSize: 30, color: "#FFFFFF", textAlign: "center" },
  rowPress: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 6 },
  rowIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: brand.paper, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontSize: 12, fontWeight: "800", letterSpacing: 1, color: brand.muted, textTransform: "uppercase" },
  badge: { fontSize: 13, color: brand.forest, fontWeight: "800" },
  action: { color: brand.forest, fontWeight: "800", fontSize: 15, marginTop: 2 },
  pending: { backgroundColor: brand.goldWash, borderRadius: 16, padding: 12, marginBottom: 6, marginLeft: 54, gap: 2 },
  pendingText: { color: "#5B4410", fontSize: 14, lineHeight: 19 },
  cancel: { color: "#C2412D", fontWeight: "800", fontSize: 14 },
  history: { backgroundColor: brand.paper, borderRadius: 16, padding: 12, gap: 2 },
  status: { alignSelf: "flex-start", fontSize: 12, fontWeight: "800", color: brand.muted, backgroundColor: "#EFEDE6", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  statusOk: { color: brand.forest, backgroundColor: "#E7EFE6" },
  statusNo: { color: "#C2412D", backgroundColor: "#FDF3F1" },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48 },
  logoutText: { color: "#C2412D", fontWeight: "800", fontSize: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" },
  option: { width: "31%", alignItems: "center", gap: 4, borderRadius: 18, paddingVertical: 10, borderWidth: 2, borderColor: "transparent" },
  optionOn: { borderColor: brand.forest, backgroundColor: "#E7EFE6" },
  optionText: { fontSize: 12, fontWeight: "700", color: brand.muted },
  code: { textAlign: "center", fontFamily: display, fontSize: 26, letterSpacing: 8 },
});
