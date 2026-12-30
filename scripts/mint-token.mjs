import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

const rawToken = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(rawToken, "utf8").digest("hex");

// Copy raw token to Windows clipboard without ever printing it to stdout/logs
const clip = spawnSync("clip.exe", [], { input: rawToken, encoding: "utf8" });
if (clip.status === 0) {
  console.log("Raw bearer token copied to your Windows clipboard (not printed here).");
  console.log("Paste it into your password manager, then clear your clipboard.");
} else {
  console.error("Could not copy to clipboard via clip.exe. Run on Windows with clip.exe available.");
  process.exit(1);
}

console.log("");
console.log("Set this SHA-256 hash as Cloudflare Pages secret MCP_BEARER_TOKEN_HASH:");
console.log(hash);
