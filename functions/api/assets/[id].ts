import type { Env } from "../../_lib/env";
import { handleApiError, readJsonBody } from "../../_lib/http";
import { deleteAsset, getAssetDetail, updateAsset } from "../../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const id = String(params.id ?? "");
    const url = new URL(request.url);
    const limitParam = url.searchParams.get("history_limit");
    const historyLimit = limitParam ? Number(limitParam) : 100;
    const detail = await getAssetDetail(env.DB, id, Number.isFinite(historyLimit) ? historyLimit : 100);
    return Response.json(detail);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestPatch: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const id = String(params.id ?? "");
    const body = await readJsonBody(request);
    const updated = await updateAsset(env.DB, id, body);
    return Response.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ env, params }) => {
  try {
    const id = String(params.id ?? "");
    const result = await deleteAsset(env.DB, id);
    return Response.json(result);
  } catch (err) {
    return handleApiError(err);
  }
};
