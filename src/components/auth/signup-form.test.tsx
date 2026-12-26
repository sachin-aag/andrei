// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupForm } from "@/components/auth/signup-form";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "@/lib/signup/config";
import { emailValidationErrorMessage } from "@/lib/signup/email-validation";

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

function mockFetch(options?: {
  checkEmail?: (email: string) => unknown;
}) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/signup/check-email")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { email?: string };
      const payload =
        options?.checkEmail?.(body.email ?? "") ?? { available: true };
      const status =
        payload && typeof payload === "object" && "status" in payload
          ? Number((payload as { status: number }).status)
          : 200;
      if (status !== 200) {
        return jsonResponse(
          { error: "Too many requests. Please try again shortly." },
          { status }
        );
      }
      return jsonResponse(payload);
    }
    return jsonResponse({
      type: "verification_sent",
      message: "Please check your email.",
    });
  });
}

function signupPostBody() {
  const call = vi
    .mocked(fetch)
    .mock.calls.find(([url]) => String(url) === "/api/signup");
  expect(call).toBeDefined();
  const [, options] = call ?? [];
  return JSON.parse(String((options as RequestInit).body));
}

async function fillIdentity(
  user: ReturnType<typeof userEvent.setup>,
  options?: { email?: string; phone?: string }
) {
  await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
  await user.type(
    screen.getByLabelText(/work email/i),
    options?.email ?? "jane@acmepharma.com"
  );
  await user.type(
    screen.getByLabelText(/phone number/i),
    options?.phone ?? "+1 555 123 4567"
  );
  await user.type(screen.getByLabelText(/^password/i), "TempPass123!");
  await user.type(screen.getByLabelText(/confirm password/i), "TempPass123!");
}

describe("SignupForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockFetch());
  });

  it("renders required tos, optional marketing, AI-training disclaimer, and live policy links", () => {
    render(<SignupForm />);

    expect(screen.getByText("Consents")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(
      screen.getByText(/and confirm I'm registering for business use\./i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy and confirm i'm registering for business use/i,
      })
    ).toHaveAttribute("aria-required", "true");
    expect(
      screen.getByText("*", { selector: "label[for='tos'] span" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: /send me product updates and regulatory news from andrei health \(optional\)/i,
      })
    ).not.toBeChecked();
    expect(
      screen.getByText("Your data is never used to train AI models.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/phone number/i)).toHaveAttribute("type", "tel");
    expect(screen.getByLabelText(/phone number/i)).toHaveAttribute(
      "autocomplete",
      "tel"
    );
    expect(screen.getByLabelText(/phone number/i)).toHaveAttribute(
      "placeholder",
      "+1 555 123 4567"
    );

    const terms = screen.getByRole("link", { name: "Terms of Service" });
    const privacy = screen.getByRole("link", { name: "Privacy Policy" });
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(terms).toHaveAttribute("href", TERMS_OF_SERVICE_URL);
    expect(privacy).toHaveAttribute("href", PRIVACY_POLICY_URL);
  });

  it("keeps submit disabled until phone, tos, and a valid work email are in place", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    const submit = screen.getByRole("button", { name: /create free account/i });
    expect(submit).toBeDisabled();

    await user.click(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy/i,
      })
    );
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/phone number/i), "+1 555 123 4567");
    expect(submit).toBeEnabled();

    await user.type(screen.getByLabelText(/work email/i), "jane@gmail.com");
    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent(emailValidationErrorMessage("consumer_domain"));
    expect(submit).toBeDisabled();
  });

  it("shows an inline already-registered error with a sign-in link", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetch({
        checkEmail: () => ({
          available: false,
          reason: "registered",
          error: "This email is already registered. Sign in instead.",
        }),
      })
    );
    const user = userEvent.setup();
    render(<SignupForm />);

    await user.type(screen.getByLabelText(/work email/i), "jane@acmepharma.com");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/already registered/i);
    expect(within(alert).getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "href",
      "/login"
    );
    expect(
      screen.getByRole("button", { name: /create free account/i })
    ).toBeDisabled();
  });

  it("posts phone with tos true and marketing false by default", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    await fillIdentity(user);
    await user.click(
      screen.getByRole("checkbox", {
        name: /i agree to the terms of service and privacy policy/i,
      })
    );

    await user.click(screen.getByRole("button", { name: /create free account/i }));

    await waitFor(() => {
      expect(
        vi.mocked(fetch).mock.calls.some(([url]) => String(url) === "/api/signup")
      ).toBe(true);
    });

    expect(signupPostBody()).toMatchObject({
      phone: "+1 555 123 4567",
      consents: {
        tos: true,
        marketing: false,
      },
    });
  });

  it("posts marketing true when the optional checkbox is checked", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);

    await fillIdentity(user);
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
      expect(
        vi.mocked(fetch).mock.calls.some(([url]) => String(url) === "/api/signup")
      ).toBe(true);
    });

    expect(signupPostBody().consents).toEqual({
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
