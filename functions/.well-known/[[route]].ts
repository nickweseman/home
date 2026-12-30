import type { Env } from "../_lib/env";
import { buildAuthorizationServerMetadata, buildProtectedResourceMetadata } from "../_lib/oauth";

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const segments = Array.isArray(params.route)
    ? params.route
    : params.route
      ? [String(params.route)]
      : [];
  const joined = segments.join("/");

  if (joined === "oauth-protected-resource" || joined === "oauth-protected-resource/mcp") {
    return Response.json(buildProtectedResourceMetadata(env), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (joined === "oauth-authorization-server") {
    return Response.json(buildAuthorizationServerMetadata(env), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  return new Response("Not Found", { status: 404 });
};
