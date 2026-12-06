import { birthdayConfig, buildBirthdayMessage, buildBirthdayRelayMessage, daysUntilBirthday, isBirthdayOn, nextBirthdayDate } from './birthday';

describe('cumpleaños', () => {
  it('reconoce el día, también el 29 de febrero en años no bisiestos', () => {
    expect(isBirthdayOn('1990-12-05', '2026-12-05')).toBe(true);
    expect(isBirthdayOn('1990-12-06', '2026-12-05')).toBe(false);
    expect(isBirthdayOn('2000-02-29', '2027-02-28')).toBe(true);
    expect(isBirthdayOn('2000-02-29', '2028-02-29')).toBe(true);
    expect(isBirthdayOn('2000-02-29', '2028-02-28')).toBe(false);
    expect(isBirthdayOn('', '2026-12-05')).toBe(false);
  });

  it('cuenta los días al próximo, cruzando el fin de año', () => {
    expect(daysUntilBirthday('1990-12-05', '2026-12-05')).toBe(0);
    expect(daysUntilBirthday('1990-12-25', '2026-12-05')).toBe(20);
    expect(nextBirthdayDate('1990-01-03', '2026-12-05')).toBe('2027-01-03');
    expect(daysUntilBirthday('1990-01-03', '2026-12-05')).toBe(29);
    expect(daysUntilBirthday(null, '2026-12-05')).toBeNull();
  });

  it('está apagado salvo que se encienda', () => {
    expect(birthdayConfig({}).enabled).toBe(false);
    expect(birthdayConfig({ birthdays: { enabled: true } }).enabled).toBe(true);
  });

  it('saluda al socio y le pide al responsable que salude de parte de SOMA', () => {
    const own = buildBirthdayMessage({ firstName: 'Ana', seed: '2026:x' });
    expect(own).toContain('*SOMA · ¡Feliz cumpleaños!*');
    expect(own).toContain('Hola, Ana.');
    expect(buildBirthdayMessage({ firstName: 'Ana', seed: '2026:x' })).toBe(own);
    expect(buildBirthdayRelayMessage({ recipientName: 'Rosa', people: [{ firstName: 'Eva', sexo: 'F' }] }))
      .toContain('Hoy cumple años *Eva*. Por favor, salúdala');
    expect(buildBirthdayRelayMessage({ recipientName: 'Rosa', people: [{ firstName: 'Eva' }, { firstName: 'Luis' }] }))
      .toContain('Hoy cumplen años *Eva y Luis*. Por favor, salúdalos');
  });
});
