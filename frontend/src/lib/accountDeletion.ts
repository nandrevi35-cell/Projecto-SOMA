// «Eliminar mi cuenta» (docs/eliminar-cuenta.md, exigido por Google Play): textos que la web y
// la app dibujan igual. Las reglas viven en el backend (backend/src/profile/account-deletion.ts).

export type DeletionStatus = 'pending' | 'cancelled' | 'completed' | 'rejected';

export interface DeletionRequest {
    id: string;
    reason: string | null;
    status: DeletionStatus | string;
    resolutionNote: string | null;
    resolvedAt: string | null;
    createdAt: string;
}

export interface DeletionPlan {
    outcome: 'deleted' | 'closed';
    blockers: string[];
}

export const DELETION_REASON_MAX = 300;

/** Qué pasa con la cuenta al atender la solicitud, para la administración. */
export function deletionOutcomeText(outcome: DeletionPlan['outcome']): string {
    return outcome === 'deleted'
        ? 'No tiene dinero en ningún grupo: se borra la cuenta con todos sus datos.'
        : 'Tiene pagos o préstamos: la cuenta se cierra. Se borran su teléfono, correo, fecha de nacimiento, apodo, familia y «Mis finanzas»; su nombre y cédula quedan solo en las cuentas del grupo.';
}

/** Lo que el socio lee antes de pedirlo. */
export const DELETION_EXPLAINER = [
    'La administración revisa tu pedido en unos días.',
    'Si no tienes pagos ni préstamos, se borra tu cuenta con todos tus datos.',
    'Si los tienes, tu cuenta se cierra: se borran tu teléfono, correo, fecha de nacimiento, apodo y «Mis finanzas». Tu nombre y cédula quedan solo en las cuentas de tu grupo, porque el grupo las necesita.',
    'Mientras sigas en un ciclo abierto, primero tienes que terminarlo o salir del grupo.',
    'Ya no podrás entrar a SOMA con esa cuenta.',
];

/** El estado de la solicitud, en palabras, para el perfil (web y app). */
export function deletionStatusView(request: DeletionRequest | null | undefined) {
    if (!request) return null;
    switch (request.status) {
        case 'pending': return { tone: 'pending' as const, title: 'Pediste eliminar tu cuenta', text: 'La administración la está revisando. Puedes cancelar el pedido mientras tanto.', canCancel: true };
        case 'rejected': return { tone: 'info' as const, title: 'Tu cuenta sigue activa', text: request.resolutionNote ? `La administración respondió: «${request.resolutionNote}»` : 'La administración no pudo atender tu pedido todavía.', canCancel: false };
        case 'cancelled': return { tone: 'info' as const, title: 'Cancelaste el pedido', text: 'Tu cuenta sigue activa.', canCancel: false };
        default: return null;
    }
}
