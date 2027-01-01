import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportAllJson } from "../functions/_lib/repo";
import { onRequestDelete, onRequestGet, onRequestPut } from "../functions/api/house-layout";
import type { HouseLayout } from "../shared/types";
import { defaultHouseConfig } from "../src/house3d/config";
import { createTestDb, type TestDbHandle } from "./helpers/mockD1";

describe("private house layout API", () => {
  let handle: TestDbHandle;
  beforeEach(() => { handle = createTestDb(); });
  afterEach(() => { handle.close(); });

  type Handler = typeof onRequestGet;
  const call = async (h: Handler, method: string, body?: unknown, query = "") => {
    const request = new Request(`http://localhost/api/house-layout${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await h({ env: { DB: handle.db }, request } as unknown as Parameters<Handler>[0]);
    return { status: res.status, cache: res.headers.get("Cache-Control"), body: (await res.json()) as { layout: HouseLayout } };
  };
  const put = (config: unknown, base: unknown) => call(onRequestPut, "PUT", { config, base_revision: base });
  const named = (name: string) => ({ ...defaultHouseConfig(), name });

  it("starts empty, then saves and reads back the same layout", async () => {
    expect((await call(onRequestGet, "GET")).body.layout).toBeNull();
    const saved = await put(named("Mine"), null);
    expect(saved.status).toBe(200);
    const read = await call(onRequestGet, "GET");
    expect(read.body.layout).toEqual(saved.body.layout);
    expect(read.body.layout.config).toEqual(named("Mine"));
    expect(read.cache).toBe("no-store");
  });
  it("refuses a stale save and keeps the newer layout", async () => {
    const first = (await put(named("One"), null)).body.layout.revision;
    expect((await put(named("Two"), first)).status).toBe(200);
    expect((await put(named("Stale"), first)).status).toBe(409);
    expect((await put(named("Stale"), null)).status).toBe(409);
    expect((await call(onRequestGet, "GET")).body.layout.config).toEqual(named("Two"));
  });
  it("rejects a bad config or revision without storing anything", async () => {
    expect((await put({ rooms: "no" }, null)).status).toBe(400);
    expect((await put(named("x"), 3)).status).toBe(400);
    expect((await put({ ...defaultHouseConfig(), name: "x".repeat(300_000) }, null)).status).toBe(400);
    expect((await call(onRequestGet, "GET")).body.layout).toBeNull();
  });
  it("deletes only the revision the caller saw, and never reuses one", async () => {
    const first = (await put(named("One"), null)).body.layout.revision;
    expect((await call(onRequestDelete, "DELETE")).status).toBe(400);
    expect((await call(onRequestDelete, "DELETE", undefined, "?revision=other")).status).toBe(409);
    expect((await call(onRequestDelete, "DELETE", undefined, `?revision=${first}`)).status).toBe(200);
    await put(named("New"), null);
    expect((await put(named("Stale"), first)).status).toBe(409);
  });
  it("is part of the JSON backup", async () => {
    expect((await exportAllJson(handle.db)).house_layout).toBeNull();
    await put(named("Mine"), null);
    expect((await exportAllJson(handle.db)).house_layout?.config).toEqual(named("Mine"));
  });
});
