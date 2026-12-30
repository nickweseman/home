import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  D1_BINDING,
  PRODUCTION_BRANCH,
  type SpawnFn,
  getMissingCredentials,
  runDeployMigrate,
  shouldApplyRemoteMigrations,
} from "../scripts/deploy-migrate.mjs";

describe("Automated D1 deploy migrations (A1–A3)", () => {
  it("skips remote D1 migrations during local builds (CF_PAGES unset)", () => {
    const spawn = vi.fn();
    const logs: string[] = [];
    const errors: string[] = [];

    expect(shouldApplyRemoteMigrations({})).toBe(false);
    const code = runDeployMigrate({
      env: {},
      spawn,
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
    });

    expect(code).toBe(0);
    expect(spawn).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    expect(logs.join("\n")).toContain("Skipping remote D1 migrations");
  });

  it("skips remote D1 migrations on non-production Pages branches", () => {
    const spawn = vi.fn();
    const logs: string[] = [];
    const errors: string[] = [];
    const env = {
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "mc/issue-1",
      CLOUDFLARE_API_TOKEN: "dummy",
      CLOUDFLARE_ACCOUNT_ID: "dummy",
    };

    expect(shouldApplyRemoteMigrations(env)).toBe(false);
    const code = runDeployMigrate({
      env,
      spawn,
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
    });

    expect(code).toBe(0);
    expect(spawn).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    expect(logs.join("\n")).toContain("non-production branch");
  });

  it("A2: fails build before invoking wrangler when production Pages secrets are missing", () => {
    const spawn = vi.fn();
    const errors: string[] = [];
    const env = {
      CF_PAGES: "1",
      CF_PAGES_BRANCH: PRODUCTION_BRANCH,
    };

    expect(shouldApplyRemoteMigrations(env)).toBe(true);
    expect(getMissingCredentials(env)).toEqual([
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
    ]);

    const code = runDeployMigrate({
      env,
      spawn,
      log: () => {},
      error: (m) => errors.push(m),
    });

    expect(code).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
    expect(errors.join("\n")).toContain("CLOUDFLARE_API_TOKEN");
    expect(errors.join("\n")).toContain("CLOUDFLARE_ACCOUNT_ID");
  });

  it("A1: runs wrangler d1 migrations apply DB --remote --force on Pages master build", () => {
    const spawn = vi.fn<SpawnFn>(() => ({
      status: 0,
      signal: null,
      error: undefined,
    }));
    const logs: string[] = [];
    const errors: string[] = [];
    const env = {
      CF_PAGES: "1",
      CF_PAGES_BRANCH: PRODUCTION_BRANCH,
      CLOUDFLARE_API_TOKEN: "test-token",
      CLOUDFLARE_ACCOUNT_ID: "test-account",
    };

    const code = runDeployMigrate({
      env,
      spawn,
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
    });

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(spawn).toHaveBeenCalledTimes(1);
    const [, args, options] = spawn.mock.calls[0];
    expect(args.slice(-6)).toEqual([
      "d1",
      "migrations",
      "apply",
      D1_BINDING,
      "--remote",
      "--force",
    ]);
    expect(options.env?.CI).toBe("true");
    expect(logs.join("\n")).toContain("Remote D1 migrations complete.");
  });

  it("A2: aborts with non-zero exit code when remote migration fails or errors", () => {
    const env = {
      CF_PAGES: "1",
      CF_PAGES_BRANCH: PRODUCTION_BRANCH,
      CLOUDFLARE_API_TOKEN: "test-token",
      CLOUDFLARE_ACCOUNT_ID: "test-account",
    };

    const errors1: string[] = [];
    const code1 = runDeployMigrate({
      env,
      spawn: () => ({ status: 1, signal: null, error: undefined }),
      log: () => {},
      error: (m) => errors1.push(m),
    });
    expect(code1).toBe(1);
    expect(errors1.join("\n")).toContain("aborting build");

    const errors2: string[] = [];
    const code2 = runDeployMigrate({
      env,
      spawn: () => ({
        status: null,
        signal: null,
        error: new Error("spawn ENOENT"),
      }),
      log: () => {},
      error: (m) => errors2.push(m),
    });
    expect(code2).toBe(1);
    expect(errors2.join("\n")).toContain("spawn ENOENT");
  });

  it("A3: package.json build chains deploy:migrate before build:meta and vite build with && and has no manual db:migrate:remote", () => {
    const pkg = JSON.parse(
      readFileSync(resolve("package.json"), "utf8")
    ) as { scripts: Record<string, string> };

    expect(pkg.scripts["deploy:migrate"]).toBe(
      "node scripts/deploy-migrate.mjs"
    );
    expect(pkg.scripts["db:migrate:remote"]).toBeUndefined();

    const steps = pkg.scripts.build.split("&&").map((s) => s.trim());
    expect(steps).toEqual([
      "npm run deploy:migrate",
      "npm run build:meta",
      "vite build",
    ]);
  });

  it("A2/A3 subprocess: failing deploy-migrate exits non-zero and stops chained build commands", () => {
    const marker = "BUILD_STEP_SHOULD_NOT_RUN";
    const scriptPath = resolve("scripts/deploy-migrate.mjs");
    const cmd = `"${process.execPath}" "${scriptPath}" && "${process.execPath}" -e "console.log('${marker}')"`;

    const cleanEnv: NodeJS.ProcessEnv = {
      ...process.env,
      CF_PAGES: "1",
      CF_PAGES_BRANCH: PRODUCTION_BRANCH,
    };
    delete cleanEnv.CLOUDFLARE_API_TOKEN;
    delete cleanEnv.CLOUDFLARE_ACCOUNT_ID;

    const res = spawnSync(cmd, {
      shell: true,
      env: cleanEnv,
      encoding: "utf8",
    });

    expect(res.status).not.toBe(0);
    expect(res.stdout).not.toContain(marker);
    expect(res.stderr).toContain("Aborting build");
  });
});
