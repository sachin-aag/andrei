"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AccountSwitchLink } from "@/components/auth/account-switch-link";
import { PolicyDocumentLink } from "@/components/auth/policy-document-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  COUNTRY_CODES,
  PRIVACY_POLICY_URL,
  REGULATORY_FOCUS_OPTIONS,
  TERMS_OF_SERVICE_URL,
} from "@/lib/signup/config";
import {
  emailValidationErrorMessage,
  validateWorkEmail,
} from "@/lib/signup/email-validation";
import {
  phoneValidationErrorMessage,
  validatePhone,
} from "@/lib/signup/phone-validation";

const EMAIL_CHECK_DEBOUNCE_MS = 400;

interface SignupFormProps {
  /** Turnstile site key - TODO: Phase 2E - Add Turnstile widget when configured */
  turnstileSiteKey?: string;
}

type EmailCheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "available" }
  | { status: "error"; reason: string; message: string };

async function fetchSignupEmailAvailability(
  email: string,
  signal: AbortSignal
): Promise<EmailCheckState> {
  const response = await fetch("/api/signup/check-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
    signal,
  });
  if (!response.ok) {
    return { status: "idle" };
  }
  const data = (await response.json()) as {
    available?: boolean;
    reason?: string;
    error?: string;
  };
  if (data.available === true) {
    return { status: "available" };
  }
  if (data.available === false && typeof data.error === "string") {
    return {
      status: "error",
      reason: typeof data.reason === "string" ? data.reason : "unknown",
      message: data.error,
    };
  }
  return { status: "idle" };
}

function localEmailCheckState(email: string): EmailCheckState | null {
  const trimmed = email.trim();
  if (!trimmed) {
    return { status: "idle" };
  }
  const work = validateWorkEmail(trimmed);
  if (work.valid) {
    return null;
  }
  if (work.reason === "invalid_format") {
    return { status: "idle" };
  }
  return {
    status: "error",
    reason: work.reason,
    message: emailValidationErrorMessage(work.reason),
  };
}

function EmailFieldStatus({ state }: { state: EmailCheckState }) {
  if (state.status === "checking") {
    return (
      <p
        className="text-xs text-[var(--muted-foreground)]"
        data-testid="email-check-status"
      >
        Checking email…
      </p>
    );
  }
  if (state.status === "available") {
    return (
      <p
        className="text-xs text-[var(--muted-foreground)]"
        data-testid="email-check-status"
      >
        This work email is available.
      </p>
    );
  }
  if (state.status === "error") {
    if (state.reason === "registered") {
      return (
        <p
          id="signup-email-error"
          role="alert"
          className="text-xs text-destructive"
        >
          This email is already registered.{" "}
          <Link
            href="/login"
            className="inline-block underline underline-offset-2"
          >
            Sign in instead
          </Link>
          .
        </p>
      );
    }
    return (
      <p
        id="signup-email-error"
        role="alert"
        className="text-xs text-destructive"
      >
        {state.message}
      </p>
    );
  }
  return null;
}

