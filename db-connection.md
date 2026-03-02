---
description: How to connect to the SOMA production database
---

# Database Connection - SOMA

## Production Server Connection

### 1. SSH to Server
```bash
ssh nixjo@192.168.0.178
```

### 2. Docker Container
The PostgreSQL container name is: `evolution_postgres`

### 3. Credentials
- **Host:** localhost (inside container) or 192.168.0.178:5432 (from outside)
- **Database:** SOMAdb
- **User:** nixjosue
- **Password:** black-duty

### 4. Execute SQL via Docker

// turbo
```bash
ssh nixjo@192.168.0.178 "docker exec evolution_postgres psql -U nixjosue -d SOMAdb -c 'YOUR_SQL_HERE'"
```

### 5. Interactive Shell

// turbo
```bash
ssh nixjo@192.168.0.178 "docker exec -it evolution_postgres psql -U nixjosue -d SOMAdb"
```

### 6. pgAdmin Access
- URL: http://192.168.0.178:5050
- Server: evolution-postgres
- Port: 5432
- User: nixjosue
- Pass: black-duty
