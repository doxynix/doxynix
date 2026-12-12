import { readdirSync } from "node:fs";

import { join } from "pathe";
import { describe, expect, it } from "vitest";

import { findPendingMigrations, localMigrations } from "./check-migrations";

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "prisma", "migrations");

describe("findPendingMigrations", () => {
  it("reports nothing when every migration is applied", () => {
    const local = ["001_init", "002_add_users"];

    expect(findPendingMigrations(local, new Set(local))).toEqual([]);
  });

  it("reports the migrations the database is missing", () => {
    const local = ["001_init", "002_add_users", "003_add_audit"];

    expect(findPendingMigrations(local, new Set(["001_init"]))).toEqual([
      "002_add_users",
      "003_add_audit",
    ]);
  });

  it("ignores database rows that are no longer in the repository", () => {
    const local = ["001_init"];

    expect(findPendingMigrations(local, new Set(["001_init", "000_removed"]))).toEqual([]);
  });

  it("treats an empty database as fully pending", () => {
    expect(findPendingMigrations(["001_init", "002_x"], new Set())).toEqual(["001_init", "002_x"]);
  });
});

describe("localMigrations", () => {
  it("reads every committed migration directory", () => {
    const expected = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted();

    expect(expected.length).toBeGreaterThan(0);
    expect(localMigrations()).toEqual(expected);
  });

  it("does not include the migration lock file", () => {
    expect(localMigrations()).not.toContain("migration_lock.toml");
  });
});
