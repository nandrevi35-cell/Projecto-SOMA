// Backend simulado solo para grabar los tutoriales: responde como el NestJS real en los pasos de
// registro, activación y (con la socia de ejemplo María, cédula 1700000027) el panel del socio y
// las solicitudes de préstamo. Sin base de datos ni WhatsApp; todos los datos son inventados.
const http = require('http');
let statusPolls = 0; let verified = false;
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

// ── Socia de ejemplo y su grupo ───────────────────────────────────────────────────────────────
const HOY = new Date('2027-03-12T15:00:00Z');          // fecha del negocio que ve la socia (reloj simulado)
const SOCIA = { id: 'u-maria', first_name: 'María', middle_name: 'José', last_name: 'Torres', second_last_name: 'Vera', role: 'user' };
const GRUPO = {
  id: 'g-familia', slug: 'ahorro-familiar', name: 'Ahorro Familiar', icon: 'PiggyBank', cycle_year: 2027,
  created_at: '2027-01-05T15:00:00Z', member_count: 8,
  modules_config: {
    fees: { enabled: true, amount: 20, frequency: 'monthly', paymentDayOfMonth: 12, fineType: 'fixed', fineAmount: 1 },
    loans: { enabled: true, maxAmount: 500, interestRate: 2, paymentDayOfMonth: 12, fineType: 'fixed', fineAmount: 1 },
  },
};
const NOMBRES = [['María', 'Torres'], ['Carlos', 'Mendoza'], ['Lucía', 'Paredes'], ['Jorge', 'Salazar'], ['Ana', 'Rivera'], ['Pedro', 'Cedeño'], ['Rosa', 'Vélez'], ['Luis', 'Andrade']];
const MIEMBROS = NOMBRES.map(([f, l], k) => ({ id: k ? 'u-' + k : SOCIA.id, first_name: f, middle_name: null, last_name: l, second_last_name: null, is_active: true, status: 'active', created_at: '2027-01-05T15:00:00Z' }));
const pad = (n) => String(n).padStart(2, '0');
const CARGOS = Array.from({ length: 12 }, (_, k) => {
  const m = k + 1, period = `2027-${pad(m)}`, paid = m <= 2;
  return { id: 'c-fee-' + m, type: 'fee', amount: '20.00', paid_amount: paid ? '20.00' : '0.00', fine_amount: '0.00', status: paid ? 'paid' : 'pending',
    period, due_date: `2027-${pad(m)}-13T04:59:59.999Z`, paid_at: paid ? `2027-${pad(m)}-10T17:00:00Z` : null, notes: null, loan_id: null, interest_waived: false };
});
let solicitudes = [];
const elegibilidad = () => ({
  canRequest: !solicitudes.some((r) => r.status === 'pending'), reason: solicitudes.some((r) => r.status === 'pending') ? 'Ya tienes una solicitud en revisión.' : null,
  minAmount: 1, maxAmount: 500, maxTerm: 9, interestRate: 2, paymentDay: 12, firstPeriod: '2027-04', cycleYear: 2027,
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: SOCIA.id, role: 'user', sid: 'demo-sid', exp: Math.floor(Date.now() / 1000) + 30 * 86400 })}.firma-simulada`;

http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const url = (req.url || '').split('?')[0];
    const body = (() => { try { return JSON.parse(raw || '{}'); } catch { return {}; } })();
    console.log(req.method, url);
    if (url.startsWith('/auth/recover-request')) return send(res, 201, { success: true, message: 'Código enviado', phoneHint: '47', activation: true });
    if (url.startsWith('/auth/recover-verify')) return send(res, 201, { success: true, message: 'Contraseña actualizada' });
    if (url.startsWith('/auth/register')) { verified = false; return send(res, 201, { success: true, userId: 'demo' }); }
    if (url.startsWith('/auth/check-status')) { statusPolls++; return send(res, 200, { found: true, whatsapp_verified: verified }); }
    if (url.startsWith('/auth/login')) {
      if (String(body.identifier || '') === '1700000027') return send(res, 201, { success: true, role: 'user', token: TOKEN, user: SOCIA });
      return send(res, 400, { message: 'Tu cuenta necesita activarse.', code: 'ACTIVATION_REQUIRED', statusCode: 400 });
    }
    if (url === '/auth/session') return send(res, 200, { active: true, role: 'user', sub: SOCIA.id });
    if (url === '/auth/logout') return send(res, 201, { success: true });
    if (url === '/time') return send(res, 200, { isSimulated: true, systemTime: HOY.toISOString(), realTime: new Date().toISOString(), offset: HOY.getTime() - Date.now() });
    if (url === `/groups/user/${SOCIA.id}`) return send(res, 200, [{ id: GRUPO.id, slug: GRUPO.slug, name: GRUPO.name, icon: GRUPO.icon, created_at: GRUPO.created_at, member_count: GRUPO.member_count }]);
    if (url === `/groups/${GRUPO.slug}/member-view` || url === `/groups/${GRUPO.id}/member-view`) return send(res, 200, { ...GRUPO, members: MIEMBROS });
    if (url === `/charges/user/${SOCIA.id}/group/${GRUPO.id}`) return send(res, 200, CARGOS);
    if (url === `/loans/user/${SOCIA.id}/group/${GRUPO.id}`) return send(res, 200, []);
    if (url === `/loan-requests/mine/group/${GRUPO.slug}`) return send(res, 200, { groupId: GRUPO.id, requests: solicitudes, eligibility: elegibilidad() });
    if (url === '/loan-requests' && req.method === 'POST') {
      const r = { id: 'lr-' + (solicitudes.length + 1), amount: Number(body.amount), term_months: Number(body.termMonths), interest_rate: 2, reason: body.reason || null, status: 'pending',
        approved_amount: null, approved_term_months: null, resolution_note: null, resolved_at: null, loan_id: null, created_at: HOY.toISOString() };
      solicitudes = [r, ...solicitudes];
      return send(res, 201, r);
    }
    const cancel = url.match(/^\/loan-requests\/([^/]+)\/cancel$/);
    if (cancel) { solicitudes = solicitudes.map((r) => (r.id === cancel[1] ? { ...r, status: 'cancelled', resolved_at: HOY.toISOString() } : r)); return send(res, 201, { success: true }); }
    if (url.startsWith('/__reset')) { solicitudes = []; verified = false; return send(res, 200, { ok: true }); }
    if (url.startsWith('/__verify')) { verified = true; return send(res, 200, { ok: true }); }
    if (url.startsWith('/health')) return send(res, 200, { status: 'ok' });
    send(res, 404, { message: 'no simulado' });
  });
}).listen(3999, () => console.log('mock backend :3999'));