export function SignupForm({ turnstileSiteKey }: SignupFormProps) {
  void turnstileSiteKey;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ type: string; message: string } | null>(null);
  const [availability, setAvailability] = useState<{
    email: string;
    state: EmailCheckState;
  } | null>(null);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const emailCheckGen = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [formData, setFormData] = useState({
    email: "",
    name: "",
    phone: "",
    password: "",
    confirmPassword: "",
    country: "",
    company: "",
    regulatoryFocus: "",
  });

  const [consents, setConsents] = useState({
    tos: false,
    marketing: false,
  });

  const trimmedEmail = formData.email.trim();
  const localEmailState = localEmailCheckState(formData.email);
  const isCheckable = localEmailState === null;
  const emailCheck: EmailCheckState = localEmailState
    ? localEmailState
    : availability?.email === trimmedEmail
      ? availability.state
      : { status: "checking" };
  const phoneValidation = validatePhone(formData.phone);
  const emailBlocking = emailCheck.status === "error";
  const canSubmit =
    !loading && consents.tos && phoneValidation.valid && !emailBlocking;

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const handleConsentChange = (field: keyof typeof consents, checked: boolean) => {
    setConsents((prev) => ({ ...prev, [field]: checked }));
  };

  useEffect(() => {
    if (!isCheckable) {
      return;
    }
    const gen = ++emailCheckGen.current;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;

    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      abortRef.current = controller;
      void fetchSignupEmailAvailability(trimmedEmail, controller.signal)
        .then((next) => {
          if (gen !== emailCheckGen.current) return;
          setAvailability({ email: trimmedEmail, state: next });
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          if (gen !== emailCheckGen.current) return;
          setAvailability({ email: trimmedEmail, state: { status: "idle" } });
          void caught;
        });
    }, EMAIL_CHECK_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [trimmedEmail, isCheckable]);

  const handleEmailBlur = () => {
    if (!isCheckable) return;
    if (
      availability?.email === trimmedEmail &&
      (availability.state.status === "available" ||
        availability.state.status === "error")
    ) {
      return;
    }
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const gen = ++emailCheckGen.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    void fetchSignupEmailAvailability(trimmedEmail, controller.signal)
      .then((next) => {
        if (gen !== emailCheckGen.current) return;
        setAvailability({ email: trimmedEmail, state: next });
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        if (gen !== emailCheckGen.current) return;
        setAvailability({ email: trimmedEmail, state: { status: "idle" } });
        void caught;
      });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!consents.tos) {
      setError("Please accept the required consent to continue.");
      return;
    }

    if (!phoneValidation.valid) {
      setPhoneTouched(true);
      setError(phoneValidationErrorMessage(phoneValidation.reason));
      return;
    }

    if (emailCheck.status === "error") {
      setError(emailCheck.message);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email,
          name: formData.name,
          phone: phoneValidation.normalized,
          password: formData.password,
          country: formData.country,
          company: formData.company || undefined,
          regulatoryFocus: formData.regulatoryFocus || undefined,
          consents: {
            tos: consents.tos,
            marketing: consents.marketing,
          },
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Failed to sign up. Please try again.");
        return;
      }

      setSuccess({ type: data.type, message: data.message });
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg bg-green-50 border border-green-200 p-4">
          <h3 className="font-medium text-green-800">
            {success.type === "waitlist" ? "Request Received" : "Check Your Email"}
          </h3>
          <p className="text-sm text-green-700 mt-1">{success.message}</p>
        </div>
        <Link
          href="/login"
          className="block text-center text-sm text-[var(--brand-600)] hover:underline"
        >
          Return to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <p className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="name">Full Name *</Label>
          <Input
            id="name"
            type="text"
            required
            autoComplete="name"
            value={formData.name}
            onChange={(e) => handleInputChange("name", e.target.value)}
            placeholder="Jane Doe"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Work Email *</Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={formData.email}
            onChange={(e) => handleInputChange("email", e.target.value)}
            onBlur={handleEmailBlur}
            placeholder="jane@company.com"
            aria-invalid={emailCheck.status === "error" ? true : undefined}
            aria-describedby={
              emailCheck.status === "error" ? "signup-email-error" : undefined
            }
          />
          <EmailFieldStatus state={emailCheck} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="phone">Phone Number *</Label>
          <Input
            id="phone"
            type="tel"
            required
            autoComplete="tel"
            inputMode="tel"
            value={formData.phone}
            onChange={(e) => handleInputChange("phone", e.target.value)}
            onBlur={() => setPhoneTouched(true)}
            placeholder="+1 555 123 4567"
            aria-invalid={
              phoneTouched && !phoneValidation.valid ? true : undefined
            }
            aria-describedby={
              phoneTouched && !phoneValidation.valid
                ? "signup-phone-error"
                : undefined
            }
          />
          {phoneTouched && !phoneValidation.valid ? (
            <p
              id="signup-phone-error"
              role="alert"
              className="text-xs text-destructive"
            >
              {phoneValidationErrorMessage(phoneValidation.reason)}
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="country">Country *</Label>
          <Select
            value={formData.country}
            onValueChange={(value) => handleInputChange("country", value)}
            required
          >
            <SelectTrigger id="country">
              <SelectValue placeholder="Select country" />
            </SelectTrigger>
            <SelectContent>
              {COUNTRY_CODES.map((country) => (
                <SelectItem key={country.code} value={country.code}>
                  {country.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="password">Password *</Label>
          <Input
            id="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={formData.password}
            onChange={(e) => handleInputChange("password", e.target.value)}
            placeholder="••••••••"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm Password *</Label>
          <Input
            id="confirmPassword"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={formData.confirmPassword}
            onChange={(e) => handleInputChange("confirmPassword", e.target.value)}
            placeholder="••••••••"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="company">Company</Label>
          <Input
            id="company"
            type="text"
            autoComplete="organization"
            value={formData.company}
            onChange={(e) => handleInputChange("company", e.target.value)}
            placeholder="Acme Pharma"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="regulatoryFocus">Regulatory Focus</Label>
          <Select
            value={formData.regulatoryFocus}
            onValueChange={(value) => handleInputChange("regulatoryFocus", value)}
          >
            <SelectTrigger id="regulatoryFocus">
              <SelectValue placeholder="Select focus area (optional)" />
            </SelectTrigger>
            <SelectContent>
              {REGULATORY_FOCUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="border-t pt-4 mt-4">
        <p className="text-sm font-medium mb-3">Consents</p>
        <div className="space-y-3">
          <div className="flex items-start space-x-2">
            <Checkbox
              id="tos"
              aria-required="true"
              aria-label="I agree to the Terms of Service and Privacy Policy and confirm I'm registering for business use."
              checked={consents.tos}
              onCheckedChange={(checked) =>
                handleConsentChange("tos", checked === true)
              }
            />
            <p className="text-sm leading-tight">
              <label htmlFor="tos">I agree to the </label>
              <PolicyDocumentLink href={TERMS_OF_SERVICE_URL}>
                Terms of Service
              </PolicyDocumentLink>
              <label htmlFor="tos"> and </label>
              <PolicyDocumentLink href={PRIVACY_POLICY_URL}>
                Privacy Policy
              </PolicyDocumentLink>
              <label htmlFor="tos">
                {" "}
                and confirm I&apos;m registering for business use.{" "}
                <span className="text-xs font-medium text-[var(--muted-foreground)]">
                  *
                </span>
              </label>
            </p>
          </div>

          <div className="flex items-start space-x-2">
            <Checkbox
              id="marketing"
              checked={consents.marketing}
              onCheckedChange={(checked) =>
                handleConsentChange("marketing", checked === true)
              }
            />
            <label htmlFor="marketing" className="text-sm leading-tight">
              Send me product updates and regulatory news from Andrei Health
              (optional).
            </label>
          </div>
        </div>
        <p className="text-xs text-[var(--muted-foreground)] leading-tight mt-3">
          Your data is never used to train AI models.
        </p>
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={!canSubmit}
      >
        {loading ? "Creating Account..." : "Create Free Account"}
      </Button>

      <AccountSwitchLink
        prompt="Already have an account?"
        href="/login"
        action="Sign in"
      />
    </form>
  );
}
