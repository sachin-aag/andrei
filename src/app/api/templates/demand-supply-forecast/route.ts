import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isDocumentTemplatesEnabled } from "@/lib/customers/packs";
import { FORECAST_XLSX_FILENAME } from "@/lib/supply-chain/demand-supply-forecast";
import { buildDemandSupplyForecastXlsx } from "@/lib/supply-chain/demand-supply-forecast-xlsx";

export const runtime = "nodejs";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "engineer" || !isDocumentTemplatesEnabled()) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const bytes = await buildDemandSupplyForecastXlsx();
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${FORECAST_XLSX_FILENAME}"`,
    },
  });
}
