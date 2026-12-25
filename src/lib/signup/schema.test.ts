import { describe, expect, it } from "vitest";
import { CONSENT_VERSIONS, SIGNUP_CONSENT_TYPES } from "./config";
import { signupBodySchema, signupConsentsSchema } from "./schema";

const validConsents = {
  tos: true as const,
  aiTraining: true as const,
};

const validBody = {
  email: "jane@acmepharma.com",
  name: "Jane Doe",
  password: "TempPass123!",
  country: "US",
  consents: validConsents,
};

describe("signupConsentsSchema", () => {
  it("accepts the two required consents", () => {
    expect(signupConsentsSchema.parse(validConsents)).toEqual(validConsents);
  });

  it("rejects a missing or false consent", () => {
    expect(signupConsentsSchema.safeParse({}).success).toBe(false);
    expect(
      signupConsentsSchema.safeParse({
        ...validConsents,
        tos: false,
      }).success
    ).toBe(false);
    expect(
      signupConsentsSchema.safeParse({
        tos: true,
      }).success
    ).toBe(false);
  });

  it("does not require the retired privacy, retention, or age fields", () => {
    const parsed = signupConsentsSchema.parse({
      ...validConsents,
      privacy: true,
      retentionNotice: true,
      ageAttestation: true,
    });
    expect(parsed).toEqual(validConsents);
    expect(parsed).not.toHaveProperty("privacy");
    expect(parsed).not.toHaveProperty("retentionNotice");
    expect(parsed).not.toHaveProperty("ageAttestation");
  });
});

describe("signupBodySchema", () => {
  it("accepts a valid signup payload with two consents", () => {
    expect(signupBodySchema.parse(validBody)).toMatchObject(validBody);
  });

  it("rejects a payload that omits the remaining required consent", () => {
    const result = signupBodySchema.safeParse({
      ...validBody,
      consents: {
        tos: true,
        privacy: true,
        ageAttestation: true,
        retentionNotice: true,
      },
    });
    expect(result.success).toBe(false);
  });
});

describe("SIGNUP_CONSENT_TYPES", () => {
  it("persists the two checkbox consents and keeps privacy as a document version", () => {
    expect(SIGNUP_CONSENT_TYPES).toEqual(["tos", "ai_training"]);
    expect(CONSENT_VERSIONS).toMatchObject({
      tos: expect.any(String),
      privacy: expect.any(String),
      ai_training: expect.any(String),
    });
    expect(CONSENT_VERSIONS).not.toHaveProperty("age_attestation");
    expect(CONSENT_VERSIONS).not.toHaveProperty("retention_notice");
  });
});
