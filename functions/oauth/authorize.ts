import type { Env } from "../_lib/env";
import { handleAuthorizeGet, handleAuthorizePost } from "../_lib/oauth";

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  return handleAuthorizeGet(env, request);
};

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  return handleAuthorizePost(env, request);
};
