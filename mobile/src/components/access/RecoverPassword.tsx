import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { api } from "../../api";
import { brand, display } from "../../brand";
import { countdown, onlyDigits } from "../../access/model";
import { passwordChecks, passwordReady } from "../../passwordRules";
import { AccessShell, ErrorText, k, LinkButton, Notice, PrimaryButton } from "./kit";
import { NO_AUTOFILL } from "./noAutofill";

// «¿Olvidaste tu contraseña?» en la app: lo mismo que /recuperar en la web
// (docs/activacion-de-cuentas.md). La cédula pide un código de 6 números por WhatsApp
// (auth/recover-request); con el código se elige la contraseña nueva (auth/recover-verify).
// El backend pone los límites (1 por minuto, 5 al día, 5 intentos) y valida la contraseña.
// Cambiarla no desvincula el celular: la huella o el PIN siguen sirviendo.

type Sent = { phoneHint: string; resendAt: number };

export default function RecoverPassword({ initialCedula, onDone, onBack }: { initialCedula: string; onDone: (cedula: string) => void; onBack: () => void }) {
  const [cedula, setCedula] = useState(/^\d{10}$/.test(initialCedula.trim()) ? initialCedula.trim() : "");
  const [sent, setSent] = useState<Sent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function request() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ phoneHint?: string }>("auth/recover-request", null, { cedula });
      setSent({ phoneHint: result.phoneHint || "", resendAt: Date.now() + 60_000 });
      if (sent) setNotice("Te enviamos un código nuevo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos enviar el código.");
    } finally {
      setBusy(false);
    }
  }

  async function reset(code: string, password: string) {
    setBusy(true);
    setError("");
    try {
      await api("auth/recover-verify", null, { cedula, otp: code, newPassword: password });
      onDone(cedula);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos cambiar tu contraseña.");
      setBusy(false);
    }
  }

  if (!sent) {
    const ready = /^\d{10}$/.test(cedula) && !busy;
    return (
      <AccessShell icon="key-outline" title="Recupera tu contraseña" subtitle="Te enviamos un código por WhatsApp al número de tu cuenta." onBack={onBack}>
        <Text style={st.label}>Cédula</Text>
        <TextInput
          {...NO_AUTOFILL}
          accessibilityLabel="Cédula"
          value={cedula}
          onChangeText={(v) => setCedula(onlyDigits(v, 10))}
          keyboardType="number-pad"
          maxLength={10}
          style={st.input}
          placeholder="Tu número de cédula"
          placeholderTextColor="#8A968E"
          onSubmitEditing={() => ready && void request()}
        />
        <ErrorText text={error} />
        <PrimaryButton label="Enviarme el código" icon="logo-whatsapp" busy={busy} disabled={!ready} onPress={() => void request()} />
        <Text style={st.hint}>¿Nunca cambiaste tu contraseña? Entonces es tu número de cédula.</Text>
      </AccessShell>
    );
  }

  return <ResetStep key={sent.resendAt} sent={sent} cedula={cedula} busy={busy} error={error} notice={notice} onResend={() => void request()} onReset={(code, password) => void reset(code, password)} onBack={() => { setError(""); setSent(null); }} />;
}

