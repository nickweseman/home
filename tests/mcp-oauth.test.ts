import type { D1Database } from "@cloudflare/workers-types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sha256Base64Url, sha256Hex } from "../functions/_lib/auth";
import type { Env } from "../functions/_lib/env";
import { handleMcpRequest } from "../functions/_lib/mcp";
import {
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  CSRF_COOKIE_NAME,
  handleAuthorizeGet,
  handleAuthorizePost,
  handleTokenPost,
  registerDcrClient,
} from "../functions/_lib/oauth";
import { createTestDb, type TestDbHandle } from "./helpers/mockD1";

const TEST_BEARER = "test-static-bearer-token-0123456789abcdef";
const TODAY = "2026-12-30";
const NOW = new Date("2026-12-30T16:00:00.000Z");

async function makeEnv(db: D1Database, bearerOverride?: string): Promise<Env> {
  const hash = await sha256Hex(bearerOverride ?? TEST_BEARER);
  return {
    DB: db,
    MCP_BEARER_TOKEN_HASH: hash,
  };
}

function mcpPost(body: unknown, token?: string): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request("https://home.nickweseman.com/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function callTool(env: Env, token: string, name: string, args: Record<string, unknown> = {}, now = NOW) {
  const res = await handleMcpRequest(
    env,
    mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token),
    { now, today: TODAY }
  );
  const json = (await res.json()) as {
    result?: { isError?: boolean; content: Array<{ type: string; text: string }> };
    error?: { code: number; message: string };
  };
  return { status: res.status, headers: res.headers, json };
}

