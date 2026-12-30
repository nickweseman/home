import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { handleModelGet } from "../functions/_lib/model";
import { listAssets } from "../functions/_lib/repo";
import { createTestDb } from "./helpers/mockD1";

function extractGlbNodeNames(glbBuffer: Buffer): string[] {
  const magic = glbBuffer.readUInt32LE(0);
  expect(magic).toBe(0x46546c67); // "glTF"
  const version = glbBuffer.readUInt32LE(4);
  expect(version).toBe(2);
  const jsonLength = glbBuffer.readUInt32LE(12);
  const jsonType = glbBuffer.readUInt32LE(16);
  expect(jsonType).toBe(0x4e4f534a); // "JSON"
  const jsonStr = glbBuffer.subarray(20, 20 + jsonLength).toString("utf8");
  const gltf = JSON.parse(jsonStr) as { nodes?: Array<{ name?: string }> };
  return (gltf.nodes ?? []).map((n) => n.name ?? "").filter(Boolean);
}

describe("Phase 5 3D placeholder GLB and /api/model.glb route (A5.1, A5.6)", () => {
  it("A5.1: public/models/house.glb contains exact named nodes for all 22 seeded assets", async () => {
    const handle = createTestDb({ seed: true });
    try {
      const seeded = await listAssets(handle.db, { include_archived: true });
      expect(seeded).toHaveLength(22);

      const glbPath = resolve("public/models/house.glb");
      const glb = readFileSync(glbPath);
      const nodeNames = new Set(extractGlbNodeNames(glb));

      const missing = seeded
        .map((a) => a.model_object_name)
        .filter((name) => !nodeNames.has(name));
      expect(missing).toEqual([]);
    } finally {
      handle.close();
    }
  });

  it("A5.6: GET /api/model.glb returns 404 when R2 unbound or missing, and 200 GLB bytes when present", async () => {
    const makeEnv = (bucket?: unknown) => ({ DB: {} as never, MODEL_BUCKET: bucket as never });

    // Unbound -> 404
    const resUnbound = await handleModelGet(makeEnv(undefined));
    expect(resUnbound.status).toBe(404);

    // Bound but object missing -> 404
    const resMissing = await handleModelGet(makeEnv({ get: async () => null }));
    expect(resMissing.status).toBe(404);

    // Bound and object present -> 200 with model/gltf-binary + X-Model-Source: r2
    const sampleBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const resFound = await handleModelGet(
      makeEnv({
        get: async (key: string) =>
          key === "house.glb"
            ? {
                body: sampleBytes,
                size: sampleBytes.byteLength,
                httpEtag: '"test-etag"',
                httpMetadata: { contentType: "model/gltf-binary" },
              }
            : null,
      })
    );
    expect(resFound.status).toBe(200);
    expect(resFound.headers.get("Content-Type")).toBe("model/gltf-binary");
    expect(resFound.headers.get("X-Model-Source")).toBe("r2");
    const out = new Uint8Array(await resFound.arrayBuffer());
    expect(Array.from(out)).toEqual(Array.from(sampleBytes));
  });
});
