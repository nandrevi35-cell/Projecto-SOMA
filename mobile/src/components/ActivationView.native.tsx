import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import WebView from "react-native-webview";
import Ionicons from "@expo/vector-icons/Ionicons";
import { apiOrigin } from "../api";
import { activationReturn, activationUrl, appUserAgent } from "../webPanel";
import { useUpdates } from "./UpdateProvider";

// Next navigates with pushState: report every URL change so /login is never missed.
const urlScript = `(function(){
  if (window.__somaUrl) return true; window.__somaUrl = true;
  function notify(){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'soma.url',url:location.href})); }
  ['pushState','replaceState'].forEach(function(m){var o=history[m];history[m]=function(){var r=o.apply(this,arguments);notify();return r;};});
  window.addEventListener('popstate',notify);
})();true;`;

export type ActivationViewProps = {
  cedula: string;
  onDone: (cedula: string) => void;
  onClose: () => void;
};

// /activar de la web, sin sesión: código por WhatsApp y contraseña nueva. Al terminar la
// web va a /login y la app vuelve a su propio ingreso.
export default function ActivationView({ cedula, onDone, onClose }: ActivationViewProps) {
  const { version } = useUpdates();
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const finished = useRef(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack.current) web.current?.goBack();
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  const finish = (url: string) => {
    const back = activationReturn(url, apiOrigin);
    if (!back || finished.current) return false;
    finished.current = true;
    if (back.completed) onDone(back.cedula);
    else onClose();
    return true;
  };
  return (
    <View style={s.fill}>
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Volver al ingreso" onPress={onClose} style={s.back}>
          <Ionicons name="arrow-back" size={24} color="#F6F5F0" />
        </Pressable>
        <Text style={s.headerTitle}>Activar o recuperar tu cuenta</Text>
      </View>
      <WebView
        key={retry}
        ref={web}
        source={{ uri: activationUrl(apiOrigin, cedula) }}
        style={s.fill}
        originWhitelist={[apiOrigin]}
        incognito
        thirdPartyCookiesEnabled={false}
        mixedContentMode="never"
        allowFileAccess={false}
        javaScriptCanOpenWindowsAutomatically={false}
        applicationNameForUserAgent={appUserAgent(version)}
        startInLoadingState
        renderLoading={() => (
          <View style={s.loading}>
            <ActivityIndicator color="#1E4D2B" />
          </View>
        )}
        injectedJavaScript={urlScript}
        onMessage={(event) => {
          try {
            const message = JSON.parse(event.nativeEvent.data);
            if (message.type === "soma.url" && typeof message.url === "string") finish(message.url);
          } catch {
            /* Only recognized messages. */
          }
        }}
        onNavigationStateChange={(state) => {
          canGoBack.current = state.canGoBack;
          finish(state.url);
        }}
        onShouldStartLoadWithRequest={(request) => {
          if (finish(request.url)) return false;
          try {
            const url = new URL(request.url);
            if (url.origin === new URL(apiOrigin).origin) return true;
            if (["https:", "whatsapp:"].includes(url.protocol))
              void Linking.openURL(url.toString()).catch(() => undefined);
          } catch {
            /* Unknown scheme. */
          }
          return false;
        }}
        onError={() => setFailed(true)}
        onLoadStart={() => setFailed(false)}
      />
      {failed && (
        <View style={s.failure}>
          <Text style={s.title}>No se pudo abrir la página</Text>
          <Text style={s.muted}>Revisa tu conexión e inténtalo de nuevo.</Text>
          <Pressable accessibilityRole="button" onPress={() => setRetry((v) => v + 1)} style={s.button}>
            <Text style={s.white}>Reintentar</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#fff" },
  header: {
    backgroundColor: "#1E4D2B",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    minHeight: 56,
  },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#F6F5F0", fontSize: 17, fontWeight: "800", flex: 1 },
  loading: { position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  failure: { position: "absolute", inset: 0, top: 56, backgroundColor: "#F6F5F0", justifyContent: "center", alignItems: "center", padding: 24, gap: 18 },
  title: { color: "#13251A", fontSize: 20, fontWeight: "800" },
  muted: { color: "#4B5A50", fontSize: 14, textAlign: "center" },
  button: { backgroundColor: "#1E4D2B", borderRadius: 16, paddingHorizontal: 22, paddingVertical: 14, minHeight: 48 },
  white: { color: "#F6F5F0", fontWeight: "800" },
});
