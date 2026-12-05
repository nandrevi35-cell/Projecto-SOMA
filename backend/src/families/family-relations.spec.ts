import { ageOn, buildFamilies, guarantorEligibility, normalizeRelationship, roleOf, suggestNotificationRoutes, type Relationship } from './family-relations';
import { buildGuarantorAssignedMessage, buildGuarantorChargedMessage } from './guarantor-message-builder';

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'aaaaaaaa-0000-0000-0000-000000000002';
const C = 'aaaaaaaa-0000-0000-0000-000000000003';
const D = 'aaaaaaaa-0000-0000-0000-000000000004';

describe('parentescos', () => {
  it('guarda la relación en el sentido del catálogo, venga como venga', () => {
    expect(normalizeRelationship(A, B, 'Madre', 'hijo')).toEqual({ userA: A, userB: B, kind: 'parent', aRole: 'madre', bRole: 'hijo' });
    // «B es hijo de A» = «A es madre de B».
    expect(normalizeRelationship(B, A, 'hijo', 'madre')).toEqual({ userA: A, userB: B, kind: 'parent', aRole: 'madre', bRole: 'hijo' });
    expect(normalizeRelationship(A, B, 'hermana', 'hermano').kind).toBe('sibling');
  });

  it('medio hermanos y padrastros son parentescos propios', () => {
    expect(normalizeRelationship(A, B, 'media hermana', 'medio hermano').kind).toBe('half_sibling');
    expect(normalizeRelationship(B, A, 'hijastra', 'padrastro')).toEqual({ userA: A, userB: B, kind: 'step_parent', aRole: 'padrastro', bRole: 'hijastra' });
    expect(() => normalizeRelationship(A, B, 'hermano', 'media hermana')).toThrow('no forman un parentesco');
  });

  it('nombra la familia por la pareja con hijos: apellido del esposo y de la esposa', () => {
    const rels = [
      normalizeRelationship(A, B, 'esposa', 'esposo'),
      normalizeRelationship(B, C, 'padre', 'hijo'),
      normalizeRelationship(A, D, 'madre', 'hija'),
    ];
    const [family] = buildFamilies(rels, [{ id: A, lastName: 'vélez' }, { id: B, lastName: 'andrade' }, { id: C, lastName: 'andrade' }, { id: D, lastName: 'mora' }]);
    expect(family.name).toBe('Familia Andrade Vélez');
  });

  it('rechaza combinaciones que no existen y a la misma persona', () => {
    expect(() => normalizeRelationship(A, B, 'madre', 'tía')).toThrow('no forman un parentesco');
    expect(() => normalizeRelationship(A, A, 'madre', 'hijo')).toThrow('sí misma');
  });

  it('roleOf devuelve lo que cada uno es del otro', () => {
    const rel = normalizeRelationship(A, B, 'madre', 'hija');
    expect(roleOf(rel, A)).toBe('madre');
    expect(roleOf(rel, B)).toBe('hija');
    expect(roleOf(rel, C)).toBeNull();
  });

  it('arma familias por parentescos y las nombra por el apellido más común', () => {
    const rels = [normalizeRelationship(A, B, 'madre', 'hijo'), normalizeRelationship(B, C, 'hermano', 'hermana')];
    const families = buildFamilies(rels, [
      { id: A, lastName: 'pérez' }, { id: B, lastName: 'pérez' }, { id: C, lastName: 'mora' }, { id: D, lastName: 'solo' },
    ]);
    expect(families).toEqual([{ id: A, name: 'Familia Pérez', memberIds: [A, B, C] }]);
  });
});

describe('edad y avales', () => {
  it('cuenta años cumplidos', () => {
    expect(ageOn('2008-12-06', '2026-12-05')).toBe(17);
    expect(ageOn('2008-12-05', '2026-12-05')).toBe(18);
    expect(ageOn('', '2026-12-05')).toBeNull();
  });

  it('avala quien es adulto, completó un ciclo y está activo', () => {
    const today = '2026-12-05';
    expect(guarantorEligibility({ birthDate: '1990-01-01', priorCycles: [2026], status: 'active' }, today)).toEqual({ eligible: true, reasons: [] });
    expect(guarantorEligibility({ birthDate: '1990-01-01', priorCycles: [], status: 'active' }, today).reasons).toEqual(['Es su primer ciclo']);
    expect(guarantorEligibility({ birthDate: '2012-01-01', priorCycles: [2026], status: 'suspended' }, today).reasons).toEqual(['Es menor de edad', 'Está suspendido']);
    expect(guarantorEligibility({ birthDate: null, priorCycles: [2026], isSoma: true }, today).eligible).toBe(false);
  });
});

describe('sugerencias de avisos', () => {
  const today = '2026-12-05';
  const member = (id: string, extra: Partial<{ birthDate: string; familyHeadId: string | null; hasPhone: boolean; isSoma: boolean }> = {}) =>
    ({ id, birthDate: '1990-01-01', familyHeadId: null, hasPhone: true, ...extra });

  it('sugiere enviar los avisos de los hijos a la madre', () => {
    const rels: Relationship[] = [normalizeRelationship(A, B, 'madre', 'hijo'), normalizeRelationship(A, C, 'madre', 'hija')];
    const out = suggestNotificationRoutes([member(A), member(B, { birthDate: '2012-03-01' }), member(C, { hasPhone: false })], rels, today);
    expect(out).toEqual([
      { userId: B, headId: A, role: 'madre', reason: 'es menor de edad' },
      { userId: C, headId: A, role: 'madre', reason: 'no tiene WhatsApp propio' },
    ]);
  });

  it('no sugiere si ya tiene a alguien, si la madre depende de otro o si no tiene WhatsApp', () => {
    const rels: Relationship[] = [normalizeRelationship(A, B, 'madre', 'hijo')];
    expect(suggestNotificationRoutes([member(A), member(B, { familyHeadId: D })], rels, today)).toEqual([]);
    expect(suggestNotificationRoutes([member(A, { familyHeadId: D }), member(B)], rels, today)).toEqual([]);
    expect(suggestNotificationRoutes([member(A, { hasPhone: false }), member(B)], rels, today)).toEqual([]);
    // Hermanos no generan sugerencia.
    expect(suggestNotificationRoutes([member(A), member(B)], [normalizeRelationship(A, B, 'hermana', 'hermano')], today)).toEqual([]);
  });
});

describe('mensajes al aval', () => {
  it('explica la responsabilidad y el descuento', () => {
    expect(buildGuarantorAssignedMessage({ firstName: 'Ana', memberName: 'Luis *Mora*', groupName: 'Grupo 2027' })).toContain('aval de *Luis Mora*');
    const charged = buildGuarantorChargedMessage({ firstName: 'Ana', memberName: 'Luis', groupName: 'G', fromMember: 0, fromGuarantor: 35.5, stillOwed: 4 });
    expect(charged).toContain('$35.50');
    expect(charged).toContain('$4.00');
    expect(charged).not.toContain('Primero se usó');
  });
});
