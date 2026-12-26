import { describe, expect, it } from "vitest";
import {
  emailValidationErrorMessage,
  validateWorkEmail,
} from "./email-validation";

describe("validateWorkEmail", () => {
  it("accepts a work domain", () => {
    expect(validateWorkEmail("jane@acmepharma.com")).toEqual({ valid: true });
    expect(validateWorkEmail(" Jane@AcmePharma.com ")).toEqual({ valid: true });
  });

  it("rejects consumer providers", () => {
    expect(validateWorkEmail("jane@gmail.com")).toEqual({
      valid: false,
      reason: "consumer_domain",
    });
    expect(validateWorkEmail("jane@yahoo.com")).toEqual({
      valid: false,
      reason: "consumer_domain",
    });
  });

  it("rejects disposable providers", () => {
    expect(validateWorkEmail("temp@mailinator.com")).toEqual({
      valid: false,
      reason: "disposable_domain",
    });
  });

  it("rejects invalid format", () => {
    expect(validateWorkEmail("not-an-email")).toEqual({
      valid: false,
      reason: "invalid_format",
    });
  });
});

describe("emailValidationErrorMessage", () => {
  it("tells the user to use a work email for personal providers", () => {
    expect(emailValidationErrorMessage("consumer_domain")).toBe(
      "Please use a work email address (personal email providers are not accepted)."
    );
  });
});
