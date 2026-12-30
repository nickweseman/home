import type { Env } from "../_lib/env";
import { handleApiError } from "../_lib/http";
import { getSummary } from "../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const data = await getSummary(env.DB);
    return Response.json(data);
  } catch (err) {
    return handleApiError(err);
  }
};
