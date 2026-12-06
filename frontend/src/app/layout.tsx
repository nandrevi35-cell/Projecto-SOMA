import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { SuccessCheck } from "@/components/ui/SuccessCheck";
import { VersionWatcher } from "@/components/VersionWatcher";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { InteractionMarker } from "@/components/ui/InteractionMarker";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Cifras grandes de las pantallas de capital (2027): clase `font-display`.
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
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
        {children}
      </body>
    </html>
  );
}
