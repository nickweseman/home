import type { Env } from "../../_lib/env";
import { handleApiError, readJsonBody } from "../../_lib/http";
import { deleteRule, updateRule } from "../../_lib/repo";

export const onRequestPatch: PagesFunction<Env> = async ({ env, params, request }) => {
  try {
    const ruleId = String(params.ruleId ?? "");
    const body = await readJsonBody(request);
    const updated = await updateRule(env.DB, ruleId, body);
    return Response.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ env, params }) => {
  try {
    const ruleId = String(params.ruleId ?? "");
    const result = await deleteRule(env.DB, ruleId);
    return Response.json(result);
  } catch (err) {
    return handleApiError(err);
  }
};
