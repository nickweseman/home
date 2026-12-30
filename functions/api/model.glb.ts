import type { Env } from "../_lib/env";
import { handleModelGet } from "../_lib/model";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  return handleModelGet(env);
};
