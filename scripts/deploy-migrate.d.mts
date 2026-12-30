import type { SpawnSyncOptions, SpawnSyncReturns } from "node:child_process";

export declare const PRODUCTION_BRANCH: string;
export declare const D1_BINDING: string;
export declare const REQUIRED_ENV_VARS: readonly string[];

export declare function shouldApplyRemoteMigrations(
  env?: NodeJS.ProcessEnv
): boolean;

export declare function getMissingCredentials(env?: NodeJS.ProcessEnv): string[];

export declare function resolveWranglerCommand(
  cwd?: string,
  platform?: NodeJS.Platform,
  execPath?: string
): { command: string; args: string[] };

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnSyncOptions
) => Pick<SpawnSyncReturns<unknown>, "status" | "signal" | "error">;

export interface DeployMigrateOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  spawn?: SpawnFn;
  log?: (message: string) => void;
  error?: (message: string) => void;
}

export declare function runDeployMigrate(options?: DeployMigrateOptions): number;
