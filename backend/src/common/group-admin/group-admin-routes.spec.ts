import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { GROUP_ADMIN_KEY, GroupAdminRule } from './group-admin.decorator';

/**
 * Inventario de lo que el administrador de un grupo puede usar (docs/admin-de-grupo.md).
 * Abrir o cerrar una ruta para él obliga a cambiar esta lista a conciencia: el usuario
 * decidió que NO configura, NO crea ni borra valores del año, NO mueve el reloj, NO envía
 * WhatsApp a mano y NO gestiona socios.
 */
const EXPECTED: string[] = [
    'read GET /capital/activities/:activityId/fundings',
    'read GET /capital/group/:groupId',
    'read GET /capital/group/:groupId/funding-preview',
    'read GET /capital/loans/:loanId/fundings',
    'read GET /charges/:id/vouchers',
    'read GET /charges/group/:groupId',
    'read GET /charges/group/:groupId/admin-fee-payouts',
    'read GET /charges/group/:groupId/cash-statement/:year',
    'read GET /charges/group/:groupId/closeout/:year',
    'read GET /charges/group/:groupId/closeout/:year/fund/charges/:userId',
    'read GET /charges/group/:groupId/closeout/:year/payouts/:payoutId/proof',
    'read GET /charges/group/:groupId/collections/:month',
    'read GET /charges/group/:groupId/distribution/:year',
    'read GET /charges/group/:groupId/failed-months',
    'read GET /charges/group/:groupId/global-collections',
    'read GET /charges/group/:groupId/interest-adjustments',
    'read GET /charges/group/:groupId/member/:userId/actions',
    'read GET /charges/group/:groupId/member/:userId/report',
    'read GET /charges/group/:groupId/metrics/:month',
    'read GET /charges/group/:groupId/pay-with-savings/status',
    'read GET /charges/group/:groupId/soma-fines',
    'read GET /charges/group/:groupId/vouchers',
    'read GET /events/group/:groupId',
    'read GET /extra-activities/:id/external-sales',
    'read GET /extra-activities/group/:groupId',
    'read GET /extra-savings/group/:groupId/deposits',
    'read GET /extra-savings/group/:groupId/settings',
    'read GET /extra-savings/group/:groupId/withdrawals',
    'read GET /groups/:groupId/notifications/automation',
    'read GET /groups/:groupId/notifications/catalog-preview',
    'read GET /groups/:groupId/notifications/logs',
    'read GET /groups/:groupId/notifications/queue-size',
    'read GET /groups/:id',
    'read GET /groups/:id/annual-policy',
    'read GET /groups/:id/birthdays',
    'read GET /groups/:id/config-history',
    'read GET /groups/:id/fees',
    'read GET /groups/:id/group-chat-messages',
    'read GET /groups/:id/liquidity/movements',
    'read GET /groups/:id/liquidity/savings-sources',
    'read GET /groups/:id/loan-suggestions',
    'read GET /groups/:id/members/:userId/charges',
    'read GET /groups/:id/receipt-automation',
    'read GET /groups/:id/responsibilities',
    'read GET /groups/:id/welcome',
    'read GET /groups/:id/welcome/document',
    'read GET /groups/:id/whatsapp-chat',
    'read GET /loan-requests/group/:groupId',
    'read GET /loan-requests/group/:groupId/history',
    'read GET /loan-suggestions/group/:group',
    'read GET /loans/group/:groupId',
    'read GET /loans/group/:groupId/liquidity',
    'read GET /receipt-review/:intakeId/image',
    'read GET /receipt-review/pending-for-group/:groupId',
    'read GET /receipt-review/pending-for-member/:groupId/:userId',
    'read POST /charges/group/:groupId/closeout/:year/payouts/preview',
    'read POST /groups/:groupId/notifications/automation/preview',
    'write DELETE /charges/:id/revert',
    'write DELETE /charges/group/:groupId/interest-adjustments/:id',
    'write DELETE /charges/group/:groupId/member/:userId/pending-fees',
    'write DELETE /charges/voucher/:id',
    'write DELETE /extra-activities/:id',
    'write DELETE /groups/liquidity/movements/:id',
    'write DELETE /groups/liquidity/savings-payments/:paymentId',
    'write DELETE /loans/:id',
    'write PATCH /charges/group/:groupId/closeout/:year/agasajo',
    'write PATCH /extra-activities/:id',
    'write PATCH /loans/:id/restructure',
    'write PATCH /receipt-review/:intakeId/dismiss',
    'write POST /charges/batch-pay',
    'write POST /charges/group/:groupId/closeout/:year/freeze',
    'write POST /charges/group/:groupId/closeout/:year/fund/debits',
    'write POST /charges/group/:groupId/closeout/:year/payouts',
    'write POST /charges/group/:groupId/closeout/:year/payouts/:payoutId/reverse',
    'write POST /charges/group/:groupId/closeout/:year/proofs',
    'write POST /charges/group/:groupId/interest-adjustments',
    'write POST /charges/group/:groupId/member/:userId/actions/:actionId/undo',
    'write POST /charges/group/:groupId/member/:userId/pay-with-savings',
    'write POST /charges/group/:groupId/member/:userId/settle-savings',
    'write POST /charges/group/:groupId/voluntary-savings',
    'write POST /extra-activities',
    'write POST /extra-activities/:id/external-sales',
    'write POST /extra-activities/:id/external-sales/:saleId/reverse',
    'write POST /extra-savings/group/:groupId/deposits',
    'write POST /extra-savings/group/:groupId/withdrawals/:id/approve',
    'write POST /extra-savings/group/:groupId/withdrawals/:id/cancel',
    'write POST /extra-savings/group/:groupId/withdrawals/:id/deliver',
    'write POST /extra-savings/group/:groupId/withdrawals/:id/reject',
    'write POST /groups/:id/liquidity/movements',
    'write POST /groups/:id/liquidity/movements/pay-many',
    'write POST /groups/:id/liquidity/movements/pay-with-savings',
    'write POST /groups/:id/members/:userId/suspension',
    'write POST /groups/liquidity/movements/:id/pay',
    'write POST /loan-requests/:id/approve',
    'write POST /loan-requests/:id/reject',
    'write POST /loans',
    'write POST /loans/:id/consolidate-capital',
    'write POST /loans/:id/waive-interest',
    'write POST /receipt-review/:intakeId/reprocess',
    'write POST /receipt-review/:intakeId/retry-processing',
    'write PUT /charges/group/:groupId/closeout/:year/coverage',
    'write PUT /charges/group/:groupId/closeout/:year/rewards',
    'write PUT /loans/:id/status',
];

