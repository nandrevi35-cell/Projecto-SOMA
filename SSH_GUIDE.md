# 🔑 Guía SSH — Conectar desde una PC Nueva

## Requisitos Previos
- Estar conectado a la **misma red local** que el servidor (192.168.0.178)
- Terminal disponible (Linux/Mac: Terminal nativa | Windows: PowerShell, CMD, o Git Bash)

---

## 1. Verificar Conectividad

```bash
ping 192.168.0.178
```
Si responde, hay conexión. Si no, verifica que estés en la misma red WiFi/Ethernet.

---

## 2. Conectar por SSH

```bash
ssh nixjo@192.168.0.178
```

**Contraseña:** `josue123`

> [!TIP]
> La primera vez que te conectes, preguntará si confías en el host. Escribe `yes` y presiona Enter.

---

## 3. Configurar SSH sin Contraseña (Recomendado)

Para no escribir la contraseña cada vez:

### a) Generar clave SSH (solo una vez en la PC nueva)
```bash
ssh-keygen -t ed25519 -C "soma-dev"
```
Presiona Enter en todo (acepta ruta por defecto, sin passphrase).

### b) Copiar la clave al servidor
```bash
ssh-copy-id nixjo@192.168.0.178
```
Te pedirá la contraseña (`josue123`) una última vez.

### c) Verificar
```bash
ssh nixjo@192.168.0.178
```
Ahora debe entrar **sin pedir contraseña**.

---

## 4. Sincronizar Código al Servidor (rsync)

### Subir TODO el proyecto
```bash
rsync -avz --progress \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.git' \
  --exclude 'ServicioDB/n8n_data' \
  "$HOME/Escritorio/Project SOMA/" \
  nixjo@192.168.0.178:/opt/soma/
```

### Subir SOLO Backend
```bash
rsync -avz --progress \
  --exclude 'node_modules' \
  "$HOME/Escritorio/Project SOMA/backend/" \
  nixjo@192.168.0.178:/opt/soma/backend/
```

### Subir SOLO Frontend
```bash
rsync -avz --progress \
  --exclude 'node_modules' \
  --exclude '.next' \
  "$HOME/Escritorio/Project SOMA/frontend/" \
  nixjo@192.168.0.178:/opt/soma/frontend/
```

### Subir un archivo específico
```bash
rsync -avz "$HOME/Escritorio/Project SOMA/backend/src/charges/charges.service.ts" \
  nixjo@192.168.0.178:/opt/soma/backend/src/charges/charges.service.ts
```

### Simular sin ejecutar (dry-run)
Agrega `--dry-run` para ver qué se transferiría sin mover nada:
```bash
rsync -avz --dry-run --progress \
  --exclude 'node_modules' --exclude '.next' --exclude '.git' \
  "$HOME/Escritorio/Project SOMA/" nixjo@192.168.0.178:/opt/soma/
```

### Bajar archivos DEL servidor a tu PC
```bash
rsync -avz --progress \
  nixjo@192.168.0.178:/opt/soma/backend/src/ \
  "$HOME/Escritorio/Project SOMA/backend/src/"
```

> [!IMPORTANT]
> Ajusta la ruta `$HOME/Escritorio/Project SOMA/` según dónde tengas el proyecto en la PC nueva.

---

## 5. Gestión del Servidor (Tmux)

Una vez conectado por SSH:

### Listar sesiones activas
```bash
tmux ls
```
Ejemplo de salida:
```
SOMA_DEV: 1 windows (created ...)
SOMA_PROD: 2 windows (created ...)
```

### Entrar a una sesión
```bash
tmux attach -t SOMA_PROD    # Producción
tmux attach -t SOMA_DEV     # Desarrollo
```

### Navegar dentro de Tmux

| Acción | Teclas |
|--------|--------|
| Cambiar a ventana 0 (Backend) | `Ctrl+b` → `0` |
| Cambiar a ventana 1 (Frontend) | `Ctrl+b` → `1` |
| Siguiente ventana | `Ctrl+b` → `n` |
| Ventana anterior | `Ctrl+b` → `p` |
| Listar ventanas | `Ctrl+b` → `w` |
| Dividir pantalla horizontal | `Ctrl+b` → `"` |
| Dividir pantalla vertical | `Ctrl+b` → `%` |
| Mover entre paneles | `Ctrl+b` → flechas ↑↓←→ |
| Scroll (modo copia) | `Ctrl+b` → `[` (salir con `q`) |

### Salir sin detener procesos (detach)
`Ctrl+b`, soltar, luego `d`

### Crear nueva sesión
```bash
tmux new -s MI_SESION
```

### Matar una sesión
```bash
tmux kill-session -t MI_SESION
```

### Renombrar sesión actual
`Ctrl+b` → `$` → escribir nuevo nombre → Enter

---

## 6. Rebuild Después de Sincronizar

### Backend
```bash
cd /opt/soma/backend
npm run build && npm run start:prod
```

### Frontend
```bash
cd /opt/soma/frontend
npm run build && npm start
```

---

## 7. Acceso a Servicios

| Servicio     | URL                          | Credenciales              |
|-------------|------------------------------|---------------------------|
| SOMA App    | http://192.168.0.178:3000    | AdministracionSOMA / black-dutySOMA |
| pgAdmin     | http://192.168.0.178:5050    | nandrevi35@gmail.com / black-duty |
| n8n         | http://192.168.0.178:5678    | nixjosue / black-duty     |
| Evolution   | http://192.168.0.178:8080    | API Key: black-duty       |

---

## 8. Troubleshooting

### "Connection refused"
- Verifica que estés en la misma red
- Verifica que el servidor esté encendido

### "Permission denied"
- Verifica usuario: `nixjo` (no `root`)
- Contraseña: `josue123`

### "Host key verification failed"
```bash
ssh-keygen -R 192.168.0.178
```
Luego vuelve a conectar.

### Windows: SSH no disponible
Instala **OpenSSH** desde Configuración → Características Opcionales, o usa **Git Bash**.
