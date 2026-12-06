import type { NextConfig } from "next";
import path from "path";

// Cabeceras de seguridad para todo el sitio. El público entra por Next (túnel de
// Cloudflare), así que `helmet` en el backend no las ponía en ninguna página.
// - DENY: ninguna página se embebe en un <iframe> (protege el panel de clickjacking);
//   la WebView de la app abre las páginas como documento principal, no le afecta.
// - HSTS sin includeSubDomains: el navegador lo ignora por HTTP (acceso por LAN).
// - Content-Security-Policy: solo en producción (`next dev` necesita eval para el HMR).
//   Next mete scripts en línea para hidratar, así que script-src lleva 'unsafe-inline'; lo
//   que sí corta es cargar scripts, frames, objetos o formularios de otros orígenes.
//   cdn.jsdelivr.net es de tesseract.js (lectura de comprobantes en el panel): su worker
//   (blob:) importa el núcleo WASM y baja el idioma desde ese CDN. Las páginas públicas usan
//   avatares de dicebear y una textura de transparenttextures.
const OCR_CDN = "https://cdn.jsdelivr.net";
const PUBLIC_IMAGE_HOSTS = "https://api.dicebear.com https://www.transparenttextures.com";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${OCR_CDN}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${PUBLIC_IMAGE_HOSTS}`,
  "font-src 'self' data:",
  `connect-src 'self' ${OCR_CDN}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] : []),
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  // Sin optimizador de imágenes: /_next/image era una superficie pública (avisos de RCE y
  // SSRF en Next 16.2) y solo dos iconos fijos usan next/image; se sirven tal cual.
  images: { unoptimized: true },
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
