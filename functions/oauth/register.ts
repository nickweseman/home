import type { Env } from "../_lib/env";
import { registerDcrClient } from "../_lib/oauth";

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_client_metadata", error_description: "Invalid JSON body" }, { status: 400 });
  }
  return registerDcrClient(env, request, body);
};
