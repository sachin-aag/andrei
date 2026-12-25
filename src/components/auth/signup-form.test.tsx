// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupForm } from "@/components/auth/signup-form";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "@/lib/signup/config";

vi.mock("next/link", () => ({
  default: function MockLink({
    children,
    href,
    ...rest
  }: {
    children: ReactNode;
    href: string;
  }) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.stubGlobal("ResizeObserver", ResizeObserverMock);

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("SignupForm consents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          type: "verification_sent",
          message: "Please check your email.",
        })
      )
    );
  });

  it("renders required tos, optional marketing, PHI disclaimer, and live policy links", () => {
    render(<SignupForm />);

    expect(screen.getByText("Consents")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(
      screen.getByText(
        /confirm I'm 18\+ registering for business use, and accept account emails and 12-month inactivity deletion/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy, confirm i'm 18\+ registering for business use/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: /send me product updates and regulatory news from andrei health \(optional\)/i,
      })
    ).not.toBeChecked();
    expect(
      screen.getByText(
        /your data is never used to train ai models\. please do not upload protected health information \(phi\)\./i
      )
    ).toBeInTheDocument();

    const terms = screen.getByRole("link", { name: "Terms of Service" });
    const privacy = screen.getByRole("link", { name: "Privacy Policy" });
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(terms).toHaveAttribute("href", TERMS_OF_SERVICE_URL);
    expect(privacy).toHaveAttribute("href", PRIVACY_POLICY_URL);
  });

  it("enables submit after required tos even when marketing is unchecked", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    const submit = screen.getByRole("button", { name: /create free account/i });
    expect(submit).toBeDisabled();

    await user.click(
      screen.getByRole("checkbox", {
        name: /send me product updates and regulatory news/i,
      })
    );
    expect(submit).toBeDisabled();

    await user.click(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy/i,
      })
    );
    expect(submit).toBeEnabled();
  });

  it("posts tos true and marketing false by default", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
    await user.type(screen.getByLabelText(/work email/i), "jane@acmepharma.com");
    await user.type(screen.getByLabelText(/^password/i), "TempPass123!");
    await user.type(screen.getByLabelText(/confirm password/i), "TempPass123!");

    await user.click(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy/i,
      })
    );

    await user.click(screen.getByRole("button", { name: /create free account/i }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });

    const [, options] = vi.mocked(fetch).mock.calls[0] ?? [];
    const body = JSON.parse(String((options as RequestInit).body));
    expect(body.consents).toEqual({
      tos: true,
      marketing: false,
    });
  });

  it("posts marketing true when the optional checkbox is checked", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
    await user.type(screen.getByLabelText(/work email/i), "jane@acmepharma.com");
    await user.type(screen.getByLabelText(/^password/i), "TempPass123!");
    await user.type(screen.getByLabelText(/confirm password/i), "TempPass123!");

    await user.click(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy/i,
      })
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: /send me product updates and regulatory news/i,
      })
    );

    await user.click(screen.getByRole("button", { name: /create free account/i }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });

    const [, options] = vi.mocked(fetch).mock.calls[0] ?? [];
    const body = JSON.parse(String((options as RequestInit).body));
    expect(body.consents).toEqual({
      tos: true,
      marketing: true,
    });
  });

  it("does not toggle the Terms checkbox when the policy link is clicked", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    const checkbox = screen.getByRole("checkbox", {
      name: /i agree to the terms of service and privacy policy/i,
    });
    expect(checkbox).not.toBeChecked();

    await user.click(screen.getByRole("link", { name: "Terms of Service" }));
    expect(checkbox).not.toBeChecked();

    await user.click(screen.getByRole("link", { name: "Privacy Policy" }));
    expect(checkbox).not.toBeChecked();
  });
});
