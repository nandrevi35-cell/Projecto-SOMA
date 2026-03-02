# 🛡️ RESPALDO CRÍTICO - INFRAESTRUCTURA SOMA
**Fecha:** 2026-01-01
**Propósito:** Respaldo completo para reinicio del proyecto.

> [!IMPORTANT]
> **MUEVA ESTE ARCHIVO FUERA DE ESTA CARPETA ANTES DE BORRAR EL PROYECTO.**
> Guárdelo en su Escritorio o Documentos.

---

## 🔐 1. Credenciales Maestras

### Servidor Local (Ubuntu)
*   **IP:** `192.168.0.178`
*   **Usuario:** `nixjo`
*   **Pass Sudo:** `josue123`

### Base de Datos (PostgreSQL)
*   **Host Interno:** `evolution-postgres` (para Docker) / `localhost` (para apps externas)
*   **User:** `nixjosue`
*   **Pass:** `black-duty`
*   **DB SOMA:** `SOMAdb`
*   **DB Evolution:** `evolution_db`

### n8n (Automatización)
*   **URL:** `http://192.168.0.178:5678`
*   **User:** `nixjosue`
*   **Pass:** `black-duty`

### pgAdmin
*   **URL:** `http://192.168.0.178:5050`
*   **Email:** `nandrevi35@gmail.com`
*   **Pass:** `black-duty`

### Evolution API (WhatsApp)
*   **URL:** `http://192.168.0.178:8080`
*   **API Key:** `black-duty`
*   **Instancia:** `SOMA`
*   **Webhook Config:** `http://evolution_n8n:5678/webhook/evolution-receiver`

### SOMA App (Admin)
*   **User:** `AdministracionSOMA`
*   **Pass:** `black-dutySOMA`
*   **Acceso:** 5 clics en logo login.

---

## 📡 2. Conexión y Despliegue

### SSH
```bash
ssh nixjo@192.168.0.178
```

### Script de Sincronización (rsync)
*Guardar como `sync-to-server.sh` en el nuevo proyecto*
```bash
#!/bin/bash
# Script de Sincronización SOMA

echo "🚀 Sincronizando cambios al servidor..."
echo ""

# Configuración
SERVER="nixjo@192.168.0.178"
LOCAL_DIR="$HOME/Escritorio/Project SOMA/"
REMOTE_DIR="/opt/soma/"

# Sincronización
rsync -avz --progress \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.git' \
  --exclude 'ServicioDB/n8n_data' \
  --exclude 'sync-to-server.sh' \
  "$LOCAL_DIR" "$SERVER:$REMOTE_DIR"
```

---

## 🤖 3. Workflow n8n: Verificación WhatsApp

**Descripción:** Valida la cédula enviada por WhatsApp contra la base de datos `SOMAdb`.
**Nodos Clave:** Webhook (`evolution-receiver`), Postgres (`SOMAdb`), Evolution API (`Responder`).

### JSON Completo del Workflow
*Para importar: Copiar este JSON -> n8n -> Add Workflow -> Import from JSON*

