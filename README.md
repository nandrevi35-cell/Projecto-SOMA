# SOMA

**SOMA** administra cajas de ahorro y crédito comunitarias. Hoy la usan socios reales en [bancasoma.online](https://bancasoma.online).

Cada grupo dura un ciclo de enero a diciembre. Los socios ahorran una cuota mensual, piden préstamos a la caja y, al cierre del año, reciben su ahorro junto con su parte del interés que se generó.

## Qué hace

- **Grupos y socios:** familias, responsables, avales y suspensión de socios sin perder su historial.
- **Cuotas y gestión:** cuota mensual, agasajo, gestión, multas por atraso calculadas al día y meses con atraso.
- **Préstamos:**
  - solicitudes desde el panel del socio o por WhatsApp;
  - aprobación y plan de pagos;
  - reestructuración;
  - sugerencias de préstamo («camino al 65 %»).
- **Comprobantes por WhatsApp:**
  - el socio manda la foto de su transferencia;
  - SOMA la lee (OCR), reconoce al socio y el grupo y registra el pago;
  - si no está seguro, lo deja para revisión.
- **Avisos por WhatsApp:**
  - recordatorios de pago, confirmaciones, bienvenida del ciclo y cumpleaños;
  - mensajes al chat del grupo;
  - todo con una cola de envío durable y ritmo humano.
- **Capital y ahorro extra:** cada préstamo o actividad se financia con el dinero de los socios y queda registrado quién puso cuánto.
- **Cierre anual:** reparto del interés, recibo de cada socio, entregas con comprobante y aviso por WhatsApp.
- **Gestión personal:** finanzas propias de la administración, con interés diario de la cuenta, planificación y metas.

## Estructura

| Carpeta | Qué es |
|---|---|
| `backend/` | API en NestJS (TypeScript), SQL directo con `pg` sobre PostgreSQL y migraciones con `node-pg-migrate`. |
| `frontend/` | Next.js 16 (App Router) y Tailwind CSS v4: panel de administración, panel del socio y app web instalable (PWA). |
| `mobile/` | App Android en Expo / React Native. Se compila y se publica a mano. |
| `shared/` | Vectores de prueba que el backend y el frontend deben reproducir igual: multas y redondeo de dinero. |
| `docs/` | Especificación de cada función y guías de operación. |
| `scripts/` | Scripts del servidor: respaldo, monitor y otros. |

## Desarrollo local

Requisitos:
- Node 24;
- PostgreSQL 15;
- un archivo `backend/.env` con las variables `DB_*`, `JWT_SECRET`, `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH`. Los nombres de todas las variables están en `GUIA_DE_TRABAJO.md`.

```bash
npm run install:all                     # dependencias de la raíz, el frontend y el backend
npm run migrate:up --prefix backend     # crea o actualiza el esquema de la base
npm run dev                             # frontend y backend juntos
```

Pruebas:

```bash
cd backend && npm test      # jest
cd frontend && npm test     # vitest
```

El CI (`.github/workflows/ci.yml`) corre en cada push o PR a `dev`:
- build y pruebas del backend y del frontend;
- todas las migraciones contra un Postgres vacío;
- el trinquete de lint;
- las verificaciones de la app móvil.

Con todo en verde, despliega.

## Documentación

- [`CLAUDE.md`](CLAUDE.md): arquitectura completa y reglas del código.
- [`GUIA_DE_TRABAJO.md`](GUIA_DE_TRABAJO.md): servidor, despliegue, base de datos, WhatsApp y estado actual.
- [`docs/`](docs/): una guía por función. Por ejemplo:
  - [solicitudes de préstamo](docs/solicitudes-de-prestamo.md);
  - [ahorro extra y bolsas de capital](docs/ahorro-extra.md);
  - [cierre anual](docs/cierre-anual-entregas-y-comunicacion.md);
  - [mensajes de WhatsApp](docs/whatsapp-messages.md);
  - [respaldo y restauración](docs/respaldo-y-restauracion.md).
