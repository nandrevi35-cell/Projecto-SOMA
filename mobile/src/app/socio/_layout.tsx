import { Redirect, Stack } from "expo-router";
import { useSession } from "../../sessionContext";

// Panel nativo del socio. Sin sesión de socio vuelve al ingreso.
export default function MemberLayout() {
  const { session, boot } = useSession();
  if (boot) return null;
  if (!session || session.role !== "user") return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, animation: "slide_from_right" }} />;
}
