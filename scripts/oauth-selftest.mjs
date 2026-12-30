// End-to-end HTTP OAuth 2.1 + MCP self-test against a running local server.
// Usage: node scripts/oauth-selftest.mjs [baseUrl] [bearerToken]
import { createHash, randomBytes } from "node:crypto";

const baseUrl = (process.argv[2] ?? "http://127.0.0.1:8788").replace(/\/+$/, "");
const bearerToken = process.argv[3] ?? "";

function assert(cond, msg) {
  if (!cond) throw new Error(`Self-test failed: ${msg}`);
}

function sha256B64Url(str) {
  return createHash("sha256").update(str, "utf8").digest("base64url");
}

async function run() {
  // 1. Root page still returns 200 HTML (no root catch-all regression)
  const rootRes = await fetch(`${baseUrl}/`);
  assert(rootRes.status === 200, `GET / expected 200, got ${rootRes.status}`);

  // 2. Discovery documents
  const prmRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);
  assert(prmRes.status === 200, `protected-resource expected 200, got ${prmRes.status}`);
  const prm = await prmRes.json();
  assert(prm.resource.endsWith("/mcp"), `resource must end with /mcp, got ${prm.resource}`);

  const asRes = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);
  assert(asRes.status === 200, `authorization-server expected 200, got ${asRes.status}`);
  const asMeta = await asRes.json();
  assert(asMeta.code_challenge_methods_supported.includes("S256"), "S256 must be supported");

  // 3. Unauthenticated /mcp -> 401 with resource_metadata
  const unauthRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert(unauthRes.status === 401, `Unauth /mcp expected 401, got ${unauthRes.status}`);
  assert(
    (unauthRes.headers.get("WWW-Authenticate") ?? "").includes("resource_metadata="),
    "401 must include resource_metadata"
  );

  // 4. DCR registration
  const redirectUri = "http://127.0.0.1:9999/cb";
  const regRes = await fetch(`${baseUrl}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "SelfTest Client",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
    }),
  });
  assert(regRes.status === 201, `DCR register expected 201, got ${regRes.status}`);
  const client = await regRes.json();

  // 5. Authorize GET -> consent + CSRF cookie
  const verifier = randomBytes(32).toString("base64url");
  const challenge = sha256B64Url(verifier);
  const authUrl = `${baseUrl}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&scope=home:read%20home:write&state=st1`;
  const authGet = await fetch(authUrl);
  assert(authGet.status === 200, `GET /oauth/authorize expected 200, got ${authGet.status}`);
  const html = await authGet.text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1];
  const cookieHeader = authGet.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert(csrf && cookieHeader, "Missing CSRF token or cookie");

  // 6. Authorize POST (read-only) -> 302 with code
  const form = new URLSearchParams({
    _csrf: csrf,
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st1",
    decision: "approve",
    scope: "home:read",
  });
  const authPost = await fetch(`${baseUrl}/oauth/authorize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookieHeader,
    },
    body: form.toString(),
    redirect: "manual",
  });
  assert(authPost.status === 302, `POST /oauth/authorize expected 302, got ${authPost.status}`);
  const loc = new URL(authPost.headers.get("location"));
  const code = loc.searchParams.get("code");
  assert(code, "Missing code in redirect");

  // 7. Token exchange
  const tokRes = await fetch(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.client_id,
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }).toString(),
  });
  assert(tokRes.status === 200, `POST /oauth/token expected 200, got ${tokRes.status}`);
  const tok1 = await tokRes.json();

  // 8. MCP read succeeds, write denied (403)
  const readRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok1.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  assert(readRes.status === 200, `tools/list with OAuth token expected 200, got ${readRes.status}`);
  const listBody = await readRes.json();
  assert(listBody.result.tools.length === 10, `Expected 10 tools, got ${listBody.result.tools.length}`);

  const writeRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok1.access_token}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "upsert_asset", arguments: { name: "Denied", category: "smart" } },
    }),
  });
  assert(writeRes.status === 403, `Write with read-only OAuth token expected 403, got ${writeRes.status}`);

  // 9. Refresh rotation + reuse revokes family
  const refRes = await fetch(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: client.client_id,
      refresh_token: tok1.refresh_token,
    }).toString(),
  });
  assert(refRes.status === 200, `Refresh rotation expected 200, got ${refRes.status}`);
  const tok2 = await refRes.json();

  const reuseRes = await fetch(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: client.client_id,
      refresh_token: tok1.refresh_token,
    }).toString(),
  });
  assert(reuseRes.status === 400, `Refresh reuse expected 400, got ${reuseRes.status}`);

  const revokedRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok2.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping" }),
  });
  assert(revokedRes.status === 401, `Revoked family access token expected 401, got ${revokedRes.status}`);

  if (bearerToken) {
    const bearerRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "ping" }),
    });
    assert(bearerRes.status === 200, `Static bearer token expected 200, got ${bearerRes.status}`);
  }

  console.log("PASS: OAuth 2.1 + MCP HTTP self-test succeeded (OAuth implemented and self-tested; Gemini UI unconfirmed).");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
