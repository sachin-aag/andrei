import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({
  db: {
    query: {},
    insert: vi.fn(),
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: () => null,
  })),
}));

vi.mock("@/lib/signup/signup-service", () => ({
  processSignup: vi.fn(),
}));

import { processSignup } from "@/lib/signup/signup-service";
import { POST } from "./route";

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  email: "jane@acmepharma.com",
  name: "Jane Doe",
  password: "TempPass123!",
  country: "US",
  consents: {
    tos: true,
  },
};

describe("POST /api/signup consents", () => {
  const previousFlag = process.env.ENABLE_FREE_SIGNUP;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ENABLE_FREE_SIGNUP = "true";
    delete process.env.TURNSTILE_SECRET_KEY;
    vi.mocked(processSignup).mockResolvedValue({
      success: true,
      type: "verification_sent",
      email: "jane@acmepharma.com",
    });
  });

  afterEach(() => {
    if (previousFlag === undefined) {
      delete process.env.ENABLE_FREE_SIGNUP;
    } else {
      process.env.ENABLE_FREE_SIGNUP = previousFlag;
    }
  });

  it("returns 404 when free signup is disabled", async () => {
    process.env.ENABLE_FREE_SIGNUP = "false";
    const response = await POST(jsonRequest(validBody));
    expect(response.status).toBe(404);
    expect(processSignup).not.toHaveBeenCalled();
  });

  it("accepts required tos and defaults marketing off", async () => {
    const response = await POST(jsonRequest(validBody));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      type: "verification_sent",
    });
    expect(processSignup).toHaveBeenCalledOnce();
    expect(vi.mocked(processSignup).mock.calls[0]?.[0]).toMatchObject({
      marketing: false,
    });
  });

  it("passes marketing true through to processSignup", async () => {
    const response = await POST(
      jsonRequest({
        ...validBody,
        consents: { tos: true, marketing: true },
      })
    );
    expect(response.status).toBe(200);
    expect(vi.mocked(processSignup).mock.calls[0]?.[0]).toMatchObject({
      marketing: true,
    });
  });

  it("rejects a payload that omits tos even with retired consents", async () => {
    const response = await POST(
      jsonRequest({
        ...validBody,
        consents: {
          privacy: true,
          ageAttestation: true,
          retentionNotice: true,
          aiTraining: true,
        },
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("Invalid input"),
    });
    expect(processSignup).not.toHaveBeenCalled();
  });

  it("rejects false tos", async () => {
    const response = await POST(
      jsonRequest({
        ...validBody,
        consents: {
          tos: false,
          marketing: true,
        },
      })
    );

    expect(response.status).toBe(400);
    expect(processSignup).not.toHaveBeenCalled();
  });

  it("does not require aiTraining", async () => {
    const response = await POST(
      jsonRequest({
        ...validBody,
        consents: {
          tos: true,
          aiTraining: false,
        },
      })
    );
    expect(response.status).toBe(200);
    expect(processSignup).toHaveBeenCalledOnce();
  });
});
