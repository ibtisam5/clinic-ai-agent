import fs from "node:fs";
import path from "node:path";

type Row = Record<string, unknown>;
export type Db = { query<T = Row>(sql: string, params?: unknown[]): Promise<T[]> };

// The lock keeps two servers that start together from creating the tables at the same time.
const SCHEMA = `
select pg_advisory_xact_lock(727001);
create table if not exists bookings (
  id text primary key,
  slot text not null,
  name text not null,
  phone text not null,
  service text not null,
  created_at timestamptz not null default now(),
  cancelled boolean not null default false
);
create unique index if not exists bookings_one_per_slot on bookings (slot) where not cancelled;
create table if not exists handoffs (
  id text primary key,
  name text not null,
  phone text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  done boolean not null default false
);
create table if not exists questions (
  id text primary key,
  key text not null unique,
  text text not null,
  count integer not null default 1,
  last_asked_at timestamptz not null default now()
);
create table if not exists rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 1,
  primary key (key, window_start)
);
`;

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 10_000 });
    pool.on("error", (error) => console.error("Idle database connection failed", error));
    try {
      await pool.query(SCHEMA);
    } catch (error) {
      await pool.end();
      throw error;
    }
    return { query: async <T>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[] };
  }

  if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set.");

  // Development and tests: an embedded PostgreSQL that needs no installation.
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), "data", "pg");
  if (!dir.startsWith("memory:")) fs.mkdirSync(path.dirname(dir), { recursive: true });
  const lite = await PGlite.create(dir);
  await lite.exec(`begin; ${SCHEMA} commit;`);
  return { query: async <T>(sql: string, params: unknown[] = []) => (await lite.query<T>(sql, params)).rows };
}

// Kept on globalThis so hot reload in development reuses the connection.
const shared = globalThis as unknown as { clinicDb?: Promise<Db> };

export async function query<T = Row>(sql: string, params?: unknown[]): Promise<T[]> {
  shared.clinicDb ??= connect().catch((error) => {
    shared.clinicDb = undefined; // let the next request try again
    throw error;
  });
  return (await shared.clinicDb).query<T>(sql, params);
}
