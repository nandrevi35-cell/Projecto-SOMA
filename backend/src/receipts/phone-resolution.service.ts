import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';

export interface DependentMatch {
    userId: string;
    firstName: string;
}

export interface PhoneMatch {
    userId: string;
    groupId: string;
    firstName: string;
    lastName: string;
    familyHeadId: string | null;
    // Otros miembros del mismo grupo cuyo family_head_id es este usuario -- sus cargos
    // podrían también estar cubiertos por este comprobante (decisión de asignación,
    // no de esta fase: acá solo se informa quién más podría estar involucrado).
    dependentUserIds: string[];
    // Igual que dependentUserIds pero con el nombre -- lo necesita quien quiera cruzar
    // el texto del comprobante (caption/mensaje posterior) contra los nombres de los
    // dependientes, ver dependent-mention.ts.
    dependents: DependentMatch[];
}

// Inverso de WhatsAppService.formatNumber: los números en users.telefono se guardan en
// formato local ecuatoriano (09XXXXXXXX, 10 dígitos), pero el remitente de un mensaje de
// WhatsApp llega en formato internacional (593XXXXXXXXX, vía el JID de Evolution API).
export function toLocalEcuadorPhone(rawPhone: string): string {
    let clean = (rawPhone || '').replace(/\D/g, '');
    if (clean.startsWith('593') && clean.length === 12) {
        clean = '0' + clean.substring(3);
    }
    return clean;
}

@Injectable()
export class PhoneResolutionService {
    constructor(private readonly db: DatabaseService) { }

    async findByPhone(rawPhone: string): Promise<PhoneMatch[]> {
        const localPhone = toLocalEcuadorPhone(rawPhone);
        if (!localPhone) return [];

        const members = await this.db.query(
            `SELECT gm.group_id, gm.user_id, gm.family_head_id, u.first_name, u.second_name
             FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             WHERE u.telefono = $1`,
            [localPhone],
        );

        const matches: PhoneMatch[] = [];
        for (const row of members.rows) {
            const dependentsRes = await this.db.query(
                `SELECT gm.user_id, u.first_name
                 FROM group_members gm
                 JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND gm.family_head_id = $2`,
                [row.group_id, row.user_id],
            );
            const dependents: DependentMatch[] = dependentsRes.rows.map((d: any) => ({ userId: d.user_id, firstName: d.first_name }));

            matches.push({
                userId: row.user_id,
                groupId: row.group_id,
                firstName: row.first_name,
                lastName: row.second_name,
                familyHeadId: row.family_head_id,
                dependentUserIds: dependents.map((d) => d.userId),
                dependents,
            });
        }

        return matches;
    }
}
