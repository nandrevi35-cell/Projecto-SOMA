# 🚀 Guía de Trabajo - Proyecto SOMA

Guía operativa del proyecto. Las credenciales reales (passwords, tokens, claves) **no están aquí** — viven en `SECRETS_VAULT.md` (local, gitignored, nunca se sube al repo).

---

## 🔐 1. Infraestructura (VPS + Dokploy)

El proyecto corre en un VPS administrado con **Dokploy** (PaaS self-hosted sobre Docker Swarm). No hay PM2 ni scripts de deploy manual — Dokploy reconstruye y reinicia los servicios automáticamente al hacer push a `dev`.

- **Panel Dokploy:** https://dokploy.bancasoma.site
- **App SOMA (frontend):** https://bancasoma.site
- **n8n (automatización WhatsApp):** https://n8n.bancasoma.site
- **Evolution Manager (vincular WhatsApp):** https://evolution.bancasoma.site/manager/

Acceso a cada uno: ver `SECRETS_VAULT.md`.

### Acceso Admin de la App
- Ir a `/login`, hacer **5 clics** sobre el logo de SOMA para revelar el formulario de admin.
- Usuario: `AdministracionSOMA` | Password: ver `SECRETS_VAULT.md`.

### Servicios desplegados en Dokploy
| Servicio | Tipo | Notas |
| --- | --- | --- |
| soma-backend | Application (GitHub, rama `dev`, `/backend`) | NestJS, auto-deploy en push |
| soma-frontend | Application (GitHub, rama `dev`, `/frontend`) | Next.js, auto-deploy en push |
| soma-postgres | Database nativa | DB `SOMAdb` |
| evolution-postgres | Database nativa | DB de Evolution API (WhatsApp) |
| n8n-postgres | Database nativa | DB interna de n8n |
| evolution-redis | Database nativa | Caché de Evolution API |
| evolution-api | Application (imagen Docker) | API de WhatsApp |
| n8n | Application (imagen Docker) | Automatización (verificación WhatsApp) |

---

## 🛠️ 2. Despliegue

No hay webhook custom ni `deploy.sh` — Dokploy tiene su propia integración con GitHub (vía GitHub App) que dispara el build automáticamente.

```bash
git add .
git commit -m "..."
git push origin dev
```

Eso es todo. Para ver el progreso del build o los logs en vivo, usar el panel de Dokploy (sección del servicio → Deployments / Logs).

---

## 🗄️ 3. Base de Datos

Las migraciones de esquema viven en `backend/migrations/` (usando `node-pg-migrate`, no se recrean tablas en cada arranque del backend).

```bash
cd backend
npm run migrate:up      # aplicar migraciones pendientes
npm run migrate:down    # revertir la última
npm run migrate:create -- nombre-de-la-migracion
```

Para conectarte directamente a `SOMAdb` en producción, usa la terminal del contenedor desde el panel de Dokploy (sección de la base de datos → Terminal), o por SSH:

```bash
docker exec -it <nombre-contenedor-soma-postgres> psql -U nixjosue -d SOMAdb
```

### Respaldo de base de datos
```bash
docker exec <contenedor-soma-postgres> pg_dump -U nixjosue SOMAdb > SOMA_$(date +%F).sql
```

---

## 🤖 4. WhatsApp (Evolution API + n8n)

La verificación de cédula por WhatsApp funciona así:
1. El usuario escribe `"Mi cédula es: XXXXXXXXXX"` al número vinculado en Evolution API.
2. Evolution reenvía el mensaje al webhook de n8n (`/webhook/SOMA`).
3. El workflow **"Verificación Humanizada SOMA (Fixed)"** en n8n extrae la cédula, consulta `SOMAdb`, genera una respuesta humanizada (vía el backend), espera un delay aleatorio, y responde por WhatsApp.

Si el número de WhatsApp se desvincula (cambio de servidor, expiración de sesión, etc.):
1. Entrar a https://evolution.bancasoma.site/manager/ con la API key (ver vault).
2. Seleccionar la instancia **SOMA** → Conectar → escanear el QR con el número correspondiente.
3. Verificar que el webhook de la instancia siga apuntando al workflow de n8n (`/webhook/SOMA`) y que el workflow esté **activo**.

El workflow completo se puede exportar/respaldar desde la UI de n8n (menú de tres puntos del workflow → Download) o por CLI:
```bash
docker exec <contenedor-n8n> n8n export:workflow --id=<id> --output=/tmp/backup.json
```

---
**Última actualización:** 2026-06-25 — Migración completa a VPS nuevo (Dokploy) + hardening de seguridad del backend.
