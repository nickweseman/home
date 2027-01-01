import type { PagesFunction } from "@cloudflare/workers-types";
import type { Env } from "../_lib/env";
import { deleteHouseLayout, getHouseLayout, saveHouseLayout } from "../_lib/houseLayout";
import { handleApiError, readJsonBody } from "../_lib/http";

const headers = { "Cache-Control": "no-store" };

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    return Response.json({ layout: await getHouseLayout(env.DB) }, { headers });
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestPut: PagesFunction<Env> = async ({ env, request }) => {
  try {
    return Response.json({ layout: await saveHouseLayout(env.DB, await readJsonBody(request)) }, { headers });
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ env, request }) => {
  try {
    await deleteHouseLayout(env.DB, new URL(request.url).searchParams.get("revision"));
    return Response.json({ layout: null }, { headers });
  } catch (err) {
    return handleApiError(err);
  }
};
