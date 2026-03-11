# 🚀 Guía de Trabajo - Proyecto SOMA

Esta es la guía operativa para el SOMA en el servidor VPS. Aquí encontrarás todo lo necesario para gestionar el sistema, bases de datos y despliegues.

---

## 1. Acceso al Servidor (SSH)

El sistema reside en el VPS dedicado.

- **IP del Servidor:** `37.60.227.214`
- **Usuario:** `root`
- **Puerto:** `22` (Por defecto)
- **Contraseña:** `BlackDuty2026Services`

### Comando de conexión rápida:
```bash
ssh root@37.60.227.214
```

---

## 2. Gestión de Servicios (PM2)

Utilizamos PM2 para mantener el sistema siempre activo.

| Servicio | Comando de Reinicio | Puerto |
| :--- | :--- | :--- |
| **SOMA Backend** | `pm2 restart soma-backend` | 3001 |
| **SOMA Frontend** | `pm2 restart soma-frontend` | 3000 |

### Comandos útiles:
- `pm2 status`: Ver procesos activos.
- `pm2 logs`: Ver logs en tiempo real.
- `pm2 save`: Guardar configuración actual.

---

## 3. Despliegue (GitHub)

El proyecto está en GitHub: `https://github.com/nandrevi35-cell/Projecto-SOMA`

### Flujo de Trabajo:
1. **Sincronizar**: `git pull origin dev`
2. **Programar**: Realiza tus cambios.
3. **Enviar**:
   ```bash
   git add .
   git commit -m "Descripción"
   git push origin dev
   ```

---

## 4. Auto-Despliegue SOMA (GitHub Webhook)

El servidor escucha pushes a `dev` y ejecuta `deploy.sh` automáticamente (~2-3 min).

### Flujo de trabajo:
1. Programar cambios localmente
2. Subir cambios:
   ```bash
   git add .
   git commit -m "Descripción del cambio"
   git push origin dev
   ```
3. El servidor recibe el webhook, hace `git pull`, reinstala dependencias, reconstruye y reinicia PM2.

### Configurar GitHub Webhook (solo una vez):
1. Ir a **github.com/nandrevi35-cell/Projecto-SOMA → Settings → Webhooks → Add webhook**
2. **Payload URL:** `http://37.60.227.214:3001/webhook/github`
3. **Content type:** `application/json`
4. **Events:** `Just the push event`

### Monitorear deploy:
```bash
ssh root@37.60.227.214
tail -f /root/soma-deploy.log
```

### Servicios PM2 de SOMA:
| Servicio | PM2 name | Puerto |
|:---|:---|:---|
| Backend | `soma-backend` | 3001 |
| Frontend | `soma-frontend` | 3000 |

---

## 5. Base de Datos (PostgreSQL - Docker)

La base de datos se ejecuta en el contenedor Docker `evolution_postgres` (mismo contenedor compartido del servidor).

> [!IMPORTANT]
> SOMA usa la base de datos `SOMAdb`. NO tocar `ahorro_credito_db` ni `evolution_db`.

### Credenciales de Acceso:
- **Host:** `localhost` (puerto `5432` del VPS)
- **Base de Datos:** `SOMAdb`
- **Usuario:** `nixjosue`
- **Contraseña:** `***ELIMINADO***`

### Comandos útiles:
- **Acceso por consola:**
  ```bash
  docker exec -it evolution_postgres psql -U nixjosue -d SOMAdb
  ```
- **Respaldo rápido:**
  ```bash
  docker exec evolution_postgres pg_dump -U nixjosue SOMAdb > backup_soma.sql
  ```

---

## 5. Rutas Importantes (Servidor)

- **Raíz del Proyecto:** `/opt/soma`
- **Backend:** `/opt/soma/backend`
- **Frontend:** `/opt/soma/frontend`

---

## 6. Mantenimiento
```bash
pm2 resurrect
```
