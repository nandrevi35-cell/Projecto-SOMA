import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
export async function POST(request: NextRequest, { params }: { params: Promise<{ userId: string; loanId: string }> }) { const { userId, loanId } = await params; return proxyJsonToBackend(`/personal-management/${userId}/loans/${loanId}/postpone`, 'POST', await request.json()); }
