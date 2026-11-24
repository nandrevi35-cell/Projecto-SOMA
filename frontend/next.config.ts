import type { NextConfig } from "next";
import path from "path";

// Cabeceras de seguridad para todo el sitio. El público entra por Next (túnel de
// Cloudflare), así que `helmet` en el backend no las ponía en ninguna página.
// - DENY: ninguna página se embebe en un <iframe> (protege el panel de clickjacking);
//   la WebView de la app abre las páginas como documento principal, no le afecta.
// - HSTS sin includeSubDomains: el navegador lo ignora por HTTP (acceso por LAN).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  // Raíz del frontend para el build (evita múltiples lockfiles y que no se trace el CSS)
  outputFileTracingRoot: path.join(process.cwd()),
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // El service worker de la PWA se revisa en cada visita: así un cambio en sw.js llega enseguida.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
