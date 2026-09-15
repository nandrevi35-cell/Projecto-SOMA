import { formatEcuadorDateOnly, PersonalReminderService } from './personal-reminder.service';

describe('formatEcuadorDateOnly', () => {
  it('no retrocede un día al formatear una fecha SQL', () => {
    expect(formatEcuadorDateOnly('2026-10-01')).toBe('1/10/2026');
  });
});

describe('PersonalReminderService', () => {
  it('permite reclamar de nuevo una entrega fallida del mismo día', async () => {
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{
          user_id: 'user-1', first_name: 'Nixon', second_name: 'Andrade', second_last_name: 'Velez',
          phone: '0990000001', source_type: 'loan', source_id: 'loan-1', description: 'Préstamo',
          borrower_name: 'María', amount: 24, due_on: '2026-09-14',
        }] })
        .mockResolvedValueOnce({ rows: [{ id: 'delivery-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'log-1' }] })
        .mockResolvedValueOnce({ rows: [] }),
    } as any;
    const queue = { enqueue: jest.fn() } as any;
    const service = new PersonalReminderService(db, queue);
    jest.spyOn(service as any, 'ecuadorDateKey').mockReturnValue('2026-09-20');

    await expect(service.sendDueReminders()).resolves.toBe(1);

    const claimSql = db.query.mock.calls[2][0] as string;
    expect(claimSql).toContain("WHERE personal_reminder_deliveries.status = 'failed'");
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
  });
});


describe('contenido de pagos personales', () => {
  it.each([
    ['2026-10-01', 'Resumen de próximos pagos del mes', 'payables_monthly'],
    ['2026-10-04', 'Pagos que vencen hoy', 'payables_due'],
  ])('distingue el aviso del %s y conserva el total y vencimiento', async (today, heading, subtype) => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{
      user_id: 'u', first_name: 'Nixon', second_name: 'Andrade', second_last_name: 'Velez', phone: '0990000001',
      source_type: 'obligation', source_id: 'o', description: 'Spotify', amount: 4.79, due_on: '2026-10-04',
    }] }).mockResolvedValueOnce({ rows: [{ id: 'd' }] }).mockResolvedValueOnce({ rows: [{ id: 'log' }] });
    const queue = { enqueue: jest.fn() } as any;
    const service = new PersonalReminderService(db, queue);
    jest.spyOn(service as any, 'ecuadorDateKey').mockReturnValue(today);
    await service.sendDueReminders();
    expect(queue.enqueue.mock.calls[0][1]).toContain(heading);
    expect(queue.enqueue.mock.calls[0][1]).toContain('4/10/2026');
    expect(queue.enqueue.mock.calls[0][1]).toContain('Total de pagos incluidos: $4.79');
    expect(db.query.mock.calls[3][1][3]).toBe(subtype);
  });
});
