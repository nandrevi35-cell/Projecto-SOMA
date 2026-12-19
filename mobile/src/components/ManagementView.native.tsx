import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  StyleSheet,
  Text,
  View,
} from "react-native";
import WebView from "react-native-webview";
import { apiOrigin, type Session } from "../api";
import { managementSessionStatus } from "../managementSession";
import { managementLocation } from "../management";
import { appFeelScript } from "../webPanel";
import { brand } from "../brand";
import Tap from "./Tap";
export type ManagementViewProps = {
  session: Session;
  target: string;
  requestKey: string;
  onNavigate: (url: string) => void;
  onSessionEnd: () => void;
  onRootBack?: () => void;
  /** URLs that count as a known screen (default: admin panels). */
  isKnownLocation?: (url: string) => boolean;
  loadingLabel?: string;
  /** Runs before each page's content (same-origin guard inside the script). */
  beforeContentScript?: string;
  /** Appended to the WebView user agent so the web knows it runs inside the app. */
  userAgentSuffix?: string;
  /** false mientras está escondida detrás de otra pantalla: no atiende Atrás. */
  active?: boolean;
  /** Para cambiar de pantalla sin recargar la página (ver `go`). */
  panelRef?: React.MutableRefObject<ManagementHandle | null>;
};
export type ManagementHandle = { go: (path: string) => void };
// Reports the URL of client-side navigations (pushState). Whether Atrás can go back comes only
// from the native WebView (onNavigationStateChange, also fired on every pushState/popstate on
// Android): history.length counts forward entries too, so after going back to the first page it
// stayed > 1 and Atrás did nothing there — the member could not leave the app (0.4.1, real phone).
const navigationScript = `(function(){
  if (window.__somaNavigation) return true;
  window.__somaNavigation = true;
  function notify(){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'soma.navigation',url:location.href})); }
  ['pushState','replaceState'].forEach(function(method){var original=history[method];history[method]=function(){var result=original.apply(this,arguments);notify();return result;};});
  window.addEventListener('popstate',notify);notify();
})();true;`;
export default function ManagementView({
  session,
  target,
  requestKey,
  onNavigate,
  onSessionEnd,
  onRootBack,
  isKnownLocation = (url) => managementLocation(url, apiOrigin) !== null,
  loadingLabel = "Abriendo gestión…",
  beforeContentScript,
  userAgentSuffix,
  active = true,
  panelRef,
}: ManagementViewProps) {
  const web = useRef<WebView>(null);
  // Cambiar de pantalla dentro de la misma página (puente __somaNavigate de MobileAdminShell en la
  // web): el grupo, el JavaScript y la sesión ya están cargados, así que es instantáneo. Con una
  // web sin el puente, la página se carga con la cookie que ya tiene (sin volver a entregar sesión).
  const ready = useRef(false);
  // Escondida (detrás de la lista nativa) la página no decide qué pantalla se ve.
  const visible = useRef(active);
  useEffect(() => {
    visible.current = active;
  }, [active]);
  const pending = useRef<string | null>(null);
  const jump = (path: string) =>
    web.current?.injectJavaScript(
      `(function(p){if(!(window.__somaNavigate&&window.__somaNavigate(p)))window.location.assign(p);})(${JSON.stringify(path)});true;`,
    );
  useEffect(() => {
    if (!panelRef) return;
    panelRef.current = {
      go: (path) => {
        if (!path.startsWith("/admin")) return;
        // Si la página aún está cargando, se va ahí en cuanto termine.
        if (ready.current) jump(path);
        else pending.current = path;
      },
    };
    return () => {
      panelRef.current = null;
    };
  }, [panelRef]);
  const canGoBack = useRef(false);
  const checking = useRef(false);
  const mounted = useRef(true);
  const currentToken = useRef(session.token);
  useEffect(() => {
    currentToken.current = session.token;
  }, [session.token]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const source = useMemo(
    () => ({
      uri: apiOrigin + "/api/mobile-session",
      method: "POST",
      body: new URLSearchParams({ token: session.token, target }).toString(),
    }),
    [session.token, target],
  );
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack.current) {
        web.current?.goBack();
        return true;
      }
      if (onRootBack) { onRootBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [onRootBack, active]);
  async function verifySession() {
    setFailed(true);
    if (checking.current) return;
    checking.current = true;
    const token = session.token;
    try {
      const status = await managementSessionStatus(session);
      if (mounted.current && currentToken.current === token && status === "ended")
        onSessionEnd();
    } finally {
      checking.current = false;
    }
  }
  function navigation(url: string) {
    try {
      const parsed = new URL(url);
      if (parsed.origin !== new URL(apiOrigin).origin) return;
      if (parsed.pathname === "/login") {
        void verifySession();
        return;
      }
      if (visible.current && isKnownLocation(url)) {
        onNavigate(url);
      }
    } catch {
      /* Ignore incomplete WebView navigation events. */
    }
  }
  return (
    <View style={s.fill}>
      <WebView
        key={`${requestKey}-${retry}`}
        ref={web}
        source={source}
        style={s.web}
        containerStyle={s.web}
        // Como pantalla de app: sin zoom con dos dedos, sin la letra agrandada del sistema
        // (descuadraba las tablas), sin el brillo al llegar al final y con capa de hardware.
        textZoom={100}
        setBuiltInZoomControls={false}
        setDisplayZoomControls={false}
        overScrollMode="never"
        androidLayerType="hardware"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        originWhitelist={[apiOrigin]}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled={false}
        mixedContentMode="never"
        allowFileAccess={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows
        startInLoadingState
        applicationNameForUserAgent={userAgentSuffix}
        injectedJavaScriptBeforeContentLoaded={appFeelScript(new URL(apiOrigin).origin) + (beforeContentScript ?? "")}
        renderLoading={() => (
          <View style={s.loading}>
            <ActivityIndicator color={brand.forest} />
            <Text style={s.muted}>{loadingLabel}</Text>
          </View>
        )}
        injectedJavaScript={navigationScript}
        onMessage={(event) => {
          try {
            const message = JSON.parse(event.nativeEvent.data);
            if (
              message.type === "soma.navigation" &&
              typeof message.url === "string" &&
              new URL(message.url).origin === new URL(apiOrigin).origin
            ) {
              navigation(message.url);
            }
          } catch {
            /* Only recognized same-origin navigation updates are accepted. */
          }
        }}
        onNavigationStateChange={(state) => {
          canGoBack.current = state.canGoBack;
          if (!state.loading) navigation(state.url);
        }}
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === "about:blank") return true;
          try {
            const url = new URL(request.url);
            if (url.origin === new URL(apiOrigin).origin) return true;
            if (
              ["https:", "mailto:", "tel:", "whatsapp:"].includes(url.protocol)
            )
              void Linking.openURL(url.toString()).catch(() => setFailed(true));
          } catch {
            /* Reject unknown navigation schemes. */
          }
          return false;
        }}
        onOpenWindow={(event) => {
          try {
            const url = new URL(event.nativeEvent.targetUrl);
            if (url.origin === new URL(apiOrigin).origin)
              web.current?.injectJavaScript(
                `window.location.assign(${JSON.stringify(url.toString())});true;`,
              );
            else if (url.protocol === "https:")
              void Linking.openURL(url.toString()).catch(() => setFailed(true));
          } catch {
            /* Invalid link. */
          }
        }}
        onError={() => setFailed(true)}
        onHttpError={(event) => {
          if (event.nativeEvent.url === apiOrigin + "/api/mobile-session") {
            if (
              event.nativeEvent.statusCode === 401
            )
              void verifySession();
            else setFailed(true);
          }
        }}
        onLoadStart={(event) => {
          // Android también avisa «inicio» en cada cambio de URL dentro de la página (pushState,
          // y el propio __somaNavigate) sin un onLoadEnd después: solo una carga real (loading)
          // deja la página «no lista»; si no, tras el primer salto las pestañas esperaban siempre.
          if (event.nativeEvent.loading) ready.current = false;
          setFailed(false);
        }}
        onLoadEnd={(event) => {
          // La entrega de sesión (POST) redirige a la página: solo cuenta la página ya cargada.
          if (event.nativeEvent.url.includes("/api/mobile-session")) return;
          ready.current = true;
          const next = pending.current;
          pending.current = null;
          if (next) jump(next);
        }}
      />
      {failed && (
        <View style={s.failure}>
          <Text style={s.title}>No se pudo abrir el panel</Text>
          <Text style={s.muted}>Revisa tu conexión e inténtalo de nuevo.</Text>
          <Tap
            accessibilityRole="button"
            onPress={() => {
              setFailed(false);
              setRetry((value) => value + 1);
            }}
            style={s.button}
          >
            <Text style={s.white}>Reintentar</Text>
          </Tap>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1, backgroundColor: brand.paper },
  loading: {
    position: "absolute",
    inset: 0,
    backgroundColor: brand.paper,
    justifyContent: "center",
    alignItems: "center",
    gap: 14,
  },
  muted: { color: "#63748b", fontSize: 14 },
  title: { color: "#172337", fontSize: 20, fontWeight: "800" },
  failure: {
    position: "absolute",
    inset: 0,
    backgroundColor: brand.paper,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    gap: 18,
  },
  button: { backgroundColor: brand.forest, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 22 },
  white: { color: "white", fontWeight: "700" },
});
