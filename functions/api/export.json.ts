import { todayChicago } from "../../shared/status";
import type { Env } from "../_lib/env";
import { handleApiError } from "../_lib/http";
import { exportAllJson } from "../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const data = await exportAllJson(env.DB);
    const date = todayChicago();
    return new Response(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="home-export-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
};
