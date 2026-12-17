import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { api, ApiError, type Session } from "../../api";
import { brand, display } from "../../brand";
import { useSession } from "../../sessionContext";
import CreatePasswordScreen from "../CreatePasswordScreen";
import SomaDialog, { type SomaDialogSpec } from "../SomaDialog";
import { biometricSupport, confirmBiometric, type BiometricSupport } from "../../access/biometrics";
import { addAccount, checkOfflinePin, deviceId, deviceName, forgetAccount, loadAccounts, readSecret, rememberPin, setMethod } from "../../access/links";
import { isConnectionError, loadQueue } from "../../offline/store";
import { countdown, greetingName, initials, methodLabel, onlyDigits, pinProblem, type LinkedAccount, type UnlockMethod } from "../../access/model";
import PinPad from "./PinPad";
import RecoverPassword from "./RecoverPassword";
import { NO_AUTOFILL } from "./noAutofill";
import { AccessShell, ErrorText, footerStyle, k, LinkButton, Notice, OptionRow, PrimaryButton } from "./kit";

type LinkedSession = Session & { link: { id: string; secret: string } };
type Challenge = { challengeId: string; phoneHint: string; resendAfter: number };

type Stage =
  | { kind: "loading" }
  | { kind: "welcome" }
  | { kind: "credentials" }
  | { kind: "activation"; cedula: string; current: string }
  | { kind: "code"; challengeId: string; phoneHint: string; resendAt: number }
  | { kind: "choose"; session: Session; account: LinkedAccount; secret: string; fresh: boolean }
  | { kind: "pin"; session: Session; account: LinkedAccount; secret: string; first: string }
  | { kind: "accounts" }
  | { kind: "unlock"; account: LinkedAccount; mode: UnlockMethod; change: boolean }
  | { kind: "recover"; cedula: string; back: Extract<Stage, { kind: "credentials" | "unlock" }> };

const GONE = "Esta cuenta ya no está vinculada a este celular. Vuelve a vincularla.";

/**
 * Acceso a la app como la de un banco (docs/vincular-cuenta.md, decisión del usuario
 * 2026-12-16). La primera vez se vincula la cuenta: cédula y contraseña, y un código que llega
 * por WhatsApp. Luego se elige huella, PIN o nada. Un celular puede tener varias cuentas.
 */
