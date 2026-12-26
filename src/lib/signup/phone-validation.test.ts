import { describe, expect, it } from "vitest";
import {
  phoneValidationErrorMessage,
  validatePhone,
} from "./phone-validation";

describe("validatePhone", () => {
  it.each([
    ["+1 555 123 4567"],
    ["+91 98765 43210"],
    ["+44 20 7946 0958"],
    ["+49 30 12345678"],
    ["(555) 123-4567"],
    ["5551234567"],
    ["+33 1 42 68 53 00"],
  ])("accepts %s", (phone) => {
    expect(validatePhone(phone)).toEqual({ valid: true, normalized: phone });
  });

  it("trims surrounding whitespace", () => {
    expect(validatePhone("  +1 555 123 4567  ")).toEqual({
      valid: true,
      normalized: "+1 555 123 4567",
    });
  });

  it("rejects a missing number", () => {
    expect(validatePhone("")).toEqual({ valid: false, reason: "required" });
    expect(validatePhone("   ")).toEqual({ valid: false, reason: "required" });
  });

  it("rejects letters, too few digits, and too many digits", () => {
    expect(validatePhone("not-a-phone")).toEqual({
      valid: false,
      reason: "invalid",
    });
    expect(validatePhone("123")).toEqual({ valid: false, reason: "invalid" });
    expect(validatePhone("1234567890123456")).toEqual({
      valid: false,
      reason: "invalid",
    });
  });
});

describe("phoneValidationErrorMessage", () => {
  it("returns a required message and an invalid message", () => {
    expect(phoneValidationErrorMessage("required")).toMatch(/phone number/i);
    expect(phoneValidationErrorMessage("invalid")).toMatch(/valid phone/i);
  });
});
