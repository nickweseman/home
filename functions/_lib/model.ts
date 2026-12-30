import type { Env } from "./env";
import { jsonError } from "./http";

export async function handleModelGet(env: Env): Promise<Response> {
  if (!env.MODEL_BUCKET) {
    return jsonError(404, "NOT_FOUND", "No custom house model bucket configured");
  }

  const obj = await env.MODEL_BUCKET.get("house.glb");
  if (!obj) {
    return jsonError(404, "NOT_FOUND", "Custom house model 'house.glb' not found in bucket");
  }

  const headers = new Headers();
  headers.set("Content-Type", obj.httpMetadata?.contentType || "model/gltf-binary");
  headers.set("Cache-Control", "private, no-cache");
  headers.set("X-Model-Source", "r2");
  if (obj.httpEtag) {
    headers.set("ETag", obj.httpEtag);
  }
  if (typeof obj.size === "number") {
    headers.set("Content-Length", String(obj.size));
  }

  return new Response(obj.body as unknown as BodyInit, {
    status: 200,
    headers,
  });
}
