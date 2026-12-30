import { todayChicago } from "../../shared/status";
import type { Env } from "../_lib/env";
import { handleApiError } from "../_lib/http";
import { exportHistoryCsv } from "../_lib/repo";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const csv = await exportHistoryCsv(env.DB);
    const date = todayChicago();
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="home-service-history-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
};
