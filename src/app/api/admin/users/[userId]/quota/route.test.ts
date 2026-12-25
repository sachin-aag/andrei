import { vi, describe, it, expect, beforeEach } from "vitest";
import { GET } from "./route";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/db";
import type { UserRole } from "@/lib/auth/roles";

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    query: {
      workspaceUsers: {
        findFirst: vi.fn(),
      },
    },
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    }),
  },
}));

const mockRequest = async (userId: string) => {
  const params = Promise.resolve({ userId });
  return GET(new Request("http://test"), { params });
};

describe("/api/admin/users/[userId]/quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const admin = {
    id: "admin-1",
    email: "admin@mjbiopharm.com",
    name: "Admin User",
    role: "admin" as UserRole,
    title: "Administrator",
    workspaceId: "ws-1",
    profileImageUrl: null,
    isTestLogin: false,
    deactivatedAt: null,
    sessionVersion: 1,
    mustChangePassword: false,
    passwordExpired: false,
    accountTier: "standard" as const,
    monthlyRunLimit: null,
  };

  const engineer = { ...admin, id: "eng-1", role: "engineer" as UserRole };

  it("returns 401 for unauthenticated requests", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(null);

    const response = await mockRequest("user-123");

    expect(response.status).toBe(401);
  });

  it("returns 403 for non-admin users", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(engineer);

    const response = await mockRequest("user-123");

    expect(response.status).toBe(403);
  });

  it("returns 404 for non-existent user", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(admin);
    vi.mocked(db.query.workspaceUsers.findFirst).mockResolvedValueOnce(undefined);

    const response = await mockRequest("user-123");

    expect(response.status).toBe(404);
  });

  it("returns hasQuota: false for standard tier users", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(admin);
    vi.mocked(db.query.workspaceUsers.findFirst).mockResolvedValueOnce({
      id: "user-123",
      email: "standard@mjbiopharm.com",
      accountTier: "standard",
      monthlyRunLimit: null,
    } as never);

    const response = await mockRequest("user-123");
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toMatchObject({
      userId: "user-123",
      email: "standard@mjbiopharm.com",
      accountTier: "standard",
      hasQuota: false,
    });
  });
});
