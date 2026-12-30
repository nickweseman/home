import type { Env } from "../_lib/env";
import { handleApiError } from "../_lib/http";
import { listHistory } from "../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  try {
    const url = new URL(request.url);
    const limitParam = url.searchParams.get("limit");
    const offsetParam = url.searchParams.get("offset");
    const data = await listHistory(env.DB, {
      asset_id: url.searchParams.get("asset_id"),
      category_key: url.searchParams.get("category_key"),
      year: url.searchParams.get("year"),
      q: url.searchParams.get("q"),
      limit: limitParam ? Number(limitParam) : undefined,
      offset: offsetParam ? Number(offsetParam) : undefined,
    });
    return Response.json(data);
  } catch (err) {
    return handleApiError(err);
  }
};
