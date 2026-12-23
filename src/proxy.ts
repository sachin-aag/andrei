import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { expirePostHogCookiesOnResponse } from "@/lib/analytics/posthog-cookies";

function isFreeTierSignupEnabled(): boolean {
  return process.env.ENABLE_FREE_SIGNUP === "true";
}

/** Routes reachable without a session (includes Auth.js API for sign-in/out). */
function isPublicAuthRoute(path: string): boolean {
  const basePublic =
    path === "/login" ||
    path === "/forgot-password" ||
    path === "/reset-password" ||
    path.startsWith("/api/auth/") ||
    path.startsWith("/api/auth-pw/forgot-password") ||
    path.startsWith("/api/auth-pw/reset-password") ||
    path.startsWith("/api/test/") ||
    path.startsWith("/api/internal/document-ingest/");

  if (basePublic) return true;

  // Signup routes are public only when ENABLE_FREE_SIGNUP=true
  if (isFreeTierSignupEnabled()) {
    return (
      path === "/signup" ||
      path === "/signup/verify" ||
      path.startsWith("/api/signup")
    );
  }

  return false;
}

/** Check if path is a signup route that should redirect when disabled. */
function isSignupRouteWhenDisabled(path: string): boolean {
  if (isFreeTierSignupEnabled()) return false;
  return path === "/signup" || path.startsWith("/signup/");
}

function isAllowedWhileMustChangePassword(path: string): boolean {
  return (
    path === "/change-password" ||
    path === "/login" ||
    path === "/forgot-password" ||
    path === "/reset-password" ||
    path === "/api/auth-pw/replace-shared-password" ||
    path === "/api/auth-pw/change-password" ||
    path === "/api/auth-pw/check-password-reuse" ||
    path.startsWith("/api/auth/")
  );
}

function proxied(
  req: {
    cookies: { getAll: () => Array<{ name: string }> };
    nextUrl: { hostname: string; protocol: string };
  },
  res: NextResponse
): NextResponse {
  expirePostHogCookiesOnResponse(req, res);
  return res;
}

export const proxy = auth((req) => {
  const path = req.nextUrl.pathname;
  const workspaceUserId = req.auth?.user?.workspaceUserId;

  // Redirect signup routes to login when ENABLE_FREE_SIGNUP is disabled
  if (isSignupRouteWhenDisabled(path)) {
    if (path.startsWith("/api/")) {
      return proxied(req, new NextResponse(null, { status: 404 }));
    }
    return proxied(req, NextResponse.redirect(new URL("/login", req.url)));
  }

  if (!req.auth || !workspaceUserId) {
    if (isPublicAuthRoute(path)) {
      return proxied(req, NextResponse.next());
    }
    if (path.startsWith("/api/")) {
      return proxied(
        req,
        NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      );
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", path);
    return proxied(req, NextResponse.redirect(loginUrl));
  }

  if (req.auth.user.mustChangePassword || req.auth.user.passwordExpired) {
    if (isAllowedWhileMustChangePassword(path)) {
      return proxied(req, NextResponse.next());
    }
    if (path.startsWith("/api/")) {
      return proxied(
        req,
        NextResponse.json(
          { error: "You must set a new password before continuing." },
          { status: 403 }
        )
      );
    }
    return proxied(
      req,
      NextResponse.redirect(new URL("/change-password", req.url))
    );
  }

  if (path === "/change-password") {
    return proxied(req, NextResponse.redirect(new URL("/", req.url)));
  }

  return proxied(req, NextResponse.next());
});

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|mj-sync|\\.well-known/workflow|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
