import { NotificationQueueService, nextSendWindow } from './notification-queue.service';

function makeApi() {
  return {
    numberExists: jest.fn().mockResolvedValue(true),
    findRecentAcceptedMessage: jest.fn().mockResolvedValue(null),
    sendTextWithResult: jest
      .fn()
      .mockImplementation(async (phone: string) => ({
        success: true,
        id: `provider-${phone}`,
      })),
    sendMediaWithResult: jest
      .fn()
      .mockResolvedValue({ success: true, id: 'provider-media' }),
  } as any;
}
function makeDb(count = 0) {
  const jobs = new Map<string, any>();
  const query = jest
    .fn()
    .mockImplementation(async (sql: string, p: any[] = []) => {
      if (sql.includes('WITH delivery AS')) {
        let job = [...jobs.values()].find((row) => row.source_key === p[0]);
        if (!job) {
          job = {
            id: `job-${jobs.size}`,
            source_key: p[0],
            phone: p[1],
            message: p[2],
            media: p[3] ? JSON.parse(p[3]) : null,
            priority: p[4],
            state: 'queued',
            attempts: 0,
            created_at: new Date(),
          };
          jobs.set(job.id, job);
        }
        return { rows: [job] };
      }
      if (sql.includes('COUNT(*)::int AS count'))
        return {
          rows: [
            {
              count:
                count +
                [...jobs.values()].filter((row) => row.accepted_at).length,
            },
          ],
        };
      if (sql.includes('SELECT * FROM notification_deliveries'))
        return {
          rows: [...jobs.values()].filter(
            (row) => ['queued', 'retry'].includes(row.state) && !row.deferred,
          ),
        };
      if (sql.includes("SET state='processing'")) {
        const job = jobs.get(p[0]);
        if (!job || !['queued', 'retry'].includes(job.state))
          return { rows: [] };
        job.state = 'processing';
        job.attempts++;
        return { rows: [{ ...job }] };
      }
      if (sql.includes('SET state=CASE WHEN $2')) {
        const job = jobs.get(p[0]);
        job.state = p[1]
          ? 'accepted'
          : p[4] || job.attempts >= 5
            ? 'review'
            : 'retry';
        job.provider_message_id = p[3];
        job.error = p[2];
        if (p[1]) job.accepted_at = new Date();
        return { rows: [{ state: job.state }] };
      }
      if (sql.includes("SET state='queued',attempts=attempts-1")) {
        const job = jobs.get(p[0]);
        job.state = 'queued';
        job.deferred = true;
        return { rows: [] };
      }
      return { rows: [] };
    });
  return { query, jobs } as any;
}
// 10:00 de Ecuador: dentro del horario de envío (las pruebas no dependen de la hora de CI).
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-07T15:00:00Z'));
});
afterEach(() => jest.useRealTimers());

describe('horario de envío', () => {
  it('de 8:00 a 20:00 de Ecuador se envía; fuera, se espera a las 8:00', () => {
    expect(nextSendWindow(new Date('2026-12-07T13:00:00Z'))).toBeNull(); // 8:00
    expect(nextSendWindow(new Date('2026-12-08T00:59:00Z'))).toBeNull(); // 19:59
    // 20:00 del 7 → 8:00 del 8 (13:00 UTC)
    expect(nextSendWindow(new Date('2026-12-08T01:00:00Z'))).toEqual(new Date('2026-12-08T13:00:00Z'));
    // 6:00 del 8 → 8:00 del mismo día
    expect(nextSendWindow(new Date('2026-12-08T11:00:00Z'))).toEqual(new Date('2026-12-08T13:00:00Z'));
    // 23:30 del 31 dic → 8:00 del 1 de enero
    expect(nextSendWindow(new Date('2027-01-01T04:30:00Z'))).toEqual(new Date('2027-01-01T13:00:00Z'));
  });
});

type QueueDbDouble = {
  query: jest.Mock;
  jobs: Map<string, { phone: string; source_key: string; state: string; deferred?: boolean }>;
};
type ApiDouble = { sendTextWithResult: jest.Mock };

