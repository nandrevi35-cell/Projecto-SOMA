import { IsArray, IsOptional, IsString, IsUUID } from 'class-validator';

export class PreviewCloseoutDto {
    @IsUUID()
    groupId: string;

    @IsUUID()
    userId: string;

    // Mes de cierre en formato YYYY-MM (por defecto, el mes actual, pero el admin
    // puede simular con otro mes -- ver TimeService/reloj simulado).
    @IsString()
    closeoutMonth: string;

    // Miembros del grupo cuyo ahorro (fee/agasajo pagado) se pone a disposición del
    // cierre de ESTE socio -- no solo jefe/dependientes ya vinculados, cualquiera que
    // el admin elija (decisión de producto: "vincular a cualquier miembro").
    @IsOptional()
    @IsArray()
    @IsUUID('4', { each: true })
    linkedUserIds?: string[];
}

export class ApplyCloseoutDto extends PreviewCloseoutDto {
    // IDs de los cargos de deuda que el admin decidió saldar con el ahorro disponible,
    // EN EL ORDEN en que deben cubrirse (respeta la selección del admin, no reordena
    // por fecha de vencimiento). NO son todos UUID reales -- el capital consolidado
    // (buildStatement en closeout.service.ts) usa el id sintético "consolidated-<loanId>"
    // porque ese cargo todavía no existe en el momento del preview, así que este campo
    // debe validarse como string simple, no como UUID.
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    settleChargeIds?: string[];
}

export class ReverseCloseoutDto {
    @IsOptional()
    @IsString()
    reason?: string;
}
