import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";

export type BiometricSupport = { available: boolean; label: string; icon: "finger-print" | "scan" };

/** ¿Este celular tiene huella o rostro configurado? Sin eso no se ofrece. */
export async function biometricSupport(): Promise<BiometricSupport> {
  const none: BiometricSupport = { available: false, label: "huella", icon: "finger-print" };
  if (Platform.OS === "web") return none;
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    return {
      available: hardware && enrolled && (finger || face),
      label: finger ? "huella" : face ? "rostro" : "huella",
      icon: finger || !face ? "finger-print" : "scan",
    };
  } catch {
    return none;
  }
}

/** Pide la huella (o el rostro). Solo biometría: el PIN del celular no cuenta. */
export async function confirmBiometric(prompt: string): Promise<"ok" | "cancel" | "unavailable"> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel: "Cancelar",
      disableDeviceFallback: true,
    });
    if (result.success) return "ok";
    return result.error === "not_enrolled" || result.error === "not_available" || result.error === "passcode_not_set"
      ? "unavailable"
      : "cancel";
  } catch {
    return "unavailable";
  }
}
