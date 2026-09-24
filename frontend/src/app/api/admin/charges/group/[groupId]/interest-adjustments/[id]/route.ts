import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(_: Request, context: { params: Promise<{ groupId: string; id: string }> }) {
    const { groupId, id } = await context.params;
    return proxyToBackend(`/charges/group/${groupId}/interest-adjustments/${id}`, { method: 'DELETE' });
}
