import { NotificationQueueService } from './notification-queue.service';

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
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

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
