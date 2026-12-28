/**
 * Pattern-based PII redaction for ELR dataset ingest. This is not a
 * guarantee: emails, phones, known workspace names, and names next to
 * signature labels are replaced. Existing production chat traces still go
 * to Langfuse unredacted — this module does not change that path.
 */

const EMAIL_RE =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const PHONE_RE =
  /(?<!\w)(?:\+\d{1,3}[\s.-]*)?(?:\(?\d{2,5}\)?[\s.-]*)?\d{4,5}[\s.-]\d{4,5}(?!\w)/g;

const SIGNATURE_LABEL_RE =
  /\b(Prepared By|Checked By|Approved By|Reviewed By|Verified By|Authorized By|Signed By|Signature)[ \t]*[:\-–]?[ \t]+([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,3})/gi;

export const REDACTION_TOKEN = {
  email: "[REDACTED_EMAIL]",
  phone: "[REDACTED_PHONE]",
  name: "[REDACTED_NAME]",
} as const;

export type RedactOptions = {
  /** Extra names (workspace users) to replace, case-insensitive. */
  knownNames?: readonly string[];
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redactKnownNames(text: string, names: readonly string[]): string {
  const unique = [
    ...new Set(
      names
        .map((name) => name.trim())
        .filter((name) => name.length >= 2)
    ),
  ].toSorted((a, b) => b.length - a.length);
  let out = text;
  for (const name of unique) {
    const re = new RegExp(`\\b${escapeRegExp(name)}\\b`, "gi");
    out = out.replace(re, REDACTION_TOKEN.name);
  }
  return out;
}

export function redactElrText(text: string, options: RedactOptions = {}): string {
  let out = text;
  if (options.knownNames && options.knownNames.length > 0) {
    out = redactKnownNames(out, options.knownNames);
  }
  out = out.replace(EMAIL_RE, REDACTION_TOKEN.email);
  out = out.replace(PHONE_RE, REDACTION_TOKEN.phone);
  out = out.replace(SIGNATURE_LABEL_RE, (_full, label: string) => {
    return `${label}: ${REDACTION_TOKEN.name}`;
  });
  return out;
}

export function redactElrValue(value: unknown, options: RedactOptions = {}): unknown {
  if (typeof value === "string") return redactElrText(value, options);
  if (Array.isArray(value)) {
    return value.map((item) => redactElrValue(item, options));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactElrValue(nested, options);
    }
    return out;
  }
  return value;
}
