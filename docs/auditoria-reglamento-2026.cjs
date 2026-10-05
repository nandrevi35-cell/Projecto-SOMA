// Reproduce audited behavior with synthetic data. No DB, network or mutations.
// Run from the repository root: node docs/auditoria-reglamento-2026.cjs
const path = require('node:path');
const assert = require('node:assert/strict');
const backend = path.resolve(__dirname, '../backend');
require(path.join(backend, 'node_modules/ts-node')).register({
  skipProject: true,
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const { calculateInterestDistribution } = require(path.join(
  backend, 'src/charges/interest-distribution-calculator.ts',
));
const {
  calculateFineFromDays, ecuadorEndOfDayUTC, checkOverdue,
} = require(path.join(backend, 'src/notifications/fine-utils.ts'));

function member(userId, feeContributions, interestGenerated, status = 'active') {
  return {
    userId, fullName: `Socio ficticio ${userId}`, status, feeContributions,
    agasajoContributions: 0, interestGenerated, interestPending: 0,
    ahorro: feeContributions,
  };
}
function payouts(result) {
  return Object.fromEntries(result.distribution.map(m => [m.userId, m.payout]));
}
function caseReport(name, participants, fund, observed, regulation) {
  const actual = payouts(calculateInterestDistribution(participants, fund, false));
  assert.deepEqual(actual, observed);
  console.log(JSON.stringify({ case: name, soma: actual, reglamento: regulation }));
}

caseReport('Base igual; todos califican', [
  member('A', 240, 100), member('B', 120, 70), member('C', 240, 130),
], 300, { A: 120, C: 120, B: 60 }, { A: 100, B: 100, C: 100 });
caseReport('Umbral común frente a atribución individual', [
  member('A', 80, 55), member('B', 120, 145),
], 200, { B: 120, A: 80 }, { A: 65, B: 135 });
caseReport('Interés propio sin aportes de ahorro', [
  member('A', 0, 100), member('B', 100, 0),
], 100, { B: 100, A: 0 }, { A: 95, B: 5 });

const suspended = calculateInterestDistribution([
  member('A', 100, 100), member('B', 100, 100, 'suspended'),
], 200, false).distribution.find(m => m.userId === 'B');
assert.equal(suspended.payout, 50);
console.log(JSON.stringify({
  case: 'Suspensión: el cálculo no recibe antigüedad',
  somaPagoB: suspended.payout,
  reglamentoMenosDeSeisMeses: 0,
  nota: 'Hipótesis de antigüedad; no determina la base de activos/suspendidos.',
}));

const settled = calculateInterestDistribution([
  member('A', 100, 100), member('B', 100, 100, 'settled'), member('C', 100, 20),
], 220, false).distribution.find(m => m.userId === 'B');
assert.equal(settled.payout, 96.33);
assert.equal(settled.suspensionWithheld, 0);
console.log(JSON.stringify({
  case: 'Estado settled aún participa en excedentes',
  somaPagoB: settled.payout, somaExtraB: 23,
  reglaRetiro: 'Sin redistribuciones posteriores; condiciones de suspensión.',
}));

const fineConfig = daily => ({
  fineType: 'step_cumulative', fineInitialPercentage: 50,
  fineDailyPercentageStep: daily,
});
const loanActual = [1, 2, 3].map(d => calculateFineFromDays(5, d, fineConfig(2.5)));
const loanRequired = [1, 2, 3].map(d => calculateFineFromDays(5, d, fineConfig(5)));
assert.deepEqual(loanActual, [2.5, 2.625, 2.75]);
assert.deepEqual(loanRequired, [2.5, 2.75, 3]);
console.log(JSON.stringify({
  case: 'Multa préstamo sobre $5 de interés, días 16/17/18',
  configuracionRealSinRedondeo: loanActual, reglamento: loanRequired,
}));
const savings = [1, 2, 3].map(d => calculateFineFromDays(20, d, {
  fineType: 'step_cumulative', fineInitialPercentage: 12.5,
  fineDailyPercentageStep: 2.5,
}));
assert.deepEqual(savings, [2.5, 3, 3.5]);
console.log(JSON.stringify({ case: 'Multa ahorro correcta', dias16a18: savings }));

const deadline = ecuadorEndOfDayUTC(2026, 0, 15);
const charge = { type: 'fee', status: 'pending', due_date: deadline.toISOString() };
assert.equal(deadline.toISOString(), '2026-01-16T04:59:59.999Z');
assert.equal(checkOverdue(charge, deadline), false);
assert.equal(checkOverdue(charge, new Date(deadline.getTime() + 1)), true);
console.log('Frontera día 15/16 de Ecuador verificada. Reproducciones aprobadas.');
