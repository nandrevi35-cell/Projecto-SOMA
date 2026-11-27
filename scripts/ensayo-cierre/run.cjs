// Ensayo del cierre anual contra una copia anonimizada: mismas llamadas que AnnualCloseoutTab.
// Lo lanza ensayar.sh (que cambia el año y la fecha); no se corre suelto.
const BASE = 'http://127.0.0.1:3000';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
let token = '';
const call = async (method, path, body) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
};
const msg = (r) => (r.ok ? 'ok' : `${r.status} ${typeof r.data === 'object' ? JSON.stringify(r.data.message ?? r.data) : r.data}`);
const money = (n) => Math.round(n * 100) / 100;

(async () => {
  const login = await call('POST', '/auth/login', { identifier: 'ensayo', password: process.env.ENSAYO_PASS });
  if (!login.ok) throw new Error('login: ' + msg(login));
  token = login.data.token;
  const groups = await call('GET', '/groups');
  if (!groups.ok) throw new Error('groups: ' + msg(groups));
  const report = [];
  for (const g of groups.data.filter((x) => Number(x.cycle_year) === 2026)) {
    const year = 2026, base = `/charges/group/${g.id}/closeout/${year}`;
    const r = { grupo: g.name, pasos: {}, problemas: [] };
    report.push(r);
    const step = (name, res) => { r.pasos[name] = msg(res); if (!res.ok) r.problemas.push(`${name}: ${msg(res)}`); return res; };

    const dist = await call('GET', `/charges/group/${g.id}/distribution/${year}`);
    step('reparto', dist);
    if (dist.ok) r.reparto = { modo: dist.data.current.calculationMode, interes: dist.data.current.totalInterest, sinAsignar: dist.data.current.unallocatedInterest };

    const draft = step('borrador', await call('GET', base));
    if (!draft.ok) continue;
    r.borrador = { socios: draft.data.members.length, aDevolver: draft.data.totals.entitlement, cajaHoy: draft.data.cashAvailable,
      conDeuda: draft.data.members.filter((m) => m.outstandingDebt > 0.009).length };

    step('guardar agasajo (todos)', await call('PATCH', `${base}/agasajo`, { mode: 'all', userIds: [] }));
    const sample = draft.data.members.find((m) => m.remaining > 0.004);
    if (sample) {
      const prev = step('vista previa del mensaje', await call('POST', `${base}/payouts/preview`, {
        userId: sample.userId, amount: sample.remaining, paidAt: new Date().toISOString(), method: 'transfer',
        reference: 'EJEMPLO', idempotencyKey: crypto.randomUUID(), debtReviewed: false,
      }));
      if (prev.ok) r.mensajeEjemplo = prev.data.message.split('\n').slice(0, 12).join('\n');
    }

    const frozen = step('aprobar', await call('POST', `${base}/freeze`));
    if (!frozen.ok) continue;
    r.aprobado = { aDevolver: frozen.data.totals.entitlement, cajaHoy: frozen.data.cashAvailable };

    let first = true, paid = 0, failedPay = 0, firstPayoutId = null, firstMember = null;
    for (const m of frozen.data.members.filter((x) => x.remaining > 0.004)) {
      let proofId;
      if (first) {
        const proof = await call('POST', `${base}/proofs`, { userId: m.userId, fileName: 'ensayo.png', mimeType: 'image/png', contentBase64: PNG });
        step('subir comprobante', proof);
        proofId = proof.ok ? proof.data.id : undefined;
      }
      const body = {
        userId: m.userId, amount: m.remaining, method: first && proofId ? 'transfer' : 'cash',
        reference: first ? 'TRX-ENSAYO' : 'EFECTIVO', paidAt: new Date().toISOString(),
        idempotencyKey: crypto.randomUUID(), debtReviewed: m.outstandingDebt > 0.009, ...(first && proofId ? { proofId } : {}),
      };
      const res = await call('POST', `${base}/payouts`, body);
      if (res.ok) { paid += m.remaining; if (first) { firstPayoutId = res.data.id; firstMember = m; } }
      else { failedPay++; if (failedPay <= 3) r.problemas.push(`entrega a un socio de ${money(m.remaining)}: ${msg(res)}`); }
      first = false;
    }
    r.entregas = { registradas: money(paid), fallidas: failedPay };

    if (firstPayoutId) {
      step('revertir una entrega', await call('POST', `${base}/payouts/${firstPayoutId}/reverse`, { reason: 'Ensayo: monto equivocado', cashRestored: true }));
      step('volver a entregar', await call('POST', `${base}/payouts`, {
        userId: firstMember.userId, amount: firstMember.remaining, method: 'cash', reference: 'EFECTIVO-2',
        paidAt: new Date().toISOString(), idempotencyKey: crypto.randomUUID(), debtReviewed: firstMember.outstandingDebt > 0.009,
      }));
    }
    const end = step('cierre final', await call('GET', base));
    if (end.ok) r.final = { aDevolver: end.data.totals.entitlement, entregado: end.data.totals.paid, falta: end.data.totals.remaining, cajaDespues: end.data.cashAvailable };
  }
  const integrity = await call('GET', '/charges/integrity-check');
  console.log(JSON.stringify({ grupos: report, libro: integrity.ok ? integrity.data : msg(integrity) }, null, 2));
})().catch((e) => { console.error('ENSAYO FALLÓ:', e.message); process.exit(1); });