it('de noche aplaza lo del calendario a las 8:00; lo que dispara la administración y las respuestas salen al momento', async () => {
  jest.setSystemTime(new Date('2026-12-08T01:30:00Z')); // 20:30 en Ecuador
  const db = makeDb() as QueueDbDouble,
    api = makeApi() as ApiDouble,
    queue = new NotificationQueueService(api as never, db as never);
  await queue.enqueue('1', 'recordatorio', jest.fn(), { delaySeconds: 0, priority: 'scheduled' });
  await queue.enqueue('2', 'confirmación', jest.fn(), { priority: 'high', delaySeconds: 0 });
  // Un aval asignado desde el panel a las 20:30: antes esperaba hasta el día siguiente.
  await queue.enqueue('3', 'quedaste como aval', jest.fn(), { delaySeconds: 0 });
  for (let i = 0; i < 10; i++) await jest.advanceTimersByTimeAsync(1000);
  const sentTo = (api.sendTextWithResult.mock.calls as Array<[string]>).map((call) => call[0]).sort();
  expect(sentTo).toEqual(['2', '3']);
  const deferred = [...db.jobs.values()].find((row) => row.phone === '1');
  expect(deferred).toMatchObject({ state: 'queued', deferred: true });
  const deferCall = (db.query.mock.calls as Array<[string, unknown[]]>).find((call) => call[0].includes('Aplazado al horario de envío'));
  expect(deferCall?.[1][1]).toEqual(new Date('2026-12-08T13:00:00Z'));
});

