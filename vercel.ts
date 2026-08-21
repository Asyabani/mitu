import type { VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  framework: "nextjs",
  // Rencana fase lanjut (docs/09 backlog): cron pengingat action items jatuh tempo.
  crons: [],
};
