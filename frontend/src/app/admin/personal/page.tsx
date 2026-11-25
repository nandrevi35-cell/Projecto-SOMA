'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Search, UserRound, Wallet } from 'lucide-react';
import AdminSidebar from '@/components/admin/Sidebar';
import SomaSelect from '@/components/ui/SomaSelect';
import { formatMemberName } from '@/lib/memberName';

type User = { id: string; first_name: string; last_name: string; second_last_name?: string; telefono?: string };
type Profile = User & { opening_balance: string; opening_balance_date: string; balance: string };
const money = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const ecuadorToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export default function PersonalManagementPage() {
    const [collapsed, setCollapsed] = useState(false);
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [search, setSearch] = useState('');
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState('');
    const [openingBalance, setOpeningBalance] = useState('0');
    const [openingDate, setOpeningDate] = useState(ecuadorToday());
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const load = async () => {
        const [profilesRes, usersRes] = await Promise.all([fetch('/api/admin/personal'), fetch('/api/admin/users')]);
        if (profilesRes.ok) setProfiles(await profilesRes.json());
        if (usersRes.ok) setUsers(await usersRes.json());
    };
    useEffect(() => { load(); }, []);
    const enabled = new Set(profiles.map(p => p.id));
    const available = users.filter(u => !enabled.has(u.id)).sort((a, b) => formatMemberName(a).localeCompare(formatMemberName(b), 'es'));
    const filtered = useMemo(() => profiles.filter(p => formatMemberName(p).toLowerCase().includes(search.toLowerCase())).sort((a, b) => formatMemberName(a).localeCompare(formatMemberName(b), 'es')), [profiles, search]);

    const enable = async (event: FormEvent) => {
        event.preventDefault(); setError('');
        if (!selected) { setError('Selecciona una persona.'); return; }
        setSaving(true);
        const res = await fetch(`/api/admin/personal/${selected}/profile`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ openingBalance: Number(openingBalance), openingBalanceDate: openingDate }) });
        setSaving(false);
        if (!res.ok) { const body = await res.json().catch(() => ({})); setError(body.message || 'No se pudo habilitar la gestión.'); return; }
        setOpen(false); setSuccess('Gestión personal habilitada correctamente.'); await load();
    };

    return <div className="min-h-screen bg-[#f8fafc] flex font-sans">
        <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} />
        <main data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
            <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">
                <div className="mb-8 flex flex-wrap gap-4 items-end justify-between">
                    <div><h1 className="text-3xl font-bold text-slate-800">Gestión personal</h1><p className="mt-1 text-slate-500">Registra y consulta la economía individual de cada usuario.</p></div>
                    <button onClick={() => setOpen(true)} className="flex gap-2 items-center bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 rounded-xl font-bold shadow-lg"><Plus className="w-5 h-5" />Habilitar gestión</button>
                </div>
                <div className="relative mb-6 max-w-md"><Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar persona" className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 outline-none focus:ring-2 focus:ring-emerald-500" /></div>
                {success && <div className="mb-5 max-w-md rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{success}</div>}
                {filtered.length ? <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">{filtered.map(p => <Link href={`/admin/personal/${p.id}`} key={p.id} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition-shadow">
                    <div className="flex justify-between"><div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">{p.first_name[0]}{p.last_name?.[0]}</div><ArrowRight className="w-5 h-5 text-emerald-600" /></div>
                    <h2 className="mt-4 text-lg font-bold text-slate-800 capitalize">{formatMemberName(p).toLowerCase()}</h2><p className="text-sm text-slate-500">Saldo registrado</p><p className="text-2xl font-bold text-slate-900 mt-1">{money.format(Number(p.balance))}</p>
                </Link>)}</div> : <div className="bg-white border border-slate-200 rounded-2xl py-20 text-center"><Wallet className="w-10 h-10 text-slate-300 mx-auto mb-3" /><h2 className="font-bold text-slate-800">No hay gestiones personales activas</h2><p className="text-slate-500 text-sm mt-1">Habilita la primera desde los usuarios existentes de SOMA.</p></div>}
            </div>
        </main>
        {open && <div className="soma-sheet fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"><form onSubmit={enable} className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md"><h2 className="font-bold text-xl text-slate-800">Habilitar gestión personal</h2><p className="text-sm text-slate-500 mt-1">Se creará un perfil ligado al usuario existente.</p>
            <div className="mt-5"><SomaSelect label="Persona" value={selected} onChange={setSelected} options={[{ value: '', label: 'Seleccionar usuario' }, ...available.map(u => ({ value: u.id, label: formatMemberName(u) }))]} /></div>
            <div className="grid grid-cols-2 gap-3 mt-4"><label className="text-sm font-medium text-slate-700">Saldo inicial<input type="number" step="0.01" value={openingBalance} onChange={e => setOpeningBalance(e.target.value)} className="mt-1 w-full border rounded-xl p-2.5" /></label><label className="text-sm font-medium text-slate-700">Fecha inicial<input required type="date" value={openingDate} onChange={e => setOpeningDate(e.target.value)} className="mt-1 w-full border rounded-xl p-2.5" /></label></div>
            {error && <p className="text-sm text-red-600 mt-3">{error}</p>}<div className="flex justify-end gap-3 mt-6"><button type="button" onClick={() => setOpen(false)} className="px-4 py-2 font-medium text-slate-600">Cancelar</button><button disabled={saving} className="px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold">{saving ? 'Guardando...' : 'Habilitar'}</button></div>
        </form></div>}
    </div>;
}
