'use client';

import { useMemo } from 'react';
import { NODE_H, NODE_W, layoutFamilyTree, type TreePerson } from '@/lib/familyTree';
import type { Relationship } from '@/lib/families';

const FOREST = '#1E4D2B';
const GOLD = '#C9A24A';
const MUTED = '#8A968E';

/**
 * Dibujo de una familia por generaciones. Líneas:
 * - verde desde el centro de la pareja: hijos de los dos;
 * - dorada desde una sola persona: hijos solo de ella (medio hermanos de los de la pareja);
 * - punteada: padrastro/madrastra, o hermanos sin padres registrados.
 */
export default function FamilyTree({ memberIds, relationships, people, onSelect }: {
    memberIds: string[];
    relationships: Relationship[];
    people: Map<string, TreePerson>;
    onSelect: (id: string) => void;
}) {
    const tree = useMemo(() => layoutFamilyTree(memberIds, relationships, people), [memberIds, relationships, people]);
    const node = (id: string) => tree.nodes.get(id)!;
    const cx = (id: string) => node(id).x + NODE_W / 2;
    const isPartner = (a: string, b: string) => tree.partners.some(([p, q]) => (p === a && q === b) || (p === b && q === a));

    const paths: Array<{ d: string; color: string; dashed?: boolean; key: string }> = [];
    tree.partners.forEach(([a, b]) => {
        const [l, r] = node(a).x < node(b).x ? [a, b] : [b, a];
        const y = node(l).y + NODE_H / 2;
        paths.push({ key: `p-${a}-${b}`, d: `M ${node(l).x + NODE_W} ${y} H ${node(r).x}`, color: FOREST });
    });
    // Varias líneas de hijos en la misma fila: cada una a su altura para que no se confundan.
    const busIndex = new Map<number, number>();
    tree.childGroups.forEach((g) => {
        const placed = g.parents.filter((p) => tree.nodes.has(p));
        if (!placed.length || !g.children.length) return;
        const couple = placed.length >= 2 && isPartner(placed[0], placed[1]) && Math.abs(node(placed[0]).y - node(placed[1]).y) < 1;
        const childTop = node(g.children[0]).y;
        const row = Math.round(childTop);
        const index = busIndex.get(row) ?? 0;
        busIndex.set(row, index + 1);
        const busY = childTop - 26 - index * 12;
        const color = couple || placed.length >= 2 ? FOREST : GOLD;
        let ox: number, oy: number;
        if (couple) {
            ox = (cx(placed[0]) + cx(placed[1])) / 2;
            oy = node(placed[0]).y + NODE_H / 2;
        } else {
            ox = placed.reduce((s, p) => s + cx(p), 0) / placed.length;
            oy = Math.max(...placed.map((p) => node(p).y)) + NODE_H;
        }
        const xs = [...g.children.map(cx), ox];
        let d = `M ${ox} ${oy} V ${busY} M ${Math.min(...xs)} ${busY} H ${Math.max(...xs)}`;
        for (const c of g.children) d += ` M ${cx(c)} ${busY} V ${node(c).y}`;
        paths.push({ key: `c-${g.parents.join('-')}`, d, color });
    });
    tree.stepLinks.forEach(([p, c]) => {
        if (!tree.nodes.has(p) || !tree.nodes.has(c)) return;
        const y1 = node(p).y + NODE_H, y2 = node(c).y, mid = (y1 + y2) / 2 + 8;
        paths.push({ key: `s-${p}-${c}`, d: `M ${cx(p)} ${y1} V ${mid} H ${cx(c)} V ${y2}`, color: MUTED, dashed: true });
    });
    tree.siblingLinks.forEach(({ a, b, half }) => {
        const top = Math.min(node(a).y, node(b).y) - 14;
        paths.push({ key: `h-${a}-${b}`, d: `M ${cx(a)} ${node(a).y} V ${top} H ${cx(b)} V ${node(b).y}`, color: half ? GOLD : MUTED, dashed: true });
    });

    return (
        <div className="overflow-x-auto overscroll-x-contain rounded-2xl bg-[#F6F7F4] p-2">
            <div className="relative mx-auto" style={{ width: tree.width, height: tree.height }}>
                <svg className="absolute inset-0" width={tree.width} height={tree.height} aria-hidden="true">
                    {paths.map((p) => <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth={2.5} strokeLinecap="round" strokeDasharray={p.dashed ? '5 5' : undefined} />)}
                </svg>
                {[...tree.nodes.values()].map((n) => {
                    const person = people.get(n.id);
                    return (
                        <button key={n.id} type="button" onClick={() => onSelect(n.id)}
                            className="absolute flex flex-col justify-center rounded-2xl bg-white px-3 text-left shadow-[0_1px_0_rgba(19,37,26,0.06),0_6px_16px_-10px_rgba(19,37,26,0.35)] ring-1 ring-[#DDE5DF] transition hover:ring-2 hover:ring-[#1E4D2B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E4D2B]"
                            style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}>
                            <span className="truncate text-sm font-extrabold capitalize text-[#13251A]">{(person?.firstName || '').toLowerCase()}</span>
                            <span className="truncate text-xs capitalize text-[#4B5A50]">{(person?.lastName || '').toLowerCase()}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
