// La sesión administrativa usa "admin", pero el historial guarda actor_id UUID.
// Para ese subject dejamos el actor nulo y conservamos los UUID de socios.
export function auditActorId(subject?: string): string {
  return subject && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subject)
    ? subject
    : '';
}
