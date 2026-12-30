import type { Env } from "../../_lib/env";
import { handleApiError, readJsonBody } from "../../_lib/http";
import { deleteWatchItem, updateWatchItem } from "../../_lib/repo";

export const onRequestPatch: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const watchId = String(params.watchId ?? "");
    const body = await readJsonBody(request);
    const updated = await updateWatchItem(env.DB, watchId, body);
    return Response.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ env, params }) => {
  try {
    const watchId = String(params.watchId ?? "");
    const result = await deleteWatchItem(env.DB, watchId);
    return Response.json(result);
  } catch (err) {
    return handleApiError(err);
  }
};
