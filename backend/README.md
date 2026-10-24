# SOMA — backend

API NestJS de SOMA (SQL directo con `pg`, PostgreSQL 15). La arquitectura, las reglas de
dinero y las trampas conocidas están en [`../CLAUDE.md`](../CLAUDE.md); la operación del
servidor, en [`../GUIA_DE_TRABAJO.md`](../GUIA_DE_TRABAJO.md).

```bash
npm install
cp .env.example .env      # completar con una base local; nunca con datos de producción
npm run migrate:up        # aplica backend/migrations (necesita ts-node)
npm run start:dev         # http://localhost:3001 si PORT=3001
npm test                  # jest
npm run build
```

En producción las migraciones se aplican a mano con `npm run migrate:up:prod` dentro del
contenedor (ver `CLAUDE.md` → Deployment).
