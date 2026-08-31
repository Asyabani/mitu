import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Driver Postgres untuk dev lokal; jangan di-bundle agar `pg` memakai
  // resolusi Node biasa (optional deps seperti pg-native).
  serverExternalPackages: ["pg"],
};

export default nextConfig;
