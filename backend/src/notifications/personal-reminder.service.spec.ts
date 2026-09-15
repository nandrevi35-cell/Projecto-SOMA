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
