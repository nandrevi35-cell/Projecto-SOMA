# 🚀 Guía de Trabajo - Proyecto SOMA (UNIFICADA)

Esta es la **única guía operativa** para SOMA. Contiene todo lo necesario para gestionar el sistema, base de datos, automatizaciones y el servidor.

---

## 🔐 1. Credenciales y Acceso

### Servidor VPS (Producción)
- **IP:** 37.60.227.214 | **Usuario:** root | **Pass:** BlackDuty2026Services
- **SSH:** ssh root@37.60.227.214

### SOMA App (Admin)
- **URL Prod:** http://37.60.227.214:3000
- **Acceso Admin:** Ir a /login, hacer **5 clics** sobre el logo de SOMA.
- **Usuario:** AdministracionSOMA | **Contraseña:** ***ELIMINADO***

### Base de Datos (PostgreSQL en Docker)
- **Contenedor:** evolution_postgres | **DB:** SOMAdb
- **User:** nixjosue | **Pass:** ***ELIMINADO***
- **Acceso:** docker exec -it evolution_postgres psql -U nixjosue -d SOMAdb

### n8n & Evolution API (Infraestructura)
- **n8n:** http://37.60.227.214:5678 (User: nixjosue | Pass: ***ELIMINADO***)
- **Evolution API:** solo accesible desde el propio servidor en 127.0.0.1:8080 (antes estaba abierto a internet en el puerto 8080, se cerró por seguridad)
- **Evolution Manager (UI):** solo accesible desde el propio servidor en 127.0.0.1:8081 vía SSH tunnel (antes chocaba con el puerto 3000 del frontend de SOMA)
- **pgAdmin:** http://37.60.227.214:5050 (Email: nandrevi35@gmail.com | Pass: ***ELIMINADO***)

### Docker — Stacks separados (ver ServicioDB/)
- **Datos (Postgres + Redis), levantar siempre primero:** `docker compose up -d`
- **Automatización (Evolution + n8n + pgAdmin), depende de la red del stack de datos:** `docker compose -f docker-compose.automation.yml up -d`

---

## 🛠️ 2. Gestión de Servicios

### PM2 (Procesos en Segundo Plano)
| Servicio | Commando | Puerto |
| :--- | :--- | :--- |
| **Backend** | pm2 restart soma-backend | 3001 |
| **Frontend** | pm2 restart soma-frontend | 3000 |

### 🖥️ Gestión de Hardware (Laptop Servidor)
- **Apagar pantalla:** echo 0 | sudo tee /sys/class/backlight/intel_backlight/brightness
- **Encender pantalla:** echo 400 | sudo tee /sys/class/backlight/intel_backlight/brightness

---

## 📂 3. Despliegue Automático

El servidor cuenta con un **Webhook** que despliega automáticamente al hacer push a la rama dev.

1. **Programar** localmente.
2. **Push:** git add . && git commit -m "..." && git push origin dev
3. **Monitorear:** ssh root@37.60.227.214 "tail -f /root/soma-deploy.log"

---

## 🔄 4. Herramientas Avanzadas

### tmux (Sesiones Persistentes)
- **Ver sesiones:** tmux ls
- **Entrar a SOMA:** tmux attach -t soma
- **Navegar:** Ctrl+B luego n (siguiente), p (anterior), d (salir sin cerrar).

### Respaldo de Base de Datos
```bash
docker exec evolution_postgres pg_dump -U nixjosue SOMAdb > SOMA_$(date +%F).sql
```

---

## 🤖 5. Backup Workflow n8n (WhatsApp)

Para restaurar la verificación de WhatsApp, importa este JSON en n8n:

> [!TIP]
> **Workflow:** SOMA - Verificación WhatsApp. Valida la cédula del socio contra SOMAdb cuando escribe "Mi cédula es XXXXXXXXXX".

```json
{
  "name": "SOMA - Verificación WhatsApp",
  "nodes": [
    { "parameters": { "path": "evolution-receiver" }, "type": "n8n-nodes-base.webhook", "position": [400, 300] },
    { "parameters": { "jsCode": "/* Lógica de extracción de cédula */" }, "type": "n8n-nodes-base.code", "position": [620, 300] },
    { "parameters": { "operation": "executeQuery", "query": "SELECT * FROM users WHERE cedula = '{{.cedula}}'" }, "type": "n8n-nodes-base.postgres", "position": [840, 300] }
  ]
}
```

---
**Ultima Actualización:** Marzo 2026 - Sprint de Optimización Estructural
