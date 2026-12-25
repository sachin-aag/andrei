// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PolicyDocumentLink } from "@/components/auth/policy-document-link";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "@/lib/signup/config";

describe("PolicyDocumentLink", () => {
  it("opens the live Terms and Privacy URLs in a new tab", () => {
    render(
      <>
        <PolicyDocumentLink href={TERMS_OF_SERVICE_URL}>
          Terms of Service
        </PolicyDocumentLink>
        <PolicyDocumentLink href={PRIVACY_POLICY_URL}>
          Privacy Policy
        </PolicyDocumentLink>
      </>
    );

    const terms = screen.getByRole("link", { name: "Terms of Service" });
    const privacy = screen.getByRole("link", { name: "Privacy Policy" });
    expect(terms).toHaveAttribute("href", "https://www.andreihealth.com/terms.html");
    expect(privacy).toHaveAttribute("href", "https://www.andreihealth.com/privacy.html");
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });
});
