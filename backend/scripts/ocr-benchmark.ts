/**
 * Banco de pruebas del OCR de comprobantes (docs/ocr-banco-de-pruebas.md).
 *
 * Vuelve a leer las IMÁGENES reales con el mismo OcrService de producción, las pasa por el
 * parser y mide, contra lo que quedó registrado en `vouchers`:
 *   - qué campos salen (monto, N.º de transacción, fecha, banco, cuenta destino);
 *   - si coinciden con lo registrado;
 *   - si el comprobante pasaría las compuertas del OCR para registrarse solo: monto
 *     confirmado por dos lecturas, N.º de transacción, fecha y cuenta destino verificada.
 *   - y lo más grave: un monto MAL leído que igual quedó confirmado (tiene que ser 0).
 *
 * Uso (lo arma scripts/ocr-benchmark.sh, que exporta el manifiesto y copia las imágenes):
 *   npx ts-node -T -O '{"module":"commonjs","moduleResolution":"node"}' scripts/ocr-benchmark.ts \
 *     <manifiesto.json> <grupos.json> <salida-dir> [--variant=<nombre>] [--limit=N]
 *
 * La salida NO trae nombres ni montos: solo ids de comprobante, campos y conteos. Así se
 * puede pegar en un PR o en un chat sin exponer datos de los socios.
 */
import * as fs from 'fs';
import * as path from 'path';
import { amountConfirmedByOcr, OcrService } from '../src/charges/ocr.service';
import { parseReceiptText, classifyReceipt } from '../src/charges/receipt-parser';
import { matchesDestinationAccount } from '../src/receipts/auto-apply.service';
import { detectNotAReceipt } from '../src/receipts/not-a-receipt';

interface ManifestRow {
    id: string;
    file: string;
    group: string | null;
    reg: boolean;
    dismissed: string | null;
    amount: string | number | null;
    tx: string | null;
    date: string | null;
    bank: string | null;
}

type GroupReceipts = Record<string, { destinationAccount?: string; destinationName?: string } | null>;

interface Result {
    id: string;
    registered: boolean;
    kind: 'payment' | 'not_payment';
    receiptType: string;
    notAReceipt: boolean;
    fields: { amount: boolean; amountConfirmed: boolean; tx: boolean; date: boolean; bank: boolean; destination: boolean; destinationVerified: boolean };
    matches: { amount: boolean | null; tx: boolean | null; date: boolean | null };
    ocrGatesPass: boolean;
    ms: number;
}

const args = process.argv.slice(2);
const [manifestPath, groupsPath, outDir] = args.filter((a) => !a.startsWith('--'));
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const limit = Number(option('limit') || 0);
const variant = option('variant') || 'produccion';