function ResetStep({ sent, cedula, busy, error, notice, onResend, onReset, onBack }: {
  sent: Sent;
  cedula: string;
  busy: boolean;
  error: string;
  notice: string;
  onResend: () => void;
  onReset: (code: string, password: string) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const codeInput = useRef<TextInput>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const checks = passwordChecks(password, confirm, cedula);
  const ready = code.length === 6 && passwordReady(password, confirm, cedula) && !busy;
  const wait = (sent.resendAt - now) / 1000;
  return (
    <AccessShell
      icon="logo-whatsapp"
      title="Revisa tu WhatsApp"
      subtitle={`Te enviamos un código de 6 números${sent.phoneHint ? ` al WhatsApp terminado en ${sent.phoneHint}` : ""}. Vence en 15 minutos.`}
      onBack={onBack}
    >
      <Notice text={notice} />
      <Text style={st.label}>Código</Text>
      <Pressable accessibilityRole="none" onPress={() => codeInput.current?.focus()} style={st.boxes}>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[st.box, i === code.length && st.boxActive]}>
            <Text style={st.boxText}>{code[i] || ""}</Text>
          </View>
        ))}
      </Pressable>
      <TextInput
        {...NO_AUTOFILL}
        ref={codeInput}
        accessibilityLabel="Código de 6 números"
        value={code}
        onChangeText={(v) => setCode(onlyDigits(v))}
        keyboardType="number-pad"
        maxLength={6}
        autoFocus
        style={st.hidden}
        caretHidden
      />
      {(["Contraseña nueva", "Repítela"] as const).map((label, index) => (
        <View key={label} style={{ gap: 8 }}>
          <Text style={st.label}>{label}</Text>
          <View style={st.passwordRow}>
            <TextInput
              {...NO_AUTOFILL}
              accessibilityLabel={label}
              value={index === 0 ? password : confirm}
              onChangeText={index === 0 ? setPassword : setConfirm}
              secureTextEntry={!show}
              autoCapitalize="none"
              autoCorrect={false}
              style={[st.input, k.fill, { borderWidth: 0 }]}
              placeholder={index === 0 ? "Mínimo 8 caracteres" : "Escríbela otra vez"}
              placeholderTextColor="#8A968E"
              onSubmitEditing={() => index === 1 && ready && onReset(code, password)}
            />
            {index === 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={show ? "Ocultar contraseña" : "Mostrar contraseña"} onPress={() => setShow(!show)} style={st.eye}>
                <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={22} color={brand.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}
      <View style={{ gap: 6 }} accessibilityLabel="Requisitos de la contraseña">
        {checks.map((check) => (
          <View key={check.id} style={st.check}>
            <Ionicons name={check.ok ? "checkmark-circle" : "ellipse-outline"} size={18} color={check.ok ? "#2E7D4F" : "#8C978F"} />
            <Text style={[st.checkText, check.ok && { color: "#2E7D4F" }]}>{check.label}</Text>
          </View>
        ))}
      </View>
      <ErrorText text={error} />
      <PrimaryButton label="Cambiar mi contraseña" icon="checkmark" busy={busy} disabled={!ready} onPress={() => onReset(code, password)} />
      <Text style={st.hint}>Nadie de SOMA te pedirá este código.</Text>
      {wait > 0 ? (
        <Text style={[st.hint, { fontWeight: "700" }]}>¿No te llegó? Podrás pedir otro en {countdown(wait)}</Text>
      ) : (
        <LinkButton label="Enviarme otro código" icon="refresh" onPress={onResend} />
      )}
    </AccessShell>
  );
}

const st = StyleSheet.create({
  label: { color: brand.ink, fontSize: 14, fontWeight: "700", marginTop: 4 },
  input: { borderWidth: 1, borderColor: brand.line, borderRadius: 16, backgroundColor: brand.paper, minHeight: 52, paddingHorizontal: 14, fontSize: 16, color: brand.ink },
  passwordRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: brand.line, borderRadius: 16, backgroundColor: brand.paper },
  eye: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  hint: { color: brand.muted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  boxes: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  box: { flex: 1, maxWidth: 52, aspectRatio: 0.82, borderRadius: 14, borderWidth: 1.5, borderColor: brand.line, backgroundColor: brand.paper, alignItems: "center", justifyContent: "center" },
  boxActive: { borderColor: brand.forest, backgroundColor: "#fff" },
  boxText: { fontFamily: display, fontSize: 26, color: brand.ink },
  hidden: { position: "absolute", opacity: 0, height: 1, width: 1 },
  check: { flexDirection: "row", alignItems: "center", gap: 8 },
  checkText: { fontSize: 14, color: brand.muted },
});
