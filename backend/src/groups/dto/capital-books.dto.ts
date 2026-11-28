import { IsBoolean } from 'class-validator';

/** Activar o apagar las bolsas de capital de un grupo (solo antes de su primer movimiento). */
export class SetCapitalBooksDto {
    @IsBoolean()
    enabled: boolean;
}
