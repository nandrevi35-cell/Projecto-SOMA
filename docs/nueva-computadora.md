# Trabajar en SOMA desde otra computadora

Pasos para dejar lista una PC nueva o reinstalada: llaves, herramientas, código, base local y
acceso al servidor. La operación del servidor está en [GUIA_DE_TRABAJO.md](../GUIA_DE_TRABAJO.md) y la
arquitectura en [CLAUDE.md](../CLAUDE.md). Los valores secretos (contraseñas, claves) **solo** están en
`Vital/SECRETS_VAULT.md`; este documento solo dice dónde va cada uno.

> El 2026-10-23 se reinstaló la PC de desarrollo sin copia de `Vital/`. Se perdieron la llave SSH y
> la clave de firma de Android, y todos los socios tuvieron que desinstalar e instalar la app de nuevo.
> **Antes de formatear, comprueba que tienes una copia de `Vital/` fuera de esa PC.**

## 1. Qué llevar de la PC anterior

| Qué | Dónde está | Si se pierde |
| --- | --- | --- |
| `Vital/` completa | raíz del repo (ignorada por git) | sin vault, sin llave SSH y sin clave de firma: ver la tabla de abajo |
| `Vital/entorno-local/` | copia de `backend/.env`, `frontend/.env.local` y `.claude/launch.json` | se rehacen desde los `.env.example`; solo cuesta tiempo |
| Memoria de Claude Code (opcional) | `~/.claude/projects/-home-nixjo-Escritorio-SOMA/memory/` | Claude pierde las preferencias aprendidas; `CLAUDE.md` sí viaja con el repo |

Contenido de `Vital/`:

- `SECRETS_VAULT.md`: todas las credenciales. La más importante es la **clave de restic**: sin ella
  los respaldos no se pueden abrir.
- `ssh/id_ed25519` (+ `.pub`): la llave que entra al VPS. El servidor no acepta contraseña.
- `android-firma/`: `soma-release.jks` + `signing.env`. Solo hace falta para compilar un APK; hoy
  los socios usan la web instalable.
- `claude-vps/`: copia de los scripts personales de Claude en el VPS (no son parte de SOMA).

Mantén las rutas iguales (`~/Escritorio/SOMA`): `backend/.env` y la memoria de Claude usan esa
ruta. Si cambias la carpeta, ajusta `RECEIPTS_STORAGE_PATH` en `backend/.env`.

## 2. Instalar herramientas

| Herramienta | Para qué |
| --- | --- |
| `git` y `gh` (GitHub CLI) | código, PR y CI. Después: `gh auth login` |
| **Node 24** | backend y frontend (lo mismo que producción y CI) |
| Docker | Postgres 15 local |
| `openssh` | entrar al VPS |
| Google Chrome | PDF para socios (`docs/socios/generar-pdf.sh`) y la prueba de la PWA |
| Claude Code (opcional) | `CLAUDE.md` le da todo el contexto del proyecto |

Solo para tareas puntuales:

- **Videos tutoriales** (`docs/tutorial-video/`): `ffmpeg`, `python3` y un entorno virtual con
  `edge-tts` y `numpy`.
- **Iconos de la app** (`frontend/public/icons/`): `rsvg-convert`.
- **APK Android**: JDK 21, Node 22 y el SDK de Android en `~/.local/opt/`
  (`jdk21`, `node22`, `android-sdk`). Ver [mobile/README.md](../mobile/README.md). Hoy no se
  publican APK nuevas.

