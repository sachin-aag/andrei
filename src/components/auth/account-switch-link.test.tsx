// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AccountSwitchLink } from "./account-switch-link";

describe("AccountSwitchLink", () => {
  it("links new visitors from sign-in to sign-up", () => {
    render(
      <AccountSwitchLink
        prompt="Don't have an account?"
        href="/signup"
        action="Sign up for free"
      />
    );

    expect(screen.getByText(/don't have an account/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /sign up for free/i })
    ).toHaveAttribute("href", "/signup");
  });

  it("links existing users from sign-up to sign-in", () => {
    render(
      <AccountSwitchLink
        prompt="Already have an account?"
        href="/login"
        action="Sign in"
      />
    );

    expect(
      screen.getByRole("link", { name: /sign in/i })
    ).toHaveAttribute("href", "/login");
  });
});
