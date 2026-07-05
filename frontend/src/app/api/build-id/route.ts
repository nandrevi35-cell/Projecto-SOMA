import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';

// Expone el BUILD_ID del build de Next.js actualmente corriendo. El cliente lo compara
// periódicamente contra el que cargó al abrir la página: si cambió, hubo un deploy nuevo
// mientras la pestaña estaba abierta y le avisamos al usuario para que recargue.
export async function GET() {
    try {
        const buildId = (await readFile(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf-8')).trim();
        return NextResponse.json({ buildId }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
        return NextResponse.json({ buildId: null }, { headers: { 'Cache-Control': 'no-store' } });
    }
}
