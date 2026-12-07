import { NextResponse } from "next/server";
import { isDossiersEnabled } from "@/lib/customers/packs";

/** Dossier routes 404 on packs without the feature (pack identity, not a flag). */
export function dossiersDisabledResponse(): NextResponse | null {
  return isDossiersEnabled()
    ? null
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status });
}
