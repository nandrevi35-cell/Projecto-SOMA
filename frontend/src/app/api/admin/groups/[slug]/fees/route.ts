import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;

    try {
        const body = await req.json();
        const { memberIds, months, groupConfig } = body;

        // Get group ID and LATEST groupConfig from slug to avoid stale frontend data
        const groupRes = await backendFetch(`/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();
        const groupId = group.id;

        // PRIORITY FIX: Trust the Frontend's config first.
        // If the user sends a config in the request, they expect THAT config to be used for generation.
        // We only fallback to DB config if the frontend sent nothing key-wise.
        const hasFrontendConfig = groupConfig && Object.keys(groupConfig).length > 0;
        const activeConfig = hasFrontendConfig ? groupConfig : (group.modules_config || {});

        // Freno de suspensión: un socio suspendido no debe recibir cuotas nuevas
        // aunque el frontend lo haya incluido en memberIds (selección por defecto).
        const suspendedIds = new Set(
            (group.members || []).filter((m: any) => m.status === 'suspended').map((m: any) => m.id)
        );
        const activeMemberIds = memberIds.filter((id: string) => !suspendedIds.has(id));

        const fees = [];

        for (const memberId of activeMemberIds) {
            for (const month of months) {
                const [year, monthNum] = month.split('-').map(Number);

                // 1. Regular Fee (Aporte)
                if (activeConfig.fees?.enabled) {
                    const paymentDay = parseInt(activeConfig.fees.paymentDayOfMonth) || 15;
                    const dueDate = new Date(year, monthNum - 1, paymentDay);
                    dueDate.setHours(23, 59, 59, 999); // Set to End of Day to ensure the whole day is valid

                    fees.push({
                        group_id: groupId,
                        user_id: memberId,
                        type: 'fee',
                        amount: parseFloat(activeConfig.fees.amount) || 0,
                        due_date: dueDate.toISOString(),
                        period: month,
                        status: 'pending'
                    });
                }

                // 2. Agasajo (Annual Gift)
                // Logic: Generate ONLY ONCE in the FIRST month (January) of the year/cycle
                // The plazoMeses determines the DUE DATE (not how many months to generate)
                if (activeConfig.agasajo?.enabled) {
                    const totalAmount = parseFloat(activeConfig.agasajo.amount) || 0;
                    const plazoMeses = parseInt(activeConfig.agasajo.months) || 1;

                    // ONLY generate Agasajo in the FIRST month (January = month 1)
                    if (monthNum === 1) {
                        // Due Date Logic:
                        // "Si doy dos plazos, vence al segundo mes el día 15"
                        // e.g. plazoMeses=2 -> due Feb 15. plazoMeses=3 -> due Mar 15.
                        const paymentDay = parseInt(activeConfig.fees?.paymentDayOfMonth) || 15;
                        const dueDate = new Date(year, plazoMeses - 1, paymentDay);
                        dueDate.setHours(23, 59, 59, 999);

                        fees.push({
                            group_id: groupId,
                            user_id: memberId,
                            type: 'agasajo',
                            amount: totalAmount > 0 ? totalAmount : 0,
                            due_date: dueDate.toISOString(),
                            period: month, // period = "2026-01" (January)
                            status: 'pending'
                        });
                    }
                }

                // 3. Admin Fee (Pago Administrativo)
                if (activeConfig.adminFee?.enabled) {
                    const amount = parseFloat(activeConfig.adminFee.amount) || 0;
                    const paymentDay = parseInt(activeConfig.adminFee.paymentDayOfMonth) || 15;
                    const dueDate = new Date(year, monthNum - 1, paymentDay);
                    dueDate.setHours(23, 59, 59, 999); // Set to End of Day to ensure the whole day is valid
                    fees.push({
                        group_id: groupId,
                        user_id: memberId,
                        type: 'adminFee',
                        amount: amount,
                        due_date: dueDate.toISOString(),
                        period: month,
                        status: 'pending'
                    });
                }

                // 4. Loan Interest (Préstamos)
                // Logic: Find active loans for this member and generate interest charge for the period
                const activeLoans = await backendFetch(`/loans/group/${groupId}`, { cache: 'no-store' }).then(r => r.json());
                const memberLoans = activeLoans.filter((l: any) => l.user_id === memberId && (l.status === 'active' || l.status === 'approved'));

                for (const loan of memberLoans) {
                    const interestAmount = (Number(loan.amount) * (Number(loan.interest_rate) / 100));
                    const paymentDay = parseInt(activeConfig.fees?.paymentDayOfMonth) || 15;
                    const dueDate = new Date(year, monthNum - 1, paymentDay);
                    dueDate.setHours(23, 59, 59, 999);

                    fees.push({
                        group_id: groupId,
                        user_id: memberId,
                        type: 'loan_payment',
                        amount: interestAmount,
                        due_date: dueDate.toISOString(),
                        period: month,
                        status: 'pending',
                        notes: `Interés Préstamo #${loan.id.split('-')[0]}`
                    });
                }
            }
        }

        // Send to backend to create fees
        const res = await backendFetch('/charges/bulk', {
            method: 'POST',
            body: JSON.stringify({ charges: fees }),
        });

        if (!res.ok) {
            const error = await res.json();
            return NextResponse.json({ error: error.message || 'Error creating fees' }, { status: res.status });
        }

        const data = await res.json();
        return NextResponse.json({
            success: true,
            message: `${fees.length} cargos generados exitosamente`,
            count: fees.length,
            data
        });

    } catch (error) {
        console.error('Error generating fees:', error);
        return NextResponse.json({ error: 'Error generating fees' }, { status: 500 });
    }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;

    try {
        // Get group ID from slug
        const groupRes = await backendFetch(`/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();

        // Get fees for this group
        const res = await backendFetch(`/charges/group/${group.id}`, { cache: 'no-store' });

        if (!res.ok) {
            return NextResponse.json({ fees: [] });
        }

        const data = await res.json();
        return NextResponse.json({ fees: data });

    } catch (error) {
        console.error('Error fetching fees:', error);
        return NextResponse.json({ error: 'Error fetching fees' }, { status: 500 });
    }
}
