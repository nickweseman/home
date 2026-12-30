import type { Env } from "../_lib/env";
import { handleTokenPost } from "../_lib/oauth";

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  return handleTokenPost(env, request);
};
