import { describe, expect, it } from "vitest";
import { REDACTION_TOKEN, redactElrText, redactElrValue } from "./redact";

describe("redactElrText", () => {
  it("replaces emails and phone numbers", () => {
    expect(
      redactElrText("Contact jane.doe@mjbiopharm.com or +91 98765 43210.")
    ).toBe(
      `Contact ${REDACTION_TOKEN.email} or ${REDACTION_TOKEN.phone}.`
    );
  });

  it("replaces names next to signature labels", () => {
    const out = redactElrText(
      "Prepared By: Amit Sharma\nChecked By Ravi Kumar\nApproved By: Priya Nair"
    );
    expect(out).toContain(`Prepared By: ${REDACTION_TOKEN.name}`);
    expect(out).toContain(`Checked By: ${REDACTION_TOKEN.name}`);
    expect(out).toContain(`Approved By: ${REDACTION_TOKEN.name}`);
    expect(out).not.toContain("Amit Sharma");
  });

  it("replaces known workspace names anywhere", () => {
    expect(
      redactElrText("Bhargav Patel drafted the PQ row.", {
        knownNames: ["Bhargav Patel"],
      })
    ).toBe(`${REDACTION_TOKEN.name} drafted the PQ row.`);
  });

  it("does not invent redactions for document numbers", () => {
    const text = "PQR-24-PR-042 Effective Date 29/06/24";
    expect(redactElrText(text)).toBe(text);
  });

  it("walks nested objects used as dataset payloads", () => {
    const out = redactElrValue({
      userRequest: "email me at qa@example.com",
      citedPageEvidence: [{ text: "Prepared By: Amit Sharma" }],
    }) as {
      userRequest: string;
      citedPageEvidence: Array<{ text: string }>;
    };
    expect(out.userRequest).toContain(REDACTION_TOKEN.email);
    expect(out.citedPageEvidence[0]?.text).toContain(REDACTION_TOKEN.name);
  });
});
