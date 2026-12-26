import { describe, expect, it } from "vitest";
import { CONSENT_VERSIONS, SIGNUP_CONSENT_TYPES } from "./config";
import { signupBodySchema, signupConsentsSchema } from "./schema";

const validConsents = {
  tos: true as const,
};

const validBody = {
  email: "jane@acmepharma.com",
  name: "Jane Doe",
  phone: "+1 555 123 4567",
  password: "TempPass123!",
  country: "US",
  consents: validConsents,
};

describe("signupConsentsSchema", () => {
  it("accepts required tos and defaults marketing to false", () => {
    expect(signupConsentsSchema.parse(validConsents)).toEqual({
      tos: true,
      marketing: false,
    });
  });

  it("accepts an explicit marketing opt-in", () => {
    expect(
      signupConsentsSchema.parse({ tos: true, marketing: true })
    ).toEqual({ tos: true, marketing: true });
  });

  it("rejects a missing or false tos consent", () => {
    expect(signupConsentsSchema.safeParse({}).success).toBe(false);
    expect(
      signupConsentsSchema.safeParse({
        tos: false,
      }).success
    ).toBe(false);
    expect(
      signupConsentsSchema.safeParse({
        marketing: true,
      }).success
    ).toBe(false);
  });

  it("does not require the retired consent fields", () => {
    const parsed = signupConsentsSchema.parse({
      ...validConsents,
      privacy: true,
      retentionNotice: true,
      ageAttestation: true,
      aiTraining: true,
    });
    expect(parsed).toEqual({ tos: true, marketing: false });
    expect(parsed).not.toHaveProperty("privacy");
    expect(parsed).not.toHaveProperty("retentionNotice");
    expect(parsed).not.toHaveProperty("ageAttestation");
    expect(parsed).not.toHaveProperty("aiTraining");
  });
});

describe("signupBodySchema", () => {
  it("accepts a valid signup payload with only tos", () => {
    expect(signupBodySchema.parse(validBody)).toMatchObject({
      ...validBody,
      consents: { tos: true, marketing: false },
    });
  });

  it("rejects a missing or invalid phone", () => {
    expect(
      signupBodySchema.safeParse({ ...validBody, phone: "" }).success
    ).toBe(false);
    expect(
      signupBodySchema.safeParse({ ...validBody, phone: "abc" }).success
    ).toBe(false);
    expect(
      signupBodySchema.safeParse({ ...validBody, phone: "123" }).success
    ).toBe(false);
  });

  it("accepts international phone formats", () => {
    for (const phone of [
      "+1 555 123 4567",
      "+91 98765 43210",
      "+44 20 7946 0958",
      "+49 30 12345678",
      "(555) 123-4567",
    ]) {
      expect(signupBodySchema.parse({ ...validBody, phone }).phone).toBe(phone);
    }
  });

  it("rejects a payload that omits tos even with retired fields present", () => {
    const result = signupBodySchema.safeParse({
      ...validBody,
      consents: {
        privacy: true,
        ageAttestation: true,
        retentionNotice: true,
        aiTraining: true,
      },
    });
    expect(result.success).toBe(false);
  });
});

describe("SIGNUP_CONSENT_TYPES", () => {
  it("requires tos and keeps privacy/marketing as document versions", () => {
    expect(SIGNUP_CONSENT_TYPES).toEqual(["tos"]);
    expect(CONSENT_VERSIONS).toMatchObject({
      tos: expect.any(String),
      privacy: expect.any(String),
      marketing: expect.any(String),
    });
    expect(CONSENT_VERSIONS).not.toHaveProperty("age_attestation");
    expect(CONSENT_VERSIONS).not.toHaveProperty("retention_notice");
    expect(CONSENT_VERSIONS).not.toHaveProperty("ai_training");
  });
});
