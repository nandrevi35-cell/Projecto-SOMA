import { Stack } from "expo-router";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { display } from "../brand";
import { SessionProvider } from "../sessionContext";
import { UpdateProvider } from "../components/UpdateProvider";

export default function RootLayout() {
  // Non-blocking: titles fall back to the system font until it loads.
  useFonts({ [display]: require("../../assets/fonts/BricolageGrotesque-ExtraBold.ttf") });
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <UpdateProvider>
          <Stack screenOptions={{ headerShown: false, animation: "slide_from_right" }} />
        </UpdateProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