## 3. Llave SSH y acceso al servidor

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
cp ~/Escritorio/SOMA/Vital/ssh/id_ed25519* ~/.ssh/
chmod 600 ~/.ssh/id_ed25519
ssh nixjo@45.81.4.48 hostname   # debe responder soma-server
```

La primera vez, SSH muestra la huella del servidor. Compárala con la del vault ("Huella de la llave
del host") antes de aceptar. Si no tienes la llave, autoriza la nueva desde una máquina que ya
tenga acceso, o desde la consola VNC del panel de Contabo.

Los paneles (Dokploy, n8n, Evolution) solo se abren por el túnel SSH de la sección 1 de la guía.

## 4. Código

```bash
cd ~/Escritorio
git clone git@github.com:nandrevi35-cell/Projecto-SOMA.git SOMA
cd SOMA
# copiar aquí la carpeta Vital/ de tu respaldo
npm run install:all          # raíz + frontend + backend
```

El repositorio es **público**. Nunca subas `Vital/`, archivos `.env`, respaldos de la base,
exportaciones de n8n ni PDF con la cuenta del grupo; el `.gitignore` ya los excluye.

La rama de trabajo es `dev`. Lo que llega a `dev` se despliega solo a producción (GUIA → "Despliegue").

## 5. Base de datos local

Postgres 15 en Docker, escuchando solo en `127.0.0.1`. Usuario, contraseña y nombre de base los
eliges tú, y deben coincidir con tu `backend/.env`:

```bash
docker run -d --name soma-postgres --restart unless-stopped \
  -p 127.0.0.1:5432:5432 -v soma-dev-pgdata:/var/lib/postgresql/data \
  -e POSTGRES_USER=<usuario> -e POSTGRES_PASSWORD=<contraseña> -e POSTGRES_DB=SOMAdb \
  postgres:15
```

Copia `Vital/entorno-local/backend.env` a `backend/.env` y `Vital/entorno-local/frontend.env.local`
a `frontend/.env.local`. Si no tienes esas copias, parte de `backend/.env.example` y pon
`BACKEND_URL=http://localhost:3001` en `frontend/.env.local`. Reglas del `.env` local:

- `EVOLUTION_API_URL=http://127.0.0.1:9`, una dirección muerta. **Nunca** apuntes a la Evolution
  real desde local, porque mandaría WhatsApp a socios de verdad.
- `ADMIN_WHATSAPP_PHONE` sin definir, para que no salgan alertas reales.
- `JWT_SECRET` y el secreto del webhook: valores propios de esta PC, distintos de producción.
- `DATABASE_URL` igual a los `DB_*` (la usa `node-pg-migrate`).

```bash
cd backend && npm run migrate:up    # crea el esquema completo desde cero
```

La base queda vacía. Para tener datos:

- `npx ts-node -T scripts/seed-capital-demo.ts` con `DEMO_PASSWORD_HASH` crea un grupo de demostración con bolsas de capital.
- Una copia de producción con personas anonimizadas: `scripts/staging-refresh.sh`
  ([docs/entorno-de-pruebas.md](entorno-de-pruebas.md)). Nunca restaures un volcado de producción
  sin anonimizar en esta PC.

## 6. Levantar la app

```bash
npm run dev     # frontend http://localhost:3000 + backend http://localhost:3001
```

En el Code tab de Claude, `.claude/launch.json` define los servidores `frontend`, `backend`,
`frontend-prod` (3200, para probar la PWA), `tutorial-backend`/`tutorial-frontend` (videos) y
`mascota`. Como `.claude/` está en `.gitignore`, ese archivo viene de `Vital/entorno-local/launch.json`.

El admin se entra en `/login` con 5 clics sobre el logo. En local vale el usuario y contraseña cuyo
hash pusiste en `ADMIN_PASSWORD_HASH`.

## 7. Comprobar que todo funciona

```bash
cd backend && npm test && npm run build
cd ../frontend && npm test && npm run build
node ../scripts/lint-ratchet.mjs   # en backend/ y en frontend/, lo mismo que CI
```

Las pruebas con base real (`backend/test/*.e2e-spec.ts`) se saltan si no defines
`TEST_DATABASE_URL`. Para correrlas, usa una base **desechable**, distinta de la de desarrollo:
las pruebas escriben en ella.

Lista final:

- [ ] `ssh nixjo@45.81.4.48 hostname` responde.
- [ ] `gh pr list` funciona.
- [ ] `npm run dev` abre el login y el admin entra.
- [ ] `Vital/` sigue respaldada fuera de esta PC.
