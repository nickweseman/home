import type { Env } from "../../_lib/env";
import { handleApiError, readJsonBody } from "../../_lib/http";
import { deleteServiceEntry, updateServiceEntry } from "../../_lib/repo";

export const onRequestPatch: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const entryId = String(params.entryId ?? "");
    const body = await readJsonBody(request);
    const updated = await updateServiceEntry(env.DB, entryId, body);
    return Response.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ env, params }) => {
  try {
    const entryId = String(params.entryId ?? "");
    const result = await deleteServiceEntry(env.DB, entryId);
    return Response.json(result);
  } catch (err) {
    return handleApiError(err);
  }
};
