import type { Env } from "../../_lib/env";
import { handleApiError, readJsonBody } from "../../_lib/http";
import { createAsset, listAssets } from "../../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  try {
    const url = new URL(request.url);
    const includeArchivedRaw = url.searchParams.get("include_archived");
    const include_archived = includeArchivedRaw === "1" || includeArchivedRaw === "true";
    const assets = await listAssets(env.DB, {
      status: url.searchParams.get("status"),
      category: url.searchParams.get("category"),
      room: url.searchParams.get("room"),
      q: url.searchParams.get("q"),
      include_archived,
    });
    return Response.json(assets);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  try {
    const body = await readJsonBody(request);
    const created = await createAsset(env.DB, body);
    return Response.json(created, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
};
