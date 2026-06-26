import { IsArray, IsUUID } from 'class-validator';

export class BulkIdsDto {
    @IsArray()
    @IsUUID('all', { each: true })
    ids: string[];
}
