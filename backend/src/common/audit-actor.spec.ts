import { auditActorId } from './audit-actor';

describe('auditActorId', () => {
  it('deja nulo el actor de la sesión administrativa y conserva un UUID válido', () => {
    expect(auditActorId('admin')).toBe('');
    expect(auditActorId('a1895457-a292-4e77-bfa3-65fe1bb5c9a8')).toBe('a1895457-a292-4e77-bfa3-65fe1bb5c9a8');
  });
});
