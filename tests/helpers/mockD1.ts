import type { D1Database } from "@cloudflare/workers-types";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

class MockPreparedStatement {
  private bindings: unknown[] = [];
  constructor(
    private readonly sqlite: DatabaseSync,
    private readonly sql: string
  ) {}

  bind(...values: unknown[]): this {
    this.bindings = values.map((v) => (v === undefined ? null : v));
    return this;
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const stmt = this.sqlite.prepare(this.sql);
    const row = stmt.get(...(this.bindings as never[])) as T | undefined;
    return row ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }> {
    const stmt = this.sqlite.prepare(this.sql);
    const rows = stmt.all(...(this.bindings as never[])) as T[];
    return { results: rows, success: true, meta: {} };
  }

  async run(): Promise<{ success: true; meta: { changes: number; last_row_id: number } }> {
    const stmt = this.sqlite.prepare(this.sql);
    const info = stmt.run(...(this.bindings as never[]));
    return {
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }
}

export interface TestDbHandle {
  db: D1Database;
  sqlite: DatabaseSync;
  runSql: (sql: string) => void;
  close: () => void;
}

export function createTestDb(options: { seed?: boolean; maxMigration?: string } = {}): TestDbHandle {
  const { seed = true, maxMigration } = options;
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");

  const migrationsDir = resolve("migrations");
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    if (!seed && file.includes("seed")) continue;
    if (maxMigration && file > maxMigration) continue;
    const sql = readFileSync(resolve(migrationsDir, file), "utf8");
    sqlite.exec(sql);
  }

  const db = {
    prepare(sql: string) {
      return new MockPreparedStatement(sqlite, sql);
    },
    async batch(statements: MockPreparedStatement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.all());
      }
      return results;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return {
    db,
    sqlite,
    runSql: (sql: string) => sqlite.exec(sql),
    close: () => sqlite.close(),
  };
}