it('un código de acceso sale aunque se haya llegado al tope diario', async () => {
  const db = makeDb(100) as QueueDbDouble,
    api = makeApi() as ApiDouble,
    queue = new NotificationQueueService(api as never, db as never);
  await queue.enqueue('1', 'código 123456', jest.fn(), { priority: 'high', delaySeconds: 0, access: true });
  await jest.advanceTimersByTimeAsync(0);
  expect(api.sendTextWithResult).toHaveBeenCalledTimes(1);
  expect([...db.jobs.values()][0].source_key).toMatch(/^access:/);
});
it('preserves FIFO within high priority and puts confirmations ahead of queued reminders', async () => {
  const api = makeApi(),
    db = makeDb(),
    queue = new NotificationQueueService(api, db);
  await queue.enqueue('1', 'in flight', () => {}, { delaySeconds: 10 });
  await queue.enqueue('2', 'reminder', () => {});
  await queue.enqueue('3', 'receipt A', () => {}, { priority: 'high' });
  await queue.enqueue('4', 'receipt B', () => {}, { priority: 'high' });
  await jest.advanceTimersByTimeAsync(400000);
  expect(api.sendTextWithResult.mock.calls.map((row: any[]) => row[0])).toEqual(
    ['1', '3', '4', '2'],
  );
});
it('does not freeze the following messages when a result callback throws', async () => {
  const api = makeApi(),
    db = makeDb(),
    queue = new NotificationQueueService(api, db);
  await queue.enqueue(
    '1',
    'first',
    () => {
      throw new Error('DB callback failure');
    },
    { delaySeconds: 0 },
  );
  await queue.enqueue('2', 'second', () => {}, { delaySeconds: 0 });
  await jest.advanceTimersByTimeAsync(1000);
  expect(api.sendTextWithResult).toHaveBeenCalledTimes(2);
  expect(
    [...db.jobs.values()].every((row: any) => row.state === 'accepted'),
  ).toBe(true);
});
it('persists before posting and restores a confirmation after shutdown', async () => {
  const db = makeDb(),
    first = new NotificationQueueService(makeApi(), db);
  await first.onApplicationShutdown();
  await first.enqueue('1', 'receipt', () => {});
  const api = makeApi(),
    replacement = new NotificationQueueService(api, db);
  await replacement.onApplicationBootstrap();
  await jest.advanceTimersByTimeAsync(120000);
  expect(api.sendTextWithResult).toHaveBeenCalledWith('1', 'receipt');
});
it('reconciles an interrupted accepted request by its provider ID instead of posting twice', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db);
  await queue.onApplicationShutdown();
  await queue.enqueue('1', 'receipt', () => {});
  const job = [...db.jobs.values()][0] as any;
  job.attempts = 1;
  job.state = 'retry';
  api.findRecentAcceptedMessage.mockResolvedValue({ id: 'known-provider-id' });
  const recovered = new NotificationQueueService(api, db);
  await recovered.recoverPending();
  await jest.advanceTimersByTimeAsync(120000);
  expect(api.sendTextWithResult).not.toHaveBeenCalled();
  expect(job.provider_message_id).toBe('known-provider-id');
});
it('does not resend when checking provider history fails', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db);
  await queue.onApplicationShutdown();
  await queue.enqueue('1', 'receipt', () => {});
  const job = [...db.jobs.values()][0] as any;
  job.attempts = 1;
  job.state = 'retry';
  api.findRecentAcceptedMessage.mockRejectedValue(
    new Error('provider unavailable'),
  );
  const recovered = new NotificationQueueService(api, db);
  await recovered.recoverPending();
  await jest.advanceTimersByTimeAsync(120000);
  expect(api.sendTextWithResult).not.toHaveBeenCalled();
  expect(job.state).toBe('retry');
});
it('keeps capped messages for the next day rather than discarding their callbacks', async () => {
  const db = makeDb(100),
    api = makeApi(),
    queue = new NotificationQueueService(api, db),
    callback = jest.fn();
  await queue.enqueue('1', 'receipt', callback, { delaySeconds: 0 });
  await jest.advanceTimersByTimeAsync(0);
  expect(api.sendTextWithResult).not.toHaveBeenCalled();
  expect(callback).not.toHaveBeenCalled();
  expect([...db.jobs.values()][0]).toMatchObject({
    state: 'queued',
    deferred: true,
  });
});
it('retains retryable messages durably without marking a failure as delivered', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db),
    callback = jest.fn();
  api.sendTextWithResult.mockResolvedValue({
    success: false,
    id: null,
    error: 'HTTP 503',
  });
  await queue.enqueue('1', 'receipt', callback, { delaySeconds: 0 });
  await jest.advanceTimersByTimeAsync(0);
  expect([...db.jobs.values()][0]).toMatchObject({ state: 'retry' });
  expect(callback).not.toHaveBeenCalled();
});
it('sends a proof with its caption and remembers the provider ID', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db);
  const media = {
    content: Buffer.from('%PDF'),
    mimeType: 'application/pdf' as const,
    fileName: 'proof.pdf',
  };
  await queue.enqueueMedia('1', 'closeout', media, () => {}, {
    delaySeconds: 0,
  });
  await jest.advanceTimersByTimeAsync(0);
  expect(api.sendMediaWithResult).toHaveBeenCalledWith('1', 'closeout', media);
  expect([...db.jobs.values()][0]).toMatchObject({
    provider_message_id: 'provider-media',
  });
});
it('waits for the request already in progress on graceful shutdown', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db);
  let resolve: (value: any) => void = () => {};
  api.sendTextWithResult.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await queue.enqueue('1', 'receipt', () => {}, { delaySeconds: 0 });
  await jest.advanceTimersByTimeAsync(0);
  let finished = false;
  const shutdown = queue.onApplicationShutdown().then(() => {
    finished = true;
  });
  await jest.advanceTimersByTimeAsync(0);
  expect(finished).toBe(false);
  resolve({ success: true, id: 'provider-1' });
  await shutdown;
  expect(finished).toBe(true);
});
it('preserves provider acceptance when secondary bookkeeping fails', async () => {
  const db = makeDb(),
    api = makeApi(),
    queue = new NotificationQueueService(api, db);
  const original = db.query.getMockImplementation();
  let fail = true;
  db.query.mockImplementation(async (sql: string, p: any[]) => {
    if (fail && sql.includes('UPDATE personal_reminder_deliveries')) {
      fail = false;
      throw new Error('secondary write unavailable');
    }
    return original(sql, p);
  });
  await queue.enqueue('1', 'registered receipt', () => {}, { delaySeconds: 0 });
  await jest.advanceTimersByTimeAsync(0);
  expect([...db.jobs.values()][0]).toMatchObject({
    state: 'accepted',
    provider_message_id: 'provider-1',
  });
  await queue.recoverPending();
  await jest.advanceTimersByTimeAsync(120000);
  expect(api.sendTextWithResult).toHaveBeenCalledTimes(1);
});
