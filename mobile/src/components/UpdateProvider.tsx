import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Application from "expo-application";
import * as SecureStore from "expo-secure-store";
import { Ionicons } from "@expo/vector-icons";
import config from "../../app.json";
import { apiOrigin } from "../api";
import { CHECK_INTERVAL, DEFER_INTERVAL, type Deferral, type Release, downloadUrl, fetchRelease, shouldRecommend } from "../updates";

const version = Application.nativeApplicationVersion || config.expo.version;
const installed = Platform.OS === "web" ? config.expo.android.versionCode : Number(Application.nativeBuildVersion);
const supported = Platform.OS === "web" || (Platform.OS === "android" && Application.applicationId === config.expo.android.package);
const key = "soma.update.deferral";
const Context = createContext({ check: () => {}, version });
export const useUpdates = () => useContext(Context);

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<"checking" | "available" | "current" | "error" | null>(null);
  const [release, setRelease] = useState<Release | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const lastCheck = useRef(0);
  const running = useRef(false);
  const mounted = useRef(false);
  const deferral = useRef<Deferral | null>(null);
  const check = useCallback(async (manual = false) => {
    if (running.current || (!manual && Date.now() - lastCheck.current < CHECK_INTERVAL)) return;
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
    if (!release || opening) return;
    setOpening(true); setError("");
    try { await Linking.openURL(downloadUrl(release)); await close(); }
    catch { setError("No se pudo abrir la descarga. Inténtalo de nuevo."); }
    finally { setOpening(false); }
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
            <Text style={s.muted}>Descarga e instala la actualización desde SOMA.</Text>
          </>}
          {dialog === "current" && <Text style={s.noteText}>Tienes la última versión disponible.</Text>}
          {!!error && <Text style={s.error}>{error}</Text>}
        </ScrollView>
        <View style={s.actions}>
          {dialog === "available" && <Pressable accessibilityRole="button" style={s.primary} disabled={opening} onPress={() => void update()}><Text style={s.primaryText}>{opening ? "Abriendo descarga…" : "Actualizar"}</Text></Pressable>}
          {dialog === "error" && <Pressable accessibilityRole="button" style={s.primary} onPress={() => void check(true)}><Text style={s.primaryText}>Reintentar</Text></Pressable>}
          <Pressable accessibilityRole="button" style={s.secondary} onPress={() => void close()}><Text style={s.secondaryText}>{dialog === "available" ? "Más tarde" : "Cerrar"}</Text></Pressable>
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
  error: { color: "#af233b", lineHeight: 21 },
  actions: { padding: 24, paddingTop: 0, gap: 10 },
  primary: { backgroundColor: "#008663", borderRadius: 14, padding: 16, alignItems: "center" },
  primaryText: { color: "white", fontWeight: "800" },
  secondary: { padding: 14, alignItems: "center" }, secondaryText: { color: "#52657d", fontWeight: "700" },
});
