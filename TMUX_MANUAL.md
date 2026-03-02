# SOMA Server Management Manual (Tmux)

Este servidor utiliza **Tmux** para gestionar los procesos de Frontend y Backend en Producción y Desarrollo.

## 🚀 Comandos Rápidos

### 1. Producción (Sitio Real - Rápido)
```bash
tmux attach -t SOMA_PROD
```
* Una vez dentro:
    - **Backend**: `Ctrl+b` -> `0`
    - **Frontend**: `Ctrl+b` -> `1`

### 2. Desarrollo (Pruebas - Lento/Debug)
```bash
tmux attach -t SOMA_DEV
```
* Esta sesión es para programar y ver cambios en vivo.

### 3. Salir (Sin detener nada)
Presiona `Ctrl+b`, suelta, y presiona `d`.

---

## ⚡ Guía de Desarrollo (SOMA_DEV)
Si necesitas correr el entorno de desarrollo para ver logs detallados o hacer cambios en vivo:

1. Entra a la sesión:
   ```bash
   tmux attach -t SOMA_DEV
   ```

2. **Dividir la pantalla** (Para correr Front y Back a la vez):
   - Presiona `Ctrl+b` y luego `"` (comillas). Se partirá la pantalla en dos (arriba y abajo).

3. **Iniciar Backend (Arriba)**:
   ```bash
   cd /opt/soma/backend
   npm run start:dev
   ```

4. **Iniciar Frontend (Abajo)**:
   - Para cambiar de panel: Presiona `Ctrl+b` y luego la flecha `Abajo`.
   ```bash
   cd /opt/soma/frontend
   npm run dev
   ```
   *(Este modo es más lento pero recarga cambios automáticamente).*

---

## 🛠 Troubleshooting Producción

### ¿El servidor no arranca al entrar?
Si ves el comando escrito pero no sucede nada, **presiona ENTER**.

### Reiniciar Producción (Completo)
1. Entra: `tmux attach -t SOMA_PROD`
2. Ve a la ventana 0 (Backend), cancela (`Ctrl+c`) y corre: `npm run build && npm run start:prod`
3. Ve a la ventana 1 (Frontend), cancela (`Ctrl+c`) y corre: `npm run build && npm start`
