import { Module } from '@nestjs/common';
import { CapitalBooksService } from './capital-books.service';

// Núcleo sin dependencias (solo DatabaseService, que es global): lo importan préstamos,
// actividades y cargos para financiar y validar con las bolsas sin crear ciclos de módulos.
@Module({
    providers: [CapitalBooksService],
    exports: [CapitalBooksService],
})
export class CapitalModule { }