/** Lo que el usuario prohibió expresamente: puede VER la configuración, nunca cambiarla. */
const NEVER_CHANGE: RegExp[] = [
    /\/config\b/, /capital-books/, /annual-policy$/, /receipt-automation$/, /\/settings$/, /\/limit$/,
    /cycle-charges/, /configured-fees/, /^POST \/groups\/:id\/fees$/, /\/period\//, /due-date/, /^POST \/charges\/bulk$/,
    /^DELETE \/charges\/:id$/, /^POST \/time/, /notifications\/send/, /automation\/run/, /retry-notification/,
    /notify/, /send-closure-report/, /suspended-reminder/, /group-admin/, /soma-member/, /extra-account/,
    /family-head/, /notification-mode/, /guarantor/, /^POST \/groups\/:id\/members$/, /^DELETE \/groups\/:id/,
    /^(PUT|DELETE) \/groups\/:id\/(welcome|birthdays|group-chat-messages|whatsapp-chat|loan-suggestions)/,
    /admin-fee-payouts\/(config|run|:payoutId)/,
];

/** Ni siquiera consulta: es de toda la plataforma, no de su grupo. */
const NEVER_READ: RegExp[] = [
    /\/users\b/, /personal/, /admin-channel/, /integrity/, /migrate/, /^GET \/families$/, /^GET \/groups$/,
    /receipt-review\/(pending|health|calibration)$/,
];

function controllerFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return controllerFiles(full);
        return name.endsWith('.controller.ts') ? [full] : [];
    });
}

const join2 = (...parts: string[]) =>
    '/' + parts.flatMap((p) => p.split('/')).filter(Boolean).join('/');

interface Route { line: string; roles: string[] | undefined; rule: GroupAdminRule | undefined }

function routes(): Route[] {
    const out: Route[] = [];
    for (const file of controllerFiles(join(__dirname, '..', '..'))) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(file) as Record<string, unknown>;
        for (const exported of Object.values(mod)) {
            if (typeof exported !== 'function') continue;
            const base = Reflect.getMetadata(PATH_METADATA, exported) as string | undefined;
            if (base === undefined) continue;
            const proto = (exported as { prototype: object }).prototype;
            for (const name of Object.getOwnPropertyNames(proto)) {
                const handler = Reflect.get(proto, name) as object;
                const path = typeof handler === 'function' ? (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) : undefined;
                if (path === undefined || name === 'constructor') continue;
                const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
                out.push({
                    line: `${method} ${join2(base, path)}`,
                    roles: (Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, exported)) as Route['roles'],
                    rule: Reflect.getMetadata(GROUP_ADMIN_KEY, handler) as Route['rule'],
                });
            }
        }
    }
    return out;
}

describe('rutas abiertas al administrador de un grupo', () => {
    const all = routes();
    const open = all.filter((r) => r.rule);

    it('son exactamente las que el usuario permitió', () => {
        expect(open.map((r) => `${r.rule!.access} ${r.line}`).sort()).toEqual([...EXPECTED].sort());
    });

    it('nunca incluyen configuración, valores del año, reloj, envíos a mano ni socios', () => {
        for (const r of open) {
            const patterns = r.line.startsWith('GET ') ? NEVER_READ : [...NEVER_CHANGE, ...NEVER_READ];
            for (const re of patterns) expect({ route: r.line, matches: re.test(r.line) }).toEqual({ route: r.line, matches: false });
        }
    });

    it('solo marcan rutas de admin, y las de consulta no son escrituras', () => {
        for (const r of open) {
            expect({ route: r.line, roles: r.roles }).toEqual({ route: r.line, roles: ['admin'] });
            if (r.line.startsWith('GET ')) expect({ route: r.line, access: r.rule!.access }).toEqual({ route: r.line, access: 'read' });
        }
    });
});