describe("Phase 3 MCP + dual auth (A3.1–A3.5)", () => {
  let handle: TestDbHandle;
  let env: Env;

  beforeEach(async () => {
    handle = createTestDb({ seed: true });
    env = await makeEnv(handle.db);
  });

  afterEach(() => {
    handle.close();
  });

  it("A3.1: auth gate, WWW-Authenticate resource_metadata, initialize, ping, and exact 10 tools", async () => {
    // Unauthenticated -> 401 with resource_metadata
    const noAuth = await handleMcpRequest(env, mcpPost({ jsonrpc: "2.0", id: 1, method: "ping" }), { now: NOW, today: TODAY });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get("WWW-Authenticate")).toContain(
      'resource_metadata="https://home.nickweseman.com/.well-known/oauth-protected-resource"'
    );

    // Wrong bearer -> 401
    const wrongBearer = await handleMcpRequest(env, mcpPost({ jsonrpc: "2.0", id: 1, method: "ping" }, "wrong-token"), {
      now: NOW,
      today: TODAY,
    });
    expect(wrongBearer.status).toBe(401);

    // Correct bearer -> initialize, notifications/initialized, ping, tools/list
    const initRes = await handleMcpRequest(env, mcpPost({ jsonrpc: "2.0", id: 1, method: "initialize" }, TEST_BEARER), {
      now: NOW,
      today: TODAY,
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe("home");

    const notifRes = await handleMcpRequest(
      env,
      mcpPost({ jsonrpc: "2.0", method: "notifications/initialized" }, TEST_BEARER),
      { now: NOW, today: TODAY }
    );
    expect(notifRes.status).toBe(202);

    const pingRes = await handleMcpRequest(env, mcpPost({ jsonrpc: "2.0", id: 2, method: "ping" }, TEST_BEARER), {
      now: NOW,
      today: TODAY,
    });
    expect(pingRes.status).toBe(200);
    expect(await pingRes.json()).toEqual({ jsonrpc: "2.0", id: 2, result: {} });

    const listRes = await handleMcpRequest(env, mcpPost({ jsonrpc: "2.0", id: 3, method: "tools/list" }, TEST_BEARER), {
      now: NOW,
      today: TODAY,
    });
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toEqual([
      "list_assets",
      "get_asset",
      "get_maintenance_summary",
      "list_service_history",
      "list_watch_items",
      "list_maintenance_rules",
      "upsert_asset",
      "log_service_entry",
      "upsert_watch_item",
      "upsert_maintenance_rule",
    ]);
  });

  it("A3.2: all 6 read tools return seeded data; get_asset partial match and ambiguity error", async () => {
    const assetsRes = await callTool(env, TEST_BEARER, "list_assets");
    expect(JSON.parse(assetsRes.json.result!.content[0].text)).toHaveLength(22);

    // Exact id
    const exact = await callTool(env, TEST_BEARER, "get_asset", { asset_id: "water-heater" });
    expect(JSON.parse(exact.json.result!.content[0].text).id).toBe("water-heater");

    // Unambiguous partial name
    const partial = await callTool(env, TEST_BEARER, "get_asset", { asset_id: "Rachio" });
    expect(JSON.parse(partial.json.result!.content[0].text).id).toBe("rachio-sprinkler");

    // Ambiguous partial name lists candidates
    const ambig = await callTool(env, TEST_BEARER, "get_asset", { asset_id: "water" });
    expect(ambig.json.result!.isError).toBe(true);
    const errText = ambig.json.result!.content[0].text;
    expect(errText).toContain("water-heater");
    expect(errText).toContain("main-water-shutoff");
    expect(errText).toContain("yolink-water-sensor");

    // Maintenance summary
    const summaryRes = await callTool(env, TEST_BEARER, "get_maintenance_summary", { status_filter: "unknown" });
    expect(JSON.parse(summaryRes.json.result!.content[0].text).rule_count).toBe(13);

    const needsAttn = await callTool(env, TEST_BEARER, "get_maintenance_summary", { status_filter: "needs_attention" });
    expect(JSON.parse(needsAttn.json.result!.content[0].text).rule_count).toBe(0);

    // History, watch, rules
    const hist = await callTool(env, TEST_BEARER, "list_service_history");
    expect(JSON.parse(hist.json.result!.content[0].text).entries).toHaveLength(0);

    const watch = await callTool(env, TEST_BEARER, "list_watch_items");
    expect(JSON.parse(watch.json.result!.content[0].text)).toHaveLength(0);

    const rules = await callTool(env, TEST_BEARER, "list_maintenance_rules", { asset_id: "hvac-system" });
    expect(JSON.parse(rules.json.result!.content[0].text)).toHaveLength(2);
  });

  it("A3.3: write tool round-trips (upsert_asset, log_service_entry, upsert_watch_item, upsert_maintenance_rule)", async () => {
    // upsert_asset create + update
    const created = await callTool(env, TEST_BEARER, "upsert_asset", {
      name: "Dehumidifier",
      category: "appliance",
      room: "basement",
    });
    const createdAsset = JSON.parse(created.json.result!.content[0].text);
    expect(createdAsset.id).toBe("dehumidifier");

    const updated = await callTool(env, TEST_BEARER, "upsert_asset", {
      id: "dehumidifier",
      name: "Basement Dehumidifier",
      category: "appliance",
      manufacturer: "Aprilaire",
    });
    expect(JSON.parse(updated.json.result!.content[0].text).manufacturer).toBe("Aprilaire");

    // log_service_entry matching rule flips status to ok and converts cost_dollars to cost_cents
    const matched = await callTool(env, TEST_BEARER, "log_service_entry", {
      asset_id: "water-heater",
      task: "Flushed tank",
      service_date: "2026-12-20",
      category_key: "flush",
      cost_dollars: 89.95,
      provider: "DIY",
    });
    const matchedData = JSON.parse(matched.json.result!.content[0].text);
    expect(matchedData.entry.cost_cents).toBe(8995);
    expect(matchedData.matched_rule.status).toBe("ok");
    expect(matchedData.warning).toBeNull();

    // unmatched category returns warning
    const unmatched = await callTool(env, TEST_BEARER, "log_service_entry", {
      asset_id: "water-heater",
      task: "Replaced flex line",
      service_date: "2026-12-25",
      category_key: "flex_line_misc",
    });
    const unmatchedData = JSON.parse(unmatched.json.result!.content[0].text);
    expect(unmatchedData.matched_rule).toBeNull();
    expect(unmatchedData.warning).toContain("flex_line_misc");

    // upsert_watch_item create + resolve
    const wCreate = await callTool(env, TEST_BEARER, "upsert_watch_item", {
      asset_id: "water-heater",
      title: "Minor anode corrosion",
      severity: "low",
    });
    const wItem = JSON.parse(wCreate.json.result!.content[0].text);
    expect(wItem.status).toBe("open");

    const wResolve = await callTool(env, TEST_BEARER, "upsert_watch_item", {
      id: wItem.id,
      asset_id: "water-heater",
      title: "Minor anode corrosion",
      status: "resolved",
    });
    expect(JSON.parse(wResolve.json.result!.content[0].text).resolved_date).toBe(TODAY);

    // upsert_maintenance_rule create + update
    const rCreate = await callTool(env, TEST_BEARER, "upsert_maintenance_rule", {
      asset_id: "dehumidifier",
      category_key: "filter_wash",
      title: "Wash dehumidifier filter",
      interval_months: 6,
      baseline_date: "2026-10-01",
    });
    const rule = JSON.parse(rCreate.json.result!.content[0].text);
    expect(rule.status).toBe("ok");
    expect(rule.next_due).toBe("2027-04-01");
  });

  it("A3.4 & A3.5: full OAuth 2.1 flow, PKCE, scope enforcement, refresh rotation/reuse revocation, and bearer independence", async () => {
    // Discovery documents use custom domain
    const prm = buildProtectedResourceMetadata(env);
    expect(prm.resource).toBe("https://home.nickweseman.com/mcp");
    expect(prm.authorization_servers).toEqual(["https://home.nickweseman.com"]);

    const asMeta = buildAuthorizationServerMetadata(env);
    expect(asMeta.issuer).toBe("https://home.nickweseman.com");
    expect(asMeta.code_challenge_methods_supported).toEqual(["S256"]);

    // 1. DCR registration
    const regRes = await registerDcrClient(
      env,
      new Request("https://home.nickweseman.com/oauth/register", { method: "POST" }),
      { client_name: "Test Gemini Client", redirect_uris: ["https://client.example/cb"], token_endpoint_auth_method: "none" },
      NOW
    );
    expect(regRes.status).toBe(201);
    const client = (await regRes.json()) as { client_id: string };
    expect(client.client_id).toMatch(/^dcr_/);

    // 2. Plain PKCE rejected
    const plainRes = await handleAuthorizeGet(
      env,
      new Request(
        `https://home.nickweseman.com/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=https://client.example/cb&code_challenge=abc&code_challenge_method=plain`
      )
    );
    expect(plainRes.status).toBe(400);

    // 3. Valid GET authorize renders consent + CSRF cookie
    const verifier = "pkce-verifier-string-with-sufficient-entropy-0123456789";
    const challenge = await sha256Base64Url(verifier);
    const authGet = await handleAuthorizeGet(
      env,
      new Request(
        `https://home.nickweseman.com/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent("https://client.example/cb")}&code_challenge=${challenge}&code_challenge_method=S256&scope=home:read%20home:write&state=xyz`
      )
    );
    expect(authGet.status).toBe(200);
    const html = await authGet.text();
    const csrfMatch = /name="_csrf" value="([^"]+)"/.exec(html);
    expect(csrfMatch).not.toBeNull();
    const csrf = csrfMatch![1];

    // CSRF mismatch rejected 403
    const badForm = new FormData();
    badForm.set("_csrf", "wrong");
    badForm.set("client_id", client.client_id);
    badForm.set("redirect_uri", "https://client.example/cb");
    badForm.set("code_challenge", challenge);
    badForm.set("code_challenge_method", "S256");
    badForm.set("decision", "approve");
    const badPost = await handleAuthorizePost(
      env,
      new Request("https://home.nickweseman.com/oauth/authorize", {
        method: "POST",
        headers: { Cookie: `${CSRF_COOKIE_NAME}=${csrf}` },
        body: badForm,
      }),
      NOW
    );
    expect(badPost.status).toBe(403);

    // 4. Approve read-only grant (default: home:read only)
    const form = new FormData();
    form.set("_csrf", csrf);
    form.set("client_id", client.client_id);
    form.set("redirect_uri", "https://client.example/cb");
    form.set("code_challenge", challenge);
    form.set("code_challenge_method", "S256");
    form.set("state", "xyz");
    form.set("decision", "approve");
    form.append("scope", "home:read");
    const authPost = await handleAuthorizePost(
      env,
      new Request("https://home.nickweseman.com/oauth/authorize", {
        method: "POST",
        headers: { Cookie: `${CSRF_COOKIE_NAME}=${csrf}` },
        body: form,
      }),
      NOW
    );
    expect(authPost.status).toBe(302);
    const loc = new URL(authPost.headers.get("Location")!);
    const code = loc.searchParams.get("code")!;
    expect(loc.searchParams.get("state")).toBe("xyz");
    expect(code).toBeTruthy();

    // 5. Exchange code for tokens
    const tokenRes = await handleTokenPost(
      env,
      new Request("https://home.nickweseman.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: client.client_id,
          redirect_uri: "https://client.example/cb",
          code,
          code_verifier: verifier,
        }).toString(),
      }),
      NOW
    );
    expect(tokenRes.status).toBe(200);
    const pair1 = (await tokenRes.json()) as { access_token: string; refresh_token: string; scope: string };
    expect(pair1.scope).toBe("home:read");

    // Code reuse rejected
    const reuseCode = await handleTokenPost(
      env,
      new Request("https://home.nickweseman.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: client.client_id,
          redirect_uri: "https://client.example/cb",
          code,
          code_verifier: verifier,
        }).toString(),
      }),
      NOW
    );
    expect(reuseCode.status).toBe(400);

    // 6. Read tool succeeds with home:read token; write tool rejected 403
    const readOk = await callTool(env, pair1.access_token, "list_assets");
    expect(readOk.status).toBe(200);
    expect(JSON.parse(readOk.json.result!.content[0].text)).toHaveLength(22);

    const writeDenied = await callTool(env, pair1.access_token, "upsert_asset", {
      name: "Blocked Write",
      category: "smart",
    });
    expect(writeDenied.status).toBe(403);
    expect(writeDenied.headers.get("WWW-Authenticate")).toContain("insufficient_scope");

    // 7. Expired token rejected (2 hours later)
    const twoHoursLater = new Date(NOW.getTime() + 2 * 60 * 60 * 1000);
    const expiredRes = await callTool(env, pair1.access_token, "list_assets", {}, twoHoursLater);
    expect(expiredRes.status).toBe(401);

    // 8. Wrong audience rejected
    const wrongAudEnv: Env = { ...env, PUBLIC_ORIGIN: "https://other.example.com" };
    const wrongAudRes = await callTool(wrongAudEnv, pair1.access_token, "list_assets");
    expect(wrongAudRes.status).toBe(401);

    // 9. Refresh rotation works
    const refresh1 = await handleTokenPost(
      env,
      new Request("https://home.nickweseman.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: client.client_id,
          refresh_token: pair1.refresh_token,
        }).toString(),
      }),
      NOW
    );
    expect(refresh1.status).toBe(200);
    const pair2 = (await refresh1.json()) as { access_token: string; refresh_token: string };
    expect(pair2.access_token).not.toBe(pair1.access_token);

    // New access token works
    const readWithPair2 = await callTool(env, pair2.access_token, "list_assets");
    expect(readWithPair2.status).toBe(200);

    // 10. Reusing OLD refresh token revokes the entire family (including pair2!)
    const reuseRefresh = await handleTokenPost(
      env,
      new Request("https://home.nickweseman.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: client.client_id,
          refresh_token: pair1.refresh_token,
        }).toString(),
      }),
      NOW
    );
    expect(reuseRefresh.status).toBe(400);

    const revokedPair2 = await callTool(env, pair2.access_token, "list_assets");
    expect(revokedPair2.status).toBe(401);

    // 11. A3.5: Bearer path is completely unaffected by OAuth revocation
    handle.runSql("DELETE FROM oauth_tokens; DELETE FROM oauth_codes;");
    const bearerStillWorks = await callTool(env, TEST_BEARER, "list_assets");
    expect(bearerStillWorks.status).toBe(200);
  });
});
