import type { Env } from "../_lib/env";
import { handleHouseLayout } from "../_lib/houseLayout";

export const onRequestGet: PagesFunction<Env> = ({ env, request }) => handleHouseLayout(env, request);
export const onRequestPut: PagesFunction<Env> = ({ env, request }) => handleHouseLayout(env, request);
export const onRequestDelete: PagesFunction<Env> = ({ env, request }) => handleHouseLayout(env, request);
