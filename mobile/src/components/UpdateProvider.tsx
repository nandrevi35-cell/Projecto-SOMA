import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Ionicons } from "@expo/vector-icons";
import { downloadUpdate, cancelDownload, canInstall, allowInstall, installUpdate } from "../updateDownload";
import config from "../../app.json";
import { apiOrigin } from "../api";
import { CHECK_INTERVAL, DEFER_INTERVAL, type Deferral, type Release, downloadUrl, fetchRelease, isPlayBuild, playStoreUrls, shouldRecommend, updateFailureMessage } from "../updates";
import Tap from "./Tap";

const version = Application.nativeApplicationVersion || config.expo.version;
const installed = Platform.OS === "web" ? config.expo.android.versionCode : Number(Application.nativeBuildVersion);
const supported = Platform.OS === "web" || (Platform.OS === "android" && Application.applicationId === config.expo.android.package);
// Instalada desde Google Play (docs/google-play.md): Play la actualiza sola; aquí solo se abre su ficha.
const fromPlay = isPlayBuild(Constants.expoConfig?.extra);
const key = "soma.update.deferral";
const Context = createContext({ check: () => {}, version });
export const useUpdates = () => useContext(Context);

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<"checking" | "available" | "current" | "error" | null>(null);
  const [release, setRelease] = useState<Release | null>(null);
  const [opening, setOpening] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [permission, setPermission] = useState(false);
  const cancelled = useRef(false);
  const operation = useRef(false);
  const [error, setError] = useState("");
  const lastCheck = useRef(0);
  const running = useRef(false);
  const mounted = useRef(false);
  const deferral = useRef<Deferral | null>(null);
  const check = useCallback(async (manual = false) => {
    if (operation.current || running.current || (!manual && Date.now() - lastCheck.current < CHECK_INTERVAL)) return;
    if (fromPlay) {
      if (!manual) return;
      const { app, web } = playStoreUrls(config.expo.android.package);
      try { await Linking.openURL(app); } catch {
        try { await Linking.openURL(web); } catch { setError("No pudimos abrir Google Play. Búscala allí como «SOMA»."); setDialog("error"); }
      }
      return;
    }
    if (!supported) {
      if (manual) { setError("Instala la APK de SOMA para buscar actualizaciones."); setDialog("error"); }
      return;
    }
    running.current = true;
    lastCheck.current = Date.now();
    if (manual) { setError(""); setDialog("checking"); }
    try {
      const next = await fetchRelease(apiOrigin);
      if (!mounted.current) return;
      setRelease(next);
      setReady(false); setPermission(false); setProgress(0);
      if (shouldRecommend(next, installed, manual ? null : deferral.current, Date.now())) {
        setError(""); setDialog("available");
      } else if (manual) setDialog("current");
    } catch {
      if (manual && mounted.current) { setError("No pudimos buscar actualizaciones. Revisa tu conexión e inténtalo de nuevo."); setDialog("error"); }
    } finally { running.current = false; }
  }, []);
  useEffect(() => {
    mounted.current = true;
    async function start() {
      try {
        const raw = Platform.OS === "web" ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
        if (raw) {
          const saved = JSON.parse(raw) as Deferral;
          if (Number.isSafeInteger(saved.versionCode) && Number.isFinite(saved.until)) deferral.current = saved;
        }
      } catch { /* A missing preference must not prevent checking. */ }
      if (mounted.current) void check();
    }
    void start();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void check();
    });
    return () => { mounted.current = false; subscription.remove(); };
  }, [check]);
  async function close() {
    if (operation.current) { cancelled.current = true; setCancelling(true); cancelDownload(); return; }
    if (dialog === "available" && release) {
      deferral.current = { versionCode: release.versionCode, until: Date.now() + DEFER_INTERVAL };
      try {
        const raw = JSON.stringify(deferral.current);
        if (Platform.OS === "web") localStorage.setItem(key, raw);
        else await SecureStore.setItemAsync(key, raw);
      } catch { /* Keep the in-memory deferral when storage is unavailable. */ }
    }
    setDialog(null);
  }
  async function update() {
    if (!release || operation.current) return;
    operation.current = true; cancelled.current = false;
    setOpening(true); setCancelling(false); setError("");
    try {
      if (Platform.OS === "web") {
        await Linking.openURL(downloadUrl(release));
        return;
      }
      if (!ready) {
        setProgress(0);
        await downloadUpdate(release, value => { if (mounted.current) setProgress(value); });
        if (cancelled.current) return;
        setReady(true);
      }
      if (!await canInstall()) {
        setPermission(true);
        await allowInstall();
      } else {
        setPermission(false);
        await installUpdate(release);
      }
    } catch (e) {
      if (!cancelled.current && mounted.current) setError(updateFailureMessage(e));
    } finally {
      operation.current = false;
      if (mounted.current) {
        setOpening(false); setCancelling(false);
        if (cancelled.current) { setReady(false); setProgress(0); setDialog(null); }
      }
    }
  }
  return <Context.Provider value={{ check: () => void check(true), version }}>
    {children}
    <Modal visible={dialog !== null} transparent animationType="fade" onRequestClose={() => void close()}>
      <View style={s.backdrop}><View style={s.card}>
        <View style={s.hero}>
          <Ionicons name="cloud-download-outline" size={32} color="white" />
          <Text style={s.eyebrow}>SOMA · ACTUALIZACIONES</Text>
          <Text style={s.title}>{dialog === "available" ? "Una nueva versión para ti" : dialog === "current" ? "Tu aplicación está al día" : dialog === "checking" ? "Buscando actualizaciones" : "No pudimos comprobar la versión"}</Text>
          <Text style={s.subtitle}>Versión instalada {version}</Text>
        </View>
        <ScrollView contentContainerStyle={s.body}>
          {dialog === "checking" && <ActivityIndicator color="#008663" />}
          {dialog === "available" && release && <>
            <Text style={s.version}>SOMA {release.version}</Text>
            <Text style={s.muted}>{(release.size / 1024 / 1024).toFixed(1)} MB</Text>
            {release.releaseNotes?.map(note => <View style={s.note} key={note}><Ionicons name="checkmark-circle" size={19} color="#008663" /><Text style={s.noteText}>{note}</Text></View>)}
            {opening && !ready && <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }} style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` }]} /></View>}
            {opening && !ready && <Text style={s.version}>Descargando · {progress}%</Text>}
            {ready && <Text style={s.noteText}>{permission ? "Permite instalar actualizaciones desde SOMA y vuelve para continuar." : "Actualización descargada y verificada."}</Text>}
          </>}
          {dialog === "current" && <Text style={s.noteText}>Tienes la última versión disponible.</Text>}
          {!!error && <Text style={s.error}>{error}</Text>}
        </ScrollView>
        <View style={s.actions}>
          {dialog === "available" && <Tap accessibilityRole="button" style={s.primary} disabled={opening} onPress={() => void update()}><Text style={s.primaryText}>{opening ? (cancelling ? "Cancelando…" : ready ? "Abriendo instalador…" : "Descargando…") : ready ? "Instalar actualización" : "Descargar actualización"}</Text></Tap>}
          {dialog === "error" && <Tap accessibilityRole="button" style={s.primary} onPress={() => void check(true)}><Text style={s.primaryText}>Reintentar</Text></Tap>}
          <Tap accessibilityRole="button" style={s.secondary} onPress={() => void close()}><Text style={s.secondaryText}>{opening ? "Cancelar descarga" : dialog === "available" ? "Más tarde" : "Cerrar"}</Text></Tap>
        </View>
      </View></View>
    </Modal>
  </Context.Provider>;
}
const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "#10291f99", justifyContent: "center", alignItems: "center", padding: 22 },
  card: { width: "100%", maxWidth: 440, maxHeight: "90%", backgroundColor: "white", borderRadius: 28, overflow: "hidden" },
  hero: { backgroundColor: "#008663", padding: 28, gap: 10 },
  eyebrow: { color: "#bdf4dd", fontSize: 11, fontWeight: "800", letterSpacing: 2 },
  title: { color: "white", fontSize: 25, fontWeight: "800" },
  subtitle: { color: "#d0f5e7", fontSize: 13 },
  body: { padding: 26, gap: 14 }, version: { color: "#182335", fontSize: 21, fontWeight: "800" },
  muted: { color: "#61748b", fontSize: 13 }, note: { flexDirection: "row", gap: 10 },
  noteText: { color: "#33465b", fontSize: 15, lineHeight: 22, flexShrink: 1 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: "#e3f4ed", overflow: "hidden" },
  progressFill: { height: 8, backgroundColor: "#008663" },
  error: { color: "#af233b", lineHeight: 21 },
  actions: { padding: 24, paddingTop: 0, gap: 10 },
  primary: { backgroundColor: "#008663", borderRadius: 14, padding: 16, alignItems: "center" },
  primaryText: { color: "white", fontWeight: "800" },
  secondary: { padding: 14, alignItems: "center" }, secondaryText: { color: "#52657d", fontWeight: "700" },
});
