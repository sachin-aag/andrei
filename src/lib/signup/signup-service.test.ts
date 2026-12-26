import { beforeEach, describe, expect, it, vi } from "vitest";

type InsertRecord = { table: unknown; values: unknown };

const inserts: InsertRecord[] = [];
const insertValues = vi.fn(async (values: unknown) => {
  inserts[inserts.length - 1] = {
    ...inserts[inserts.length - 1]!,
    values,
  };
});
const insert = vi.fn((table: unknown) => {
  inserts.push({ table, values: undefined });
  return { values: insertValues };
});

vi.mock("@/db", () => ({
  db: {
    query: {
      workspaceUsers: { findFirst: vi.fn() },
      signupRequests: { findFirst: vi.fn() },
      freeTierWaitlist: { findFirst: vi.fn() },
    },
    insert: (table: unknown) => insert(table),
  },
}));

vi.mock("@/lib/auth/password", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed-password"),
}));

vi.mock("./verification-email", () => ({
  sendSignupVerificationEmail: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/db";
import { freeTierWaitlist, signupRequests, userConsents } from "@/db/schema";
import { CONSENT_VERSIONS, SIGNUP_CONSENT_TYPES } from "./config";
import { processSignup } from "./signup-service";
import { sendSignupVerificationEmail } from "./verification-email";

const baseRequest = {
  email: "Jane@AcmePharma.com",
  name: "Jane Doe",
  password: "TempPass123!",
  company: "Acme Pharma",
  regulatoryFocus: "pharmaceutical",
  ipAddress: "203.0.113.10",
  userAgent: "vitest",
};

function valuesFor(table: unknown) {
  return inserts.find((entry) => entry.table === table)?.values;
}

describe("processSignup consents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    inserts.length = 0;
    insertValues.mockImplementation(async (values: unknown) => {
      inserts[inserts.length - 1] = {
        ...inserts[inserts.length - 1]!,
        values,
      };
    });
    insert.mockImplementation((table: unknown) => {
      inserts.push({ table, values: undefined });
      return { values: insertValues };
    });
    vi.mocked(db.query.workspaceUsers.findFirst).mockResolvedValue(undefined);
    vi.mocked(db.query.signupRequests.findFirst).mockResolvedValue(undefined);
    vi.mocked(db.query.freeTierWaitlist.findFirst).mockResolvedValue(undefined);
  });

  it("records tos only when marketing is off for a non-EU signup", async () => {
    const result = await processSignup({ ...baseRequest, country: "US" });

    expect(result).toEqual({
      success: true,
      type: "verification_sent",
      email: "jane@acmepharma.com",
    });
    expect(sendSignupVerificationEmail).toHaveBeenCalledOnce();

    const entries = valuesFor(userConsents) as Array<{
      consentType: string;
      consentVersion: string;
      granted: boolean;
    }>;
    expect(entries.map((entry) => entry.consentType)).toEqual([...SIGNUP_CONSENT_TYPES]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.consentType).toBe("tos");
    expect(entries.every((entry) => entry.granted)).toBe(true);
    expect(entries.map((entry) => entry.consentType)).not.toContain("marketing");
    expect(entries.map((entry) => entry.consentType)).not.toContain("ai_training");
    expect(entries.map((entry) => entry.consentType)).not.toContain("privacy");

    const requestValues = valuesFor(signupRequests) as {
      tosVersion: string;
      privacyVersion: string;
    };
    expect(requestValues.tosVersion).toBe(CONSENT_VERSIONS.tos);
    expect(requestValues.privacyVersion).toBe(CONSENT_VERSIONS.privacy);
  });

  it("records marketing alongside tos when the opt-in is true", async () => {
    const result = await processSignup({
      ...baseRequest,
      country: "US",
      marketing: true,
    });

    expect(result).toEqual({
      success: true,
      type: "verification_sent",
      email: "jane@acmepharma.com",
    });

    const entries = valuesFor(userConsents) as Array<{
      consentType: string;
      consentVersion: string;
    }>;
    expect(entries.map((entry) => entry.consentType)).toEqual(["tos", "marketing"]);
    expect(entries.find((entry) => entry.consentType === "marketing")?.consentVersion).toBe(
      CONSENT_VERSIONS.marketing
    );
  });

  it("stamps ToS and Privacy versions on the EU waitlist and keeps marketing in user_consents", async () => {
    const result = await processSignup({
      ...baseRequest,
      country: "DE",
      marketing: true,
    });

    expect(result).toEqual({
      success: true,
      type: "waitlist",
      email: "jane@acmepharma.com",
    });
    expect(sendSignupVerificationEmail).not.toHaveBeenCalled();

    const consentEntries = valuesFor(userConsents) as Array<{
      consentType: string;
    }>;
    expect(consentEntries.map((entry) => entry.consentType)).toEqual([
      "tos",
      "marketing",
    ]);

    const waitlistValues = valuesFor(freeTierWaitlist) as {
      tosVersion: string;
      privacyVersion: string;
    };
    expect(waitlistValues.tosVersion).toBe(CONSENT_VERSIONS.tos);
    expect(waitlistValues.privacyVersion).toBe(CONSENT_VERSIONS.privacy);
  });
});
