import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCTION_BRANCH = "master";
export const D1_BINDING = "DB";
export const REQUIRED_ENV_VARS = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
];

/**
 * Remote D1 migrations run automatically only during Cloudflare Pages
 * production builds on the production branch (`master`).
 */
export function shouldApplyRemoteMigrations(env = process.env) {
  const isPagesBuild = (env.CF_PAGES ?? "").trim() === "1";
  const branch = (env.CF_PAGES_BRANCH ?? "").trim();
  return isPagesBuild && branch === PRODUCTION_BRANCH;
}

export function getMissingCredentials(env = process.env) {
  return REQUIRED_ENV_VARS.filter((name) => !(env[name] ?? "").trim());
}

export function resolveWranglerCommand(
  cwd = process.cwd(),
  platform = process.platform,
  execPath = process.execPath
) {
  const localBin = resolve(cwd, "node_modules/wrangler/bin/wrangler.js");
  const migrationArgs = [
    "d1",
    "migrations",
    "apply",
    D1_BINDING,
    "--remote",
    "--force",
  ];
  if (existsSync(localBin)) {
    return {
      command: execPath,
      args: [localBin, ...migrationArgs],
    };
  }
  return {
    command: platform === "win32" ? "npx.cmd" : "npx",
    args: ["wrangler", ...migrationArgs],
  };
}

export function runDeployMigrate({
  env = process.env,
  cwd = process.cwd(),
  spawn = spawnSync,
  log = console.log,
  error = console.error,
} = {}) {
  const isPagesBuild = (env.CF_PAGES ?? "").trim() === "1";
  const branch = (env.CF_PAGES_BRANCH ?? "").trim();

  if (!shouldApplyRemoteMigrations(env)) {
    if (!isPagesBuild) {
      log(
        "[deploy-migrate] Skipping remote D1 migrations (local build; CF_PAGES is not 1)."
      );
    } else {
      log(
        `[deploy-migrate] Skipping remote D1 migrations on non-production branch "${branch || "unknown"}" (only "${PRODUCTION_BRANCH}" migrates remote DB).`
      );
    }
    return 0;
  }

  const missing = getMissingCredentials(env);
  if (missing.length > 0) {
    error(
      `[deploy-migrate] Missing required Cloudflare Pages production secret(s): ${missing.join(", ")}. Aborting build so code does not deploy ahead of schema.`
    );
    return 1;
  }

  const { command, args } = resolveWranglerCommand(cwd);
  log(
    `[deploy-migrate] Applying pending remote D1 migrations (${D1_BINDING}) before build (branch=${branch})...`
  );

  const result = spawn(command, args, {
    cwd,
    env: { ...env, CI: env.CI ?? "true" },
    stdio: "inherit",
  });

  if (result.error) {
    error(
      `[deploy-migrate] Failed to invoke wrangler (${result.error.message}); aborting build so code does not deploy ahead of schema.`
    );
    return 1;
  }

  if (result.status !== 0) {
    const reason =
      typeof result.status === "number"
        ? `exit ${result.status}`
        : `signal ${result.signal ?? "unknown"}`;
    error(
      `[deploy-migrate] Remote D1 migration failed (${reason}); aborting build so code does not deploy ahead of schema.`
    );
    return typeof result.status === "number" && result.status !== 0
      ? result.status
      : 1;
  }

  log("[deploy-migrate] Remote D1 migrations complete.");
  return 0;
}

const isMain =
  Boolean(process.argv[1]) &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMain) {
  const exitCode = runDeployMigrate();
  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}
