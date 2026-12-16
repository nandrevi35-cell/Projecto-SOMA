import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import { SuccessCheck } from "@/components/ui/SuccessCheck";
import { VersionWatcher } from "@/components/VersionWatcher";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { InteractionMarker } from "@/components/ui/InteractionMarker";
import { SomaDialogHost } from "@/components/ui/SomaDialog";
import "./globals.css";

// Fuentes dentro del repo (src/app/fonts, licencia OFL junto a cada una), no
// `next/font/google`: el build descargaba de Google en cada compilación y, cuando esa
// descarga fallaba, el build del frontend se caía y el deploy quedaba bloqueado.
// Son los mismos archivos woff2 (subset latin) que servía Google Fonts.
const geistSans = localFont({
  src: "./fonts/Geist-latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

// Sin precarga: casi solo la usan cifras de la administración. Precargada, sus 23 KB
// competían en cada página (también en el login y el panel del socio, que no la usan) con
// el JavaScript y el CSS que sí hacen falta para pintar. Se descarga cuando algo la usa.
const geistMono = localFont({
  src: "./fonts/GeistMono-latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  preload: false,
});

// Cifras grandes y títulos de marca: clase `font-display`. El archivo es variable
// (wght 200–800); se limita a 600–800 como antes, cuando se pedían 600/700/800.
const bricolage = localFont({
  src: "./fonts/BricolageGrotesque-latin.woff2",
  variable: "--font-bricolage",
  weight: "600 800",
});

export const metadata: Metadata = {
  title: "SOMA",
  description: "Plataforma profesional para administrar grupos de ahorro",
  icons: {
    icon: [
      { url: "/brand/soma-favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.png", sizes: "64x64", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  // Instalable como app (manifest.ts + public/sw.js). En iPhone: nombre y barra al agregarla al inicio.
  appleWebApp: { capable: true, title: "SOMA", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#1E4D2B" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} antialiased`}
      >
        <Toaster position="top-right" richColors closeButton icons={{ success: <SuccessCheck /> }} />
        <VersionWatcher />
        <PwaRegister />
        <InteractionMarker />
        <SomaDialogHost />
        {children}
      </body>
    </html>
  );
}
