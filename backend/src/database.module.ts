import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';

// Un único DatabaseService (y por lo tanto un solo pg.Pool) para toda la app. Antes cada
// módulo lo listaba en sus `providers`, así que Nest creaba una instancia por módulo y
// cada una abría su propio pool -- se veían 6+ "Conectado a PostgreSQL" en el arranque.
// Al ser @Global, cualquier módulo lo inyecta sin importarlo ni re-proveerlo.
@Global()
@Module({
    providers: [DatabaseService],
    exports: [DatabaseService],
})
export class DatabaseModule { }