async function main() {
    if (!manifestPath || !groupsPath || !outDir) {
        console.error('Uso: ocr-benchmark.ts <manifiesto.json> <grupos.json> <salida-dir> [--variant=x] [--limit=N]');
        process.exit(2);
    }
    const rows: ManifestRow[] = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const groups: GroupReceipts = JSON.parse(fs.readFileSync(groupsPath, 'utf8')) || {};
    const ocr = new OcrService();
    const selected = limit > 0 ? rows.slice(0, limit) : rows;
    const results: Result[] = [];
    fs.mkdirSync(outDir, { recursive: true });
    const textsPath = path.join(outDir, `textos-${variant}.json`);
    const texts: Record<string, string> = {};

    for (const [index, row] of selected.entries()) {
        const started = Date.now();
        let text = '';
        let amountCheck: number | null = null;
        try {
            ({ text, amountCheck } = await ocr.extractReceipt(row.file));
        } catch {
            text = '';
        }
        texts[row.id] = text;
        const parsed = parseReceiptText(text);
        const classification = classifyReceipt(text, parsed);
        const notAReceipt = !!detectNotAReceipt(text, parsed);
        const config = (row.group && groups[row.group]) || null;
        const expectedAccount = String(config?.destinationAccount ?? '').replace(/\s|-/g, '');
        const destinationVerified = !!expectedAccount && matchesDestinationAccount(parsed.destinationAccount, expectedAccount, {
            bankName: parsed.bankName, destinationName: parsed.destinationName, expectedName: config?.destinationName,
        });
        const truthAmount = row.amount == null ? null : Number(row.amount);
        const result: Result = {
            id: row.id,
            registered: row.reg,
            kind: row.reg ? 'payment' : 'not_payment',
            receiptType: classification.receiptType,
            notAReceipt,
            fields: {
                amount: parsed.amount !== undefined,
                amountConfirmed: amountConfirmedByOcr(parsed.amount, amountCheck),
                tx: !!parsed.transactionId,
                date: !!parsed.date,
                bank: !!parsed.bankName,
                destination: !!parsed.destinationAccount,
                destinationVerified,
            },
            matches: {
                amount: truthAmount == null ? null : parsed.amount !== undefined && Math.abs(parsed.amount - truthAmount) < 0.005,
                tx: row.tx ? parsed.transactionId === row.tx : null,
                date: row.date ? parsed.date === String(row.date).slice(0, 10) : null,
            },
            ocrGatesPass: amountConfirmedByOcr(parsed.amount, amountCheck) && !!parsed.transactionId && !!parsed.date && destinationVerified,
            ms: Date.now() - started,
        };
        results.push(result);
        process.stderr.write(`\r${index + 1}/${selected.length}`);
    }
    process.stderr.write('\n');

    const payments = results.filter((r) => r.registered);
    const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : '-');
    const count = (list: Result[], fn: (r: Result) => boolean) => list.filter(fn).length;
    const withTruth = (key: keyof Result['matches']) => payments.filter((r) => r.matches[key] !== null);
    const summary = {
        variante: variant,
        comprobantes: results.length,
        pagosRegistrados: payments.length,
        segundosPorImagen: Number((results.reduce((s, r) => s + r.ms, 0) / Math.max(1, results.length) / 1000).toFixed(1)),
        pasanCompuertasOCR: `${count(payments, (r) => r.ocrGatesPass)} de ${payments.length} (${pct(count(payments, (r) => r.ocrGatesPass), payments.length)})`,
        campoLeido: {
            monto: pct(count(payments, (r) => r.fields.amount), payments.length),
            montoConfirmadoPorDosLecturas: pct(count(payments, (r) => r.fields.amountConfirmed), payments.length),
            transaccion: pct(count(payments, (r) => r.fields.tx), payments.length),
            fecha: pct(count(payments, (r) => r.fields.date), payments.length),
            banco: pct(count(payments, (r) => r.fields.bank), payments.length),
            cuentaDestino: pct(count(payments, (r) => r.fields.destination), payments.length),
            cuentaDestinoVerificada: pct(count(payments, (r) => r.fields.destinationVerified), payments.length),
        },
        coincideConLoRegistrado: {
            monto: `${count(withTruth('amount'), (r) => !!r.matches.amount)} de ${withTruth('amount').length}`,
            transaccion: `${count(withTruth('tx'), (r) => !!r.matches.tx)} de ${withTruth('tx').length}`,
            fecha: `${count(withTruth('date'), (r) => !!r.matches.date)} de ${withTruth('date').length}`,
        },
        // Lo más grave: un monto mal leído que igual pasó las dos lecturas. Tiene que ser 0.
        montoMalLeidoPeroConfirmado: count(payments, (r) => r.fields.amountConfirmed && r.matches.amount === false),
        // Un pago real marcado como «no es comprobante» sería grave: se descartaría solo.
        pagosMarcadosComoNoComprobante: count(payments, (r) => r.notAReceipt),
    };
    const failures = payments
        .filter((r) => !r.ocrGatesPass || r.matches.amount === false || r.matches.tx === false)
        .map((r) => ({
            id: r.id,
            tipo: r.receiptType,
            falta: Object.entries(r.fields).filter(([, ok]) => !ok).map(([k]) => k),
            distinto: Object.entries(r.matches).filter(([, ok]) => ok === false).map(([k]) => k),
        }));
    fs.writeFileSync(path.join(outDir, `resumen-${variant}.json`), JSON.stringify({ summary, failures }, null, 2));
    fs.writeFileSync(path.join(outDir, `detalle-${variant}.json`), JSON.stringify(results, null, 2));
    fs.writeFileSync(textsPath, JSON.stringify(texts));
    console.log(JSON.stringify(summary, null, 2));
    console.log(`Fallas: ${failures.length} (detalle en ${path.join(outDir, `resumen-${variant}.json`)})`);
}

void main();
