# SOMA — frontend

Next.js 16 (App Router) + Tailwind CSS 4: panel de administración (`/admin`), panel del
socio (`/(user)`) y las rutas `/api/*` que reenvían al backend. Arquitectura y
convenciones en [`../CLAUDE.md`](../CLAUDE.md).

```bash
npm install
npm run dev               # necesita BACKEND_URL apuntando al backend (p. ej. http://localhost:3001)
npm test                  # vitest: fórmulas de dinero (multas, reparto, resumen del socio)
npm run build
```

Para iniciar sesión en local por HTTP plano fuera de `localhost`, define
`SESSION_COOKIE_SECURE=false` (ver `src/lib/sessionCookie.ts`).
