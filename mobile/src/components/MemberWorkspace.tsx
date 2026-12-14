import React, { useMemo } from "react";
import { apiOrigin, type Session } from "../api";
import { appUserAgent, isMemberLocation, storedUserScript } from "../webPanel";
import ManagementView from "./ManagementView";
import { useUpdates } from "./UpdateProvider";

type Props = { session: Session; onSessionEnd: () => void };

// El socio usa en la app el mismo panel web que en el navegador (Inicio, Pagos, Préstamo,
// Grupo, cierre, solicitudes, gestión personal): ningún cálculo se repite en el teléfono.
// La sesión nativa se entrega por POST a /api/mobile-session, igual que la del admin.
export default function MemberWorkspace({ session, onSessionEnd }: Props) {
  const { version } = useUpdates();
  const script = useMemo(() => storedUserScript(session.user, apiOrigin), [session.user]);
  return (
    <ManagementView
      session={session}
      target="/dashboard"
      requestKey={session.sessionId}
      onNavigate={() => undefined}
      onSessionEnd={onSessionEnd}
      isKnownLocation={(url) => isMemberLocation(url, apiOrigin)}
      loadingLabel="Abriendo tu panel…"
      beforeContentScript={script}
      userAgentSuffix={appUserAgent(version)}
    />
  );
}
