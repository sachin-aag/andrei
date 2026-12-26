import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/signup-form";
import { BrandLockup } from "@/components/brand/brand-lockup";
import { getCurrentUser } from "@/lib/auth/session";
import { getCustomerPack } from "@/lib/customers/packs";
import { PolicyDocumentLink } from "@/components/auth/policy-document-link";
import {
  FREE_TIER_MONTHLY_RUN_LIMIT,
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
  isFreeTierSignupEnabled,
} from "@/lib/signup/config";

export default async function SignupPage() {
  // Gate: redirect to login if free signup is disabled
  if (!isFreeTierSignupEnabled()) {
    redirect("/login");
  }

  const user = await getCurrentUser();
  if (user) redirect("/");

  const { branding } = getCustomerPack();

  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex flex-1 bg-[var(--brand-600)] text-white p-16 flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-10"
          style={{
            backgroundImage:
              "radial-gradient(circle at 25% 25%, white 2px, transparent 2px), radial-gradient(circle at 75% 75%, white 2px, transparent 2px)",
            backgroundSize: "40px 40px, 40px 40px",
            backgroundPosition: "0 0, 20px 20px",
          }}
        />
        <BrandLockup variant="hero" size="md" showTagline name="full" />
        <div className="relative">
          <h2 className="text-4xl font-bold leading-tight mb-3">
            Start Your Free Account
          </h2>
          <p className="max-w-md text-white/90">
            Join thousands of quality professionals using Andrei Health to
            streamline pharmaceutical documentation and investigation
            workflows.
          </p>
        </div>
        <div className="relative text-xs text-white/70">{branding.loginFooter}</div>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-lg space-y-6">
          <div className="lg:hidden">
            <BrandLockup />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Create your free account
            </h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-2">
              Get started with {FREE_TIER_MONTHLY_RUN_LIMIT} AI runs per month.
              Work email required.
            </p>
          </div>
          <SignupForm
            turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
          />
          <p className="text-xs text-[var(--muted-foreground)] text-center">
            By creating an account, you agree to our{" "}
            <PolicyDocumentLink
              href={TERMS_OF_SERVICE_URL}
              className="underline hover:text-foreground"
            >
              Terms of Service
            </PolicyDocumentLink>{" "}
            and{" "}
            <PolicyDocumentLink
              href={PRIVACY_POLICY_URL}
              className="underline hover:text-foreground"
            >
              Privacy Policy
            </PolicyDocumentLink>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
