import { useEffect } from "react";
import { Stack } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { display } from "../brand";
import { SessionProvider, useSession } from "../sessionContext";
import { UpdateProvider } from "../components/UpdateProvider";

// La pantalla de arranque (isotipo sobre el verde de SOMA, app.json) se queda hasta que la
// sesión guardada termina de leerse: sin esto se veía la imagen de relleno de Expo y luego
// un círculo de carga suelto.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function SplashGate() {
  const { boot } = useSession();
  useEffect(() => {
    const fallback = setTimeout(() => void SplashScreen.hideAsync().catch(() => undefined), 5000);
    if (!boot) void SplashScreen.hideAsync().catch(() => undefined);
    return () => clearTimeout(fallback);
  }, [boot]);
  return null;
}

export default function RootLayout() {
  // Non-blocking: titles fall back to the system font until it loads.
  useFonts({ [display]: require("../../assets/fonts/BricolageGrotesque-ExtraBold.ttf") });
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <SplashGate />
        <UpdateProvider>
          <Stack screenOptions={{ headerShown: false, animation: "slide_from_right" }} />
        </UpdateProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