```json
{
  "name": "SOMA - Verificación WhatsApp",
  "nodes": [
    {
      "parameters": {
        "httpMethod": "POST",
        "path": "evolution-receiver",
        "options": {}
      },
      "name": "Webhook",
      "type": "n8n-nodes-base.webhook",
      "typeVersion": 2,
      "position": [400, 300]
    },
    {
      "parameters": {
        "mode": "runOnceForEachItem",
        "jsCode": "const body = $input.item.json.body || $input.item.json;\nlet data = body.data || body;\nif (Array.isArray(data)) data = data[0];\n\nconst msg = data.message?.conversation || data.message?.extendedTextMessage?.text || data.content || '';\nconst regex = /Mi c[eé]dula es[:\\s]*(\\d{10})/i;\nconst match = msg.match(regex);\n\nif (match && match[1]) {\n  const sender = data.key?.remoteJid || data.from || '';\n  return { json: { cedula: match[1], sender: sender.replace('@s.whatsapp.net', '') } };\n}\nreturn null;"
      },
      "name": "Extraer Cedula",
      "type": "n8n-nodes-base.code",
      "typeVersion": 2,
      "position": [620, 300]
    },
    {
      "parameters": {
        "operation": "executeQuery",
        "query": "=SELECT id, first_name, second_name, whatsapp_verified FROM users WHERE cedula = '{{ $json.cedula }}'"
      },
      "name": "Consultar Usuario",
      "type": "n8n-nodes-base.postgres",
      "typeVersion": 2.5,
      "position": [840, 300],
      "alwaysOutputData": true,
      "credentials": {
        "postgres": { "id": "1", "name": "SOMAdb" }
      }
    },
    {
      "parameters": {
        "conditions": {
          "options": { "caseSensitive": true, "leftValue": "", "typeValidation": "strict" },
          "conditions": [{ "id": "c1", "leftValue": "={{ $json.id }}", "rightValue": "", "operator": { "type": "string", "operation": "exists" } }],
          "combinator": "and"
        }
      },
      "name": "Usuario Existe?",
      "type": "n8n-nodes-base.if",
      "typeVersion": 2,
      "position": [1060, 300]
    },
    {
      "parameters": {
        "conditions": {
          "options": { "caseSensitive": true, "leftValue": "", "typeValidation": "strict" },
          "conditions": [{ "id": "c2", "leftValue": "={{ $json.whatsapp_verified }}", "rightValue": true, "operator": { "type": "boolean", "operation": "equals" } }],
          "combinator": "and"
        }
      },
      "name": "Ya Verificado?",
      "type": "n8n-nodes-base.if",
      "typeVersion": 2,
      "position": [1280, 200]
    },
    {
      "parameters": {
        "operation": "executeQuery",
        "query": "=UPDATE users SET whatsapp_verified = true, updated_at = NOW() WHERE cedula = '{{ $('Extraer Cedula').item.json.cedula }}' RETURNING id, first_name, second_name"
      },
      "name": "Verificar Usuario",
      "type": "n8n-nodes-base.postgres",
      "typeVersion": 2.5,
      "position": [1500, 300],
      "credentials": {
        "postgres": { "id": "1", "name": "SOMAdb" }
      }
    },
    {
      "parameters": {
        "method": "POST",
        "url": "http://evolution_api:8080/message/sendText/SOMA",
        "sendHeaders": true,
        "headerParameters": { "parameters": [{ "name": "apikey", "value": "black-duty" }] },
        "sendBody": true,
        "specifyBody": "json",
        "jsonBody": "={\n  \"number\": \"{{ $('Extraer Cedula').item.json.sender }}\",\n  \"text\": \"✅ ¡Identidad Validada, {{ $json.first_name }}{{ $json.second_name ? ' ' + $json.second_name : '' }}!\\n\\nTu cuenta ahora espera aprobación del administrador.\"\n}"
      },
      "name": "Responder Validado",
      "type": "n8n-nodes-base.httpRequest",
      "typeVersion": 4.2,
      "position": [1720, 300]
    },
    {
      "parameters": {
        "method": "POST",
        "url": "http://evolution_api:8080/message/sendText/SOMA",
        "sendHeaders": true,
        "headerParameters": { "parameters": [{ "name": "apikey", "value": "black-duty" }] },
        "sendBody": true,
        "specifyBody": "json",
        "jsonBody": "={\n  \"number\": \"{{ $('Extraer Cedula').item.json.sender }}\",\n  \"text\": \"ℹ️ Tu WhatsApp ya fue verificado anteriormente.\\n\\nSolo espera que un administrador apruebe tu cuenta.\"\n}"
      },
      "name": "Responder Ya Verificado",
      "type": "n8n-nodes-base.httpRequest",
      "typeVersion": 4.2,
      "position": [1500, 100]
    },
    {
      "parameters": {
        "method": "POST",
        "url": "http://evolution_api:8080/message/sendText/SOMA",
        "sendHeaders": true,
        "headerParameters": { "parameters": [{ "name": "apikey", "value": "black-duty" }] },
        "sendBody": true,
        "specifyBody": "json",
        "jsonBody": "={\n  \"number\": \"{{ $('Extraer Cedula').item.json.sender }}\",\n  \"text\": \"❌ No encontramos una cuenta con esa cédula.\\n\\nRegístrate primero en la web.\"\n}"
      },
      "name": "Responder No Existe",
      "type": "n8n-nodes-base.httpRequest",
      "typeVersion": 4.2,
      "position": [1280, 420]
    }
  ],
  "connections": {
    "Webhook": { "main": [[{ "node": "Extraer Cedula", "type": "main", "index": 0 }]] },
    "Extraer Cedula": { "main": [[{ "node": "Consultar Usuario", "type": "main", "index": 0 }]] },
    "Consultar Usuario": { "main": [[{ "node": "Usuario Existe?", "type": "main", "index": 0 }]] },
    "Usuario Existe?": { 
      "main": [
        [{ "node": "Ya Verificado?", "type": "main", "index": 0 }],
        [{ "node": "Responder No Existe", "type": "main", "index": 0 }]
      ] 
    },
    "Ya Verificado?": { 
      "main": [
        [{ "node": "Responder Ya Verificado", "type": "main", "index": 0 }],
        [{ "node": "Verificar Usuario", "type": "main", "index": 0 }]
      ] 
    },
    "Verificar Usuario": { "main": [[{ "node": "Responder Nuevo", "type": "main", "index": 0 }]] }
  }
}
```

---
**FIN DEL RESPALDO**
