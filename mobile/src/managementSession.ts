import { api, ApiError, type Session } from "./api";

// A missing WebView cookie or a rejected handoff does not expire native credentials.
export async function managementSessionStatus(
  session: Session,
): Promise<"active" | "ended" | "unavailable"> {
  try {
    await api("auth/session", session);
    return "active";
  } catch (error) {
    return error instanceof ApiError && error.status === 401
      ? "ended"
      : "unavailable";
  }
}
