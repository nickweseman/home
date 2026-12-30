import { BUILD_SHA } from "../../shared/buildMeta";
import type { Env } from "../_lib/env";

export const onRequestGet: PagesFunction<Env> = async () => {
  return Response.json({
    ok: true,
    version: BUILD_SHA,
  });
};
