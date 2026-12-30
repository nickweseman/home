import type { Env } from "./_lib/env";
import { handleMcpRequest } from "./_lib/mcp";

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  return handleMcpRequest(env, request);
};

export const onRequestGet: PagesFunction<Env> = async () => {
  return new Response("Method Not Allowed: use POST /mcp with JSON-RPC 2.0", {
    status: 405,
    headers: { Allow: "POST" },
  });
};
