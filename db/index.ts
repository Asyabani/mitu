import { neon } from "@neondatabase/serverless";
import {
  drizzle as drizzleNeon,
  type NeonHttpDatabase,
} from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Lazy init biasa (bukan Proxy) agar `next build` tidak crash saat
// DATABASE_URL belum tersedia (mis. deploy pertama sebelum integrasi Neon).

// Tipe tunggal untuk kedua driver: kode aplikasi hanya boleh memakai API yang
// juga didukung produksi (neon-http, mis. tanpa transaksi interaktif).
export type Db = NeonHttpDatabase<typeof schema>;

export class MissingDatabaseUrlError extends Error {
  constructor() {
    super(
      "DATABASE_URL belum diset. Dev lokal: `pnpm db:up` lalu `pnpm db:migrate`. " +
        "Vercel: `vercel env pull .env.development.local`.",
    );
    this.name = "MissingDatabaseUrlError";
  }
}

function isNeonHttpUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname.endsWith(".neon.tech") || hostname.endsWith(".neon.build");
  } catch {
    return false;
  }
}

function createDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new MissingDatabaseUrlError();

  if (isNeonHttpUrl(url)) return drizzleNeon(neon(url), { schema });

  // Postgres biasa (mis. container lokal lewat `pnpm db:up`) — driver neon-http
  // hanya bisa bicara ke endpoint HTTP Neon, jadi dev lokal memakai node-postgres.
  return drizzlePg(new Pool({ connectionString: url }), {
    schema,
  }) as unknown as Db;
}

let _db: Db | null = null;

export function getDb(): Db {
  if (!_db) _db = createDb();
  return _db;
}
