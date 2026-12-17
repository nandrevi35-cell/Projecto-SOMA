import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { type Session } from "./api";

const key = "soma.session";
// Web preview intentionally keeps credentials in memory only.
let preview: Session | null = null;
export async function readSession(): Promise<Session | null> {
  const raw =
    Platform.OS === "web"
      ? preview && JSON.stringify(preview)
      : await SecureStore.getItemAsync(key);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Session;
    if (
      !session.token ||
      !session.sessionId ||
      !session.user?.id ||
      session.expiresAt <= Date.now()
    ) {
      await saveSession(null);
      return null;
    }
    return session;
  } catch {
    await saveSession(null);
    return null;
  }
}
export async function saveSession(session: Session | null) {
  // La sesión sin internet vive solo en memoria: al reconectarse se cambia por una real.
  if (session?.offline) return;
  if (Platform.OS === "web") {
    preview = session;
    return;
  }
  if (session) await SecureStore.setItemAsync(key, JSON.stringify(session));
  else await SecureStore.deleteItemAsync(key);
}
