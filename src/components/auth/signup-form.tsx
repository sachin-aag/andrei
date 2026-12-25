"use client";

import { useState } from "react";
import Link from "next/link";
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
import { COUNTRY_CODES, REGULATORY_FOCUS_OPTIONS } from "@/lib/signup/config";

interface SignupFormProps {
  /** Turnstile site key - TODO: Phase 2E - Add Turnstile widget when configured */
  turnstileSiteKey?: string;
}

export function SignupForm({ turnstileSiteKey: _turnstileSiteKey }: SignupFormProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ type: string; message: string } | null>(null);

  const [formData, setFormData] = useState({
    email: "",
    name: "",
    password: "",
    confirmPassword: "",
    country: "",
    company: "",
    regulatoryFocus: "",
  });

  const [consents, setConsents] = useState({
    tos: false,
    privacy: false,
    ageAttestation: false,
    aiTraining: false,
    retentionNotice: false,
  });

  const allConsentsAccepted = Object.values(consents).every(Boolean);

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const handleConsentChange = (field: keyof typeof consents, checked: boolean) => {
    setConsents((prev) => ({ ...prev, [field]: checked }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!allConsentsAccepted) {
      setError("Please accept all required consents to continue.");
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
          password: formData.password,
          country: formData.country,
          company: formData.company || undefined,
          regulatoryFocus: formData.regulatoryFocus || undefined,
          consents: {
            tos: consents.tos,
            privacy: consents.privacy,
            ageAttestation: consents.ageAttestation,
            aiTraining: consents.aiTraining,
            retentionNotice: consents.retentionNotice,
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
            placeholder="jane@company.com"
          />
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

      <div className="border-t pt-4 mt-4">
        <p className="text-sm font-medium mb-3">Required Consents</p>
        <div className="space-y-3">
          <div className="flex items-start space-x-2">
            <Checkbox
              id="tos"
              checked={consents.tos}
              onCheckedChange={(checked) =>
                handleConsentChange("tos", checked === true)
              }
            />
            <label htmlFor="tos" className="text-sm leading-tight">
              I agree to the{" "}
              <Link
                href="/terms"
                target="_blank"
                className="text-[var(--brand-600)] hover:underline"
              >
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link
                href="/privacy"
                target="_blank"
                className="text-[var(--brand-600)] hover:underline"
              >
                Privacy Policy
              </Link>
              .
            </label>
          </div>

          <div className="flex items-start space-x-2">
            <Checkbox
              id="ageAttestation"
              checked={consents.ageAttestation}
              onCheckedChange={(checked) =>
                handleConsentChange("ageAttestation", checked === true)
              }
            />
            <label htmlFor="ageAttestation" className="text-sm leading-tight">
              I am at least 18 years of age and I am registering for business
              purposes.
            </label>
          </div>

          <div className="flex items-start space-x-2">
            <Checkbox
              id="aiTraining"
              checked={consents.aiTraining}
              onCheckedChange={(checked) =>
                handleConsentChange("aiTraining", checked === true)
              }
            />
            <label htmlFor="aiTraining" className="text-sm leading-tight">
              I understand that my data will not be used to train AI models and I
              will not upload protected health information (PHI).
            </label>
          </div>

          <div className="flex items-start space-x-2">
            <Checkbox
              id="retentionNotice"
              checked={consents.retentionNotice}
              onCheckedChange={(checked) =>
                handleConsentChange("retentionNotice", checked === true)
              }
            />
            <label htmlFor="retentionNotice" className="text-sm leading-tight">
              I acknowledge that inactive accounts may be deleted after 12 months
              of inactivity.
            </label>
          </div>

          <div className="flex items-start space-x-2">
            <Checkbox
              id="privacy"
              checked={consents.privacy}
              onCheckedChange={(checked) =>
                handleConsentChange("privacy", checked === true)
              }
            />
            <label htmlFor="privacy" className="text-sm leading-tight">
              I consent to receiving account-related communications via email.
            </label>
          </div>
        </div>
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={loading || !allConsentsAccepted}
      >
        {loading ? "Creating Account..." : "Create Free Account"}
      </Button>

      <p className="text-center text-sm text-[var(--muted-foreground)]">
        Already have an account?{" "}
        <Link href="/login" className="text-[var(--brand-600)] hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
