"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BrandLockup } from "@/components/brand/brand-lockup";
import { Button } from "@/components/ui/button";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

export default function VerifyPage() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState<string>("");
  const [email, setEmail] = useState<string | null>(null);

  useEffect(
    function verifyToken() {
      // This effect handles the initial verification call and must set state
      // to reflect the verification result - this is the intended behavior.
      if (!token) {
        setStatus("error");
        setMessage("Invalid verification link. Please request a new one.");
        return;
      }

      async function verify() {
        try {
          const response = await fetch("/api/signup/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          });

          const data = await response.json();

          if (!response.ok) {
            setStatus("error");
            setMessage(data.error || "Verification failed. Please try again.");
            return;
          }

          setStatus("success");
          setMessage(data.message || "Your email has been verified!");
          setEmail(data.email || null);
        } catch {
          setStatus("error");
          setMessage("An unexpected error occurred. Please try again.");
        }
      }

      verify();
    },
    [token]
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-8">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <BrandLockup />
        </div>

        <div className="bg-white rounded-lg border shadow-sm p-8 text-center">
          {status === "loading" && (
            <>
              <Loader2 className="h-12 w-12 text-[var(--brand-600)] mx-auto animate-spin" />
              <h2 className="text-xl font-semibold mt-4">Verifying your email...</h2>
              <p className="text-sm text-[var(--muted-foreground)] mt-2">
                Please wait while we confirm your email address.
              </p>
            </>
          )}

          {status === "success" && (
            <>
              <CheckCircle className="h-12 w-12 text-green-600 mx-auto" />
              <h2 className="text-xl font-semibold mt-4">Email Verified!</h2>
              <p className="text-sm text-[var(--muted-foreground)] mt-2">
                {message}
              </p>
              {email && (
                <p className="text-sm font-medium mt-2">{email}</p>
              )}
              <Button asChild className="w-full mt-6">
                <Link href="/login">Sign in to your account</Link>
              </Button>
            </>
          )}

          {status === "error" && (
            <>
              <XCircle className="h-12 w-12 text-destructive mx-auto" />
              <h2 className="text-xl font-semibold mt-4">Verification Failed</h2>
              <p className="text-sm text-[var(--muted-foreground)] mt-2">
                {message}
              </p>
              <div className="flex flex-col gap-2 mt-6">
                <Button asChild variant="outline">
                  <Link href="/signup">Create a new account</Link>
                </Button>
                <Button asChild variant="ghost">
                  <Link href="/login">Back to sign in</Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
