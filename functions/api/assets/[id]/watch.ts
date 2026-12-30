import type { Env } from "../../../_lib/env";
import { handleApiError, readJsonBody } from "../../../_lib/http";
import { createWatchItem } from "../../../_lib/repo";

export const onRequestPost: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const assetId = String(params.id ?? "");
    const body = await readJsonBody(request);
    const created = await createWatchItem(env.DB, assetId, body);
    return Response.json(created, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
};
