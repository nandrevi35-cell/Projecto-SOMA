import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  reactCompiler: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  // Raíz del frontend para el build (evita múltiples lockfiles y que no se trace el CSS)
  outputFileTracingRoot: path.join(process.cwd()),
};

export default nextConfig;