export default function AccessFlow({ version, onCheckUpdates }: { version: string; onCheckUpdates: () => void }) {
  const { signIn, signInOffline, lockedSubject, message: endMessage, clearMessage } = useSession();
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [bio, setBio] = useState<BiometricSupport>({ available: false, label: "huella", icon: "finger-print" });
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<SomaDialogSpec | null>(null);

  const home = useCallback((list: LinkedAccount[], message = "") => {
    setError("");
    setNotice(message);
    setPassword("");
    // Se bloqueó una cuenta (al cerrar o salir de la app): se abre directo en ella.
    const locked = lockedSubject ? list.find((account) => account.subject === lockedSubject) : undefined;
    if (!list.length) setStage({ kind: "welcome" });
    else if (locked) setStage({ kind: "unlock", account: locked, mode: locked.method, change: false });
    else if (list.length === 1) setStage({ kind: "unlock", account: list[0], mode: list[0].method, change: false });
    else setStage({ kind: "accounts" });
  }, [lockedSubject]);

  useEffect(() => {
    let alive = true;
    Promise.all([loadAccounts(), biometricSupport()])
      .then(([list, support]) => {
        if (!alive) return;
        setAccounts(list);
        setBio(support);
        home(list);
      })
      .catch(() => alive && home([]));
    return () => {
      alive = false;
    };
  }, [home]);

  const go = (next: Stage) => {
    setError("");
    setNotice("");
    clearMessage();
    setStage(next);
  };

  async function lost(account: LinkedAccount, message = GONE) {
    const list = await forgetAccount(account.linkId);
    setAccounts(list);
    home(list, message);
  }

  // --- Vincular ---

  async function requestCode(id: string, pass: string) {
    setBusy(true);
    setError("");
    try {
      const result = await api<Challenge>("auth/device-link/start", null, {
        identifier: id.trim(), password: pass, deviceId: await deviceId(), deviceName: deviceName(),
      });
      go({ kind: "code", challengeId: result.challengeId, phoneHint: result.phoneHint, resendAt: Date.now() + result.resendAfter * 1000 });
    } catch (e) {
      if (e instanceof ApiError && e.code === "ACTIVATION_REQUIRED") {
        go({ kind: "activation", cedula: id.trim(), current: pass });
        return;
      }
      setError(e instanceof Error ? e.message : "No pudimos enviar el código.");
    } finally {
      setBusy(false);
    }
  }

  async function createPassword(cedula: string, current: string, next: string) {
    setBusy(true);
    setError("");
    try {
      await api("auth/change-password", null, { cedula, currentPassword: current, newPassword: next });
      setPassword(next);
      await requestCode(cedula, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu contraseña. Inténtalo de nuevo.");
      setBusy(false);
    }
  }

  async function verify(challengeId: string, code: string) {
    setBusy(true);
    setError("");
    try {
      const result = await api<LinkedSession>("auth/device-link/verify", null, { challengeId, code, deviceId: await deviceId(), deviceName: deviceName() });
      const { link, ...session } = result;
      const account: LinkedAccount = {
        linkId: link.id,
        subject: session.user.id,
        role: session.role,
        identifier: identifier.trim(),
        name: session.user.name,
        firstName: session.user.firstName || "",
        method: "password",
        linkedAt: Date.now(),
      };
      setAccounts(await addAccount(account, link.secret));
      setPassword("");
      go({ kind: "choose", session, account, secret: link.secret, fresh: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos comprobar el código.");
    } finally {
      setBusy(false);
    }
  }

  async function chooseMethod(stage: Extract<Stage, { kind: "choose" }>, method: UnlockMethod) {
    if (method === "pin") return go({ kind: "pin", session: stage.session, account: stage.account, secret: stage.secret, first: "" });
    setBusy(true);
    setError("");
    try {
      if (method === "biometric") {
        const ok = await confirmBiometric(`Confirma tu ${bio.label} para usarla en SOMA`);
        if (ok !== "ok") {
          setError(ok === "unavailable" ? `Tu celular no tiene ${bio.label} configurada.` : "");
          return;
        }
      }
      await api("auth/device-link/unlock", stage.session, { linkId: stage.account.linkId, secret: stage.secret, method });
      setAccounts(await setMethod(stage.account.linkId, method));
      await signIn(stage.session);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu elección.");
    } finally {
      setBusy(false);
    }
  }

  async function savePin(stage: Extract<Stage, { kind: "pin" }>, pin: string) {
    if (!stage.first) {
      const problem = pinProblem(pin);
      if (problem) {
        setError(problem);
        return;
      }
      setError("");
      setStage({ ...stage, first: pin });
      return;
    }
    if (pin !== stage.first) {
      setError("Los dos PIN no coinciden. Créalo otra vez.");
      setStage({ ...stage, first: "" });
      return;
    }
    setBusy(true);
    try {
      await api("auth/device-link/unlock", stage.session, { linkId: stage.account.linkId, secret: stage.secret, method: "pin", pin });
      await rememberPin(stage.account.linkId, pin);
      setAccounts(await setMethod(stage.account.linkId, "pin"));
      await signIn(stage.session);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu PIN.");
      setStage({ ...stage, first: "" });
    } finally {
      setBusy(false);
    }
  }

  // --- Entrar con una cuenta vinculada ---

  async function enter(stage: Extract<Stage, { kind: "unlock" }>, session: Session) {
    if (!stage.change) return signIn(session);
    const secret = await readSecret(stage.account.linkId);
    if (!secret) return lost(stage.account);
    go({ kind: "choose", session, account: stage.account, secret, fresh: false });
  }

  async function unlockWithDevice(stage: Extract<Stage, { kind: "unlock" }>, pin?: string) {
    setBusy(true);
    setError("");
    try {
      const secret = await readSecret(stage.account.linkId);
      if (!secret) return await lost(stage.account);
      const session = await api<Session>("auth/device-login", null, { linkId: stage.account.linkId, secret, ...(pin ? { pin } : {}) });
      if (pin) await rememberPin(stage.account.linkId, pin);
      await enter(stage, session);
    } catch (e) {
      if (isConnectionError(e) && !stage.change) return await enterOffline(stage, pin);
      if (e instanceof ApiError && e.code === "LINK_REVOKED") return await lost(stage.account, e.message);
      if (e instanceof ApiError && e.code === "UNLOCK_NOT_SET") {
        setAccounts(await setMethod(stage.account.linkId, "password"));
        setStage({ ...stage, account: { ...stage.account, method: "password" }, mode: "password" });
      }
      setError(e instanceof Error ? e.message : "No pudimos entrar.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Sin internet (docs/app-sin-internet.md): un socio entra con su huella (ya confirmada) o con su
   * PIN (comparado con la copia guardada) y ve lo último guardado. La contraseña necesita conexión.
   */
  async function enterOffline(stage: Extract<Stage, { kind: "unlock" }>, pin?: string) {
    const account = stage.account;
    if (account.role !== "user") {
      setError("No hay conexión. La gestión necesita internet.");
      return;
    }
    if (pin) {
      const check = await checkOfflinePin(account.linkId, pin);
      if (check === "wrong") {
        setError("PIN incorrecto.");
        return;
      }
      if (check === "unknown") {
        setError("No hay conexión. Entra una vez con internet para poder usar tu PIN sin conexión.");
        return;
      }
    }
    signInOffline(
      {
        token: "",
        role: "user",
        sessionId: `offline:${account.linkId}`,
        expiresAt: Date.now() + 12 * 3600_000,
        user: { id: account.subject, name: account.name, firstName: account.firstName },
      },
      { linkId: account.linkId, pin },
    );
  }

  async function biometricEnter(stage: Extract<Stage, { kind: "unlock" }>) {
    const ok = await confirmBiometric(`Entra a SOMA como ${greetingName(stage.account)}`);
    if (ok === "ok") return unlockWithDevice(stage);
    if (ok === "unavailable") {
      setNotice(`Tu celular ya no tiene ${bio.label} configurada. Entra con tu contraseña.`);
      setStage({ ...stage, mode: "password" });
    }
  }

  async function passwordEnter(stage: Extract<Stage, { kind: "unlock" }>) {
    setBusy(true);
    setError("");
    try {
      const session = await api<Session>("auth/login", null, { identifier: stage.account.identifier, password });
      setPassword("");
      await enter(stage, session);
    } catch (e) {
      if (e instanceof ApiError && e.code === "ACTIVATION_REQUIRED") {
        setIdentifier(stage.account.identifier);
        go({ kind: "activation", cedula: stage.account.identifier, current: password });
        return;
      }
      if (isConnectionError(e) && stage.account.role === "user") {
        setError("No hay conexión. Sin internet se entra con tu huella o tu PIN: elígelos en «Más opciones» cuando vuelvas a tener conexión.");
        return;
      }
      setError(e instanceof Error ? e.message : "No pudimos entrar.");
    } finally {
      setBusy(false);
    }
  }

  function moreOptions(stage: Extract<Stage, { kind: "unlock" }>) {
    setDialog({
      icon: "person-circle-outline",
      title: stage.account.name,
      message: methodLabel(stage.account.method, bio.label),
      actions: [
        {
          label: "Cambiar forma de entrar",
          icon: "swap-horizontal",
          onPress: () => {
            setStage({ ...stage, change: true });
            setNotice("Entra una vez y luego eliges cómo entrar la próxima vez.");
          },
        },
        { label: "Desvincular de este celular", tone: "danger", icon: "unlink-outline", onPress: () => void confirmUnlink(stage) },
        { label: "Cancelar", tone: "cancel" },
      ],
    });
  }

  async function confirmUnlink(stage: Extract<Stage, { kind: "unlock" }>) {
    // Lo anotado sin internet que aún no se envió se borra con la cuenta: se avisa antes.
    const waiting = (await loadQueue(stage.account.subject).catch(() => [])).length;
    const extra = waiting
      ? ` Ojo: ${waiting === 1 ? "hay 1 movimiento anotado sin internet que aún no se envió y se perderá" : `hay ${waiting} movimientos anotados sin internet que aún no se enviaron y se perderán`}. Entra con internet primero para que se envíen.`
      : "";
    // La hoja anterior se está cerrando: la siguiente se abre en el próximo cuadro.
    setTimeout(
      () =>
        setDialog({
          icon: "unlink-outline",
          tone: "danger",
          title: "¿Desvincular esta cuenta?",
          message: `Para volver a usarla en este celular tendrás que vincularla otra vez con un código por WhatsApp.${extra}`,
          actions: [
            {
              label: "Sí, desvincular",
              tone: "danger",
              onPress: async () => {
                const secret = await readSecret(stage.account.linkId);
                if (secret) await api("auth/device-link/revoke", null, { linkId: stage.account.linkId, secret }).catch(() => undefined);
                await lost(stage.account, "Desvinculamos la cuenta de este celular.");
              },
            },
            { label: "No, volver", tone: "cancel" },
          ],
        }),
      250,
    );
  }

  // La huella se pide sola al llegar a la cuenta (como en la app de un banco).
  const autoPrompted = useRef<string>("");
  useEffect(() => {
    if (stage.kind !== "unlock" || stage.mode !== "biometric" || !bio.available) return;
    const key = `${stage.account.linkId}:${stage.change}`;
    if (autoPrompted.current === key) return;
    autoPrompted.current = key;
    void biometricEnter(stage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, bio.available]);

  const footer = (
    <Pressable accessibilityRole="button" onPress={onCheckUpdates} style={footerStyle.footer}>
      <Text style={footerStyle.footerText}>Versión {version} · Buscar actualizaciones</Text>
    </Pressable>
  );

  return (
    <>
      {screen()}
      <SomaDialog spec={dialog} onClose={() => setDialog(null)} />
    </>
  );

  function screen() {
    switch (stage.kind) {
      case "recover":
        return (
          <RecoverPassword
            initialCedula={stage.cedula}
            onBack={() => go(stage.back)}
            onDone={(cedula) => {
              const back = stage.back;
              setPassword("");
              setError("");
              clearMessage();
              if (back.kind === "credentials") setIdentifier(cedula);
              setStage(back.kind === "unlock" ? { ...back, mode: "password" } : back);
              setNotice(back.kind === "unlock" ? "Listo: tu contraseña cambió. Ya puedes entrar con la nueva." : "Listo: tu contraseña cambió. Escríbela para vincular la cuenta.");
            }}
          />
        );

      case "loading":
        return <View style={[k.fill, { backgroundColor: brand.forest }]} />;

      case "welcome":
        return (
          <AccessShell footer={footer} onBack={accounts.length ? () => home(accounts) : undefined}>
            <Text style={k.title} accessibilityRole="header">Vincula tu cuenta</Text>
            <Text style={k.muted}>Hazlo una sola vez en este celular. Después entras con tu huella o con un PIN.</Text>
            <Notice text={notice || endMessage} />
            <View style={w.steps}>
              <Step n={1} icon="person-outline" title="Tu cédula y tu contraseña" text="Las mismas con las que entras a SOMA." />
              <Step n={2} icon="logo-whatsapp" title="Un código por WhatsApp" text="Llega al número registrado en tu cuenta." />
              <Step n={3} icon={bio.icon} title={`Tu ${bio.available ? bio.label : "huella"} o un PIN`} text="Para entrar rápido la próxima vez. Es opcional." last />
            </View>
            <PrimaryButton label="Vincular cuenta" onPress={() => go({ kind: "credentials" })} />
          </AccessShell>
        );

      case "credentials":
        return (
          <Credentials
            identifier={identifier}
            onIdentifier={setIdentifier}
            password={password}
            onPassword={setPassword}
            busy={busy}
            error={error}
            notice={notice}
            footer={footer}
            onBack={() => (accounts.length ? home(accounts) : go({ kind: "welcome" }))}
            onSubmit={() => void requestCode(identifier, password)}
            onForgot={() => go({ kind: "recover", cedula: identifier, back: { kind: "credentials" } })}
          />
        );

      case "activation":
        return (
          <CreatePasswordScreen
            cedula={stage.cedula}
            busy={busy}
            error={error}
            onSubmit={(next) => void createPassword(stage.cedula, stage.current, next)}
            submitLabel="Guardar y seguir"
            cancelLabel="Volver"
            onCancel={() => (accounts.length ? home(accounts) : go({ kind: "credentials" }))}
          />
        );

      case "code":
        return (
          <CodeStep
            key={stage.challengeId}
            stage={stage}
            busy={busy}
            error={error}
            notice={notice}
            onVerify={(code) => void verify(stage.challengeId, code)}
            onResend={() => void requestCode(identifier, password)}
            onBack={() => go({ kind: "credentials" })}
          />
        );

      case "choose":
        return (
          <AccessShell
            icon="shield-checkmark"
            title={stage.fresh ? "¡Cuenta vinculada!" : "¿Cómo quieres entrar?"}
            subtitle={stage.fresh ? `Hola, ${greetingName(stage.account)}. ¿Cómo quieres entrar la próxima vez?` : "Elige cómo entrar la próxima vez en este celular."}
          >
            <ErrorText text={error} />
            {bio.available ? (
              <OptionRow
                icon={bio.icon}
                title={`Con tu ${bio.label}`}
                text={`Lo más rápido. Tu ${bio.label} no sale del celular.`}
                badge={stage.account.method === "biometric" ? "La que usas ahora" : undefined}
                onPress={() => void chooseMethod(stage, "biometric")}
              />
            ) : null}
            <OptionRow
              icon="keypad"
              title="Con un PIN de 6 números"
              text={bio.available ? `Para cuando no puedas usar tu ${bio.label}.` : "Solo tú lo sabes. No es tu contraseña."}
              badge={stage.account.method === "pin" ? "La que usas ahora" : undefined}
              onPress={() => void chooseMethod(stage, "pin")}
            />
            <LinkButton
              label={stage.account.method === "password" || stage.fresh ? "Ahora no, entraré con mi contraseña" : "Entrar solo con mi contraseña"}
              tone="muted"
              onPress={() => void chooseMethod(stage, "password")}
            />
          </AccessShell>
        );

      case "pin":
        return (
          <AccessShell
            icon="keypad"
            title={stage.first ? "Repite tu PIN" : "Crea tu PIN"}
            subtitle={stage.first ? "Escríbelo otra vez para confirmarlo." : "6 números que solo tú sepas. No uses tu fecha de nacimiento."}
            onBack={() => go({ kind: "choose", session: stage.session, account: stage.account, secret: stage.secret, fresh: true })}
          >
            <ErrorText text={error} />
            <PinEntry key={stage.first ? "confirm" : "create"} busy={busy} error={!!error} onComplete={(pin) => void savePin(stage, pin)} />
          </AccessShell>
        );

      case "accounts":
        return (
          <AccessShell footer={footer}>
            <Text style={k.title} accessibilityRole="header">Hola de nuevo</Text>
            <Text style={k.muted}>¿Con qué cuenta entras?</Text>
            <Notice text={notice || endMessage} />
            {accounts.map((account) => (
              <OptionRow
                key={account.linkId}
                avatar={initials(account.name)}
                title={account.name}
                text={methodLabel(account.method, bio.label)}
                onPress={() => go({ kind: "unlock", account, mode: account.method, change: false })}
              />
            ))}
            <LinkButton label="Vincular otra cuenta" icon="add-circle-outline" onPress={() => { setIdentifier(""); setPassword(""); go({ kind: "credentials" }); }} />
          </AccessShell>
        );

      case "unlock": {
        const { account, mode } = stage;
        const many = accounts.length > 1;
        return (
          <AccessShell
            avatar={initials(account.name)}
            title={`Hola, ${greetingName(account)}`}
            subtitle={account.name}
            onBack={many ? () => go({ kind: "accounts" }) : undefined}
            backLabel="Cuentas"
            footer={footer}
          >
            <Notice text={notice || endMessage} />
            {mode === "biometric" && bio.available ? (
              <View style={w.center}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Entrar con tu ${bio.label}`}
                  disabled={busy}
                  onPress={() => void biometricEnter(stage)}
                  style={({ pressed }) => [w.bio, pressed && { backgroundColor: brand.goldWash }]}
                >
                  <Ionicons name={bio.icon} size={54} color={brand.forest} />
                </Pressable>
                <Text style={w.bioText}>{busy ? "Entrando…" : `Toca para entrar con tu ${bio.label}`}</Text>
                <ErrorText text={error} />
              </View>
            ) : mode === "pin" ? (
              <>
                <Text style={[k.muted, { textAlign: "center" }]}>Escribe tu PIN</Text>
                <ErrorText text={error} />
                <PinEntry
                  busy={busy}
                  error={!!error}
                  onComplete={(pin) => void unlockWithDevice(stage, pin)}
                  extraKey={account.method === "biometric" && bio.available ? { icon: bio.icon, label: `Usar mi ${bio.label}`, onPress: () => setStage({ ...stage, mode: "biometric" }) } : undefined}
                />
              </>
            ) : (
              <>
                <Text style={w.label}>Contraseña</Text>
                <PasswordInput value={password} onChange={setPassword} onSubmit={() => password && void passwordEnter(stage)} />
                <ErrorText text={error} />
                <PrimaryButton label="Entrar" busy={busy} disabled={!password} onPress={() => void passwordEnter(stage)} />
                <LinkButton label="¿Olvidaste tu contraseña?" icon="key-outline" onPress={() => go({ kind: "recover", cedula: account.identifier, back: { ...stage, mode: "password" } })} />
              </>
            )}
            <View style={w.links}>
              {mode !== "password" ? (
                <LinkButton label="Usar mi contraseña" icon="lock-closed-outline" onPress={() => { setError(""); setStage({ ...stage, mode: "password" }); }} />
              ) : account.method !== "password" ? (
                <LinkButton
                  label={account.method === "pin" ? "Usar mi PIN" : `Usar mi ${bio.label}`}
                  icon={account.method === "pin" ? "keypad-outline" : bio.icon}
                  onPress={() => { setError(""); setStage({ ...stage, mode: account.method }); }}
                />
              ) : null}
              {!many ? <LinkButton label="Vincular otra cuenta" icon="add-circle-outline" onPress={() => { setIdentifier(""); setPassword(""); go({ kind: "credentials" }); }} /> : null}
              <LinkButton label="Más opciones" icon="ellipsis-horizontal" tone="muted" onPress={() => moreOptions(stage)} />
            </View>
          </AccessShell>
        );
      }
    }
  }
}

function Step({ n, icon, title, text, last }: { n: number; icon: React.ComponentProps<typeof Ionicons>["name"]; title: string; text: string; last?: boolean }) {
  return (
    <View style={w.step}>
      <View style={w.stepRail}>
        <View style={w.stepIcon}><Ionicons name={icon} size={22} color={brand.forest} /></View>
        {!last ? <View style={w.stepLine} /> : null}
      </View>
      <View style={[k.fill, { paddingBottom: last ? 0 : 14 }]}>
        <Text style={w.stepN}>Paso {n}</Text>
        <Text style={k.optionTitle}>{title}</Text>
        <Text style={k.optionText}>{text}</Text>
      </View>
    </View>
  );
}

function PasswordInput({ value, onChange, onSubmit }: { value: string; onChange: (v: string) => void; onSubmit: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <View style={w.passwordRow}>
      <TextInput
        {...NO_AUTOFILL}
        accessibilityLabel="Contraseña"
        value={value}
        onChangeText={onChange}
        secureTextEntry={!show}
        autoCapitalize="none"
        style={[w.input, k.fill, { borderWidth: 0 }]}
        placeholder="Tu contraseña"
        placeholderTextColor="#8A968E"
        onSubmitEditing={onSubmit}
      />
      <Pressable accessibilityRole="button" accessibilityLabel={show ? "Ocultar contraseña" : "Mostrar contraseña"} onPress={() => setShow(!show)} style={w.eye}>
        <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={22} color={brand.muted} />
      </Pressable>
    </View>
  );
}

function Credentials(props: {
  identifier: string;
  onIdentifier: (v: string) => void;
  password: string;
  onPassword: (v: string) => void;
  busy: boolean;
  error: string;
  notice: string;
  footer: React.ReactNode;
  onBack: () => void;
  onSubmit: () => void;
  onForgot: () => void;
}) {
  const ready = !props.busy && !!props.identifier.trim() && !!props.password;
  return (
    <AccessShell icon="person-circle-outline" title="Vincular cuenta" subtitle="Paso 1 de 2 · Tus datos de SOMA" onBack={props.onBack} footer={props.footer}>
      <Notice text={props.notice} />
      <Text style={w.label}>Cédula</Text>
      <TextInput
        {...NO_AUTOFILL}
        accessibilityLabel="Cédula o usuario"
        value={props.identifier}
        onChangeText={props.onIdentifier}
        autoCapitalize="none"
        autoCorrect={false}
        style={w.input}
        placeholder="Tu número de cédula"
        placeholderTextColor="#8A968E"
      />
      <Text style={w.label}>Contraseña</Text>
      <PasswordInput value={props.password} onChange={props.onPassword} onSubmit={() => ready && props.onSubmit()} />
      <ErrorText text={props.error} />
      <PrimaryButton label="Enviarme el código" busy={props.busy} disabled={!ready} onPress={props.onSubmit} icon="logo-whatsapp" />
      <View style={{ gap: 8, paddingTop: 6 }}>
        <Text style={w.hint}>
          ¿Primera vez en SOMA? Usa tu <Text style={{ color: brand.forest, fontWeight: "800" }}>cédula</Text> como usuario y como contraseña.
        </Text>
        <LinkButton label="¿Olvidaste tu contraseña?" icon="key-outline" onPress={props.onForgot} />
      </View>
    </AccessShell>
  );
}

function CodeStep({ stage, busy, error, notice, onVerify, onResend, onBack }: {
  stage: Extract<Stage, { kind: "code" }>;
  busy: boolean;
  error: string;
  notice: string;
  onVerify: (code: string) => void;
  onResend: () => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<TextInput>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // Un error (código incorrecto) vacía las casillas. Un código nuevo monta otra pantalla (key).
  const [seenError, setSeenError] = useState(error);
  if (error !== seenError) {
    setSeenError(error);
    if (error) setCode("");
  }
  const wait = (stage.resendAt - now) / 1000;
  const change = (value: string) => {
    const digits = onlyDigits(value);
    setCode(digits);
    if (digits.length === 6 && !busy) onVerify(digits);
  };
  return (
    <AccessShell
      icon="logo-whatsapp"
      title="Revisa tu WhatsApp"
      subtitle={`Paso 2 de 2 · Te enviamos un código de 6 números al WhatsApp terminado en ${stage.phoneHint}.`}
      onBack={onBack}
    >
      <Notice text={notice} />
      <Pressable accessibilityRole="none" onPress={() => input.current?.focus()} style={w.boxes}>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[w.box, i === code.length && w.boxActive, !!error && w.boxError]}>
            <Text style={w.boxText}>{code[i] || ""}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput
        ref={input}
        accessibilityLabel="Código de 6 números"
        value={code}
        onChangeText={change}
        keyboardType="number-pad"
        {...NO_AUTOFILL}
        maxLength={6}
        autoFocus
        style={w.hidden}
        caretHidden
      />
      <ErrorText text={error} />
      <PrimaryButton label="Vincular" busy={busy} disabled={code.length !== 6} onPress={() => onVerify(code)} icon="checkmark" />
      <Text style={w.hint}>El código vence en 10 minutos. Nadie de SOMA te lo pedirá.</Text>
      {wait > 0 ? (
        <Text style={[w.hint, { fontWeight: "700" }]}>¿No te llegó? Podrás pedir otro en {countdown(wait)}</Text>
      ) : (
        <LinkButton label="Enviarme otro código" icon="refresh" onPress={onResend} />
      )}
    </AccessShell>
  );
}

function PinEntry({ busy, error, onComplete, extraKey }: {
  busy: boolean;
  error: boolean;
  onComplete: (pin: string) => void;
  extraKey?: React.ComponentProps<typeof PinPad>["extraKey"];
}) {
  const [value, setValue] = useState("");
  // Tras un error (PIN incorrecto, no coinciden) las casillas vuelven a vaciarse.
  const [seenError, setSeenError] = useState(error);
  if (error !== seenError) {
    setSeenError(error);
    if (error) setValue("");
  }
  return <PinPad value={value} onChange={setValue} onComplete={(pin) => { onComplete(pin); setTimeout(() => setValue(""), 250); }} busy={busy} error={error && !value} extraKey={extraKey} />;
}

const w = StyleSheet.create({
  steps: { marginTop: 8, marginBottom: 4 },
  step: { flexDirection: "row", gap: 14 },
  stepRail: { alignItems: "center" },
  stepIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: brand.goldWash, alignItems: "center", justifyContent: "center" },
  stepLine: { width: 2, flex: 1, backgroundColor: brand.goldSoft, marginVertical: 4, borderRadius: 1 },
  stepN: { color: brand.gold, fontSize: 12, fontWeight: "800", letterSpacing: 1, textTransform: "uppercase" },
  label: { color: brand.ink, fontSize: 14, fontWeight: "700", marginTop: 4 },
  input: {
    borderWidth: 1, borderColor: brand.line, borderRadius: 16, backgroundColor: brand.paper,
    minHeight: 52, paddingHorizontal: 14, fontSize: 16, color: brand.ink,
  },
  passwordRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: brand.line, borderRadius: 16, backgroundColor: brand.paper },
  eye: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  hint: { color: brand.muted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  boxes: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 4 },
  box: {
    flex: 1, maxWidth: 52, aspectRatio: 0.82, borderRadius: 14, borderWidth: 1.5, borderColor: brand.line,
    backgroundColor: brand.paper, alignItems: "center", justifyContent: "center",
  },
  boxActive: { borderColor: brand.forest, backgroundColor: "#fff" },
  boxError: { borderColor: "#B4321F" },
  boxText: { fontFamily: display, fontSize: 26, color: brand.ink },
  hidden: { position: "absolute", opacity: 0, height: 1, width: 1 },
  center: { alignItems: "center", gap: 12, paddingVertical: 8 },
  bio: {
    width: 116, height: 116, borderRadius: 58, alignItems: "center", justifyContent: "center",
    backgroundColor: brand.paper, borderWidth: 2, borderColor: brand.gold,
  },
  bioText: { color: brand.ink, fontSize: 16, fontWeight: "700", textAlign: "center" },
  links: { alignItems: "center", paddingTop: 6 },
});
