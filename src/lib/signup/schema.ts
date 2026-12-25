import { z } from "zod";
import { COUNTRY_CODES } from "./config";

const validCountryCodes = new Set<string>(COUNTRY_CODES.map((c) => c.code));

/**
 * Signup consents: `tos` is the required checkbox. `marketing` is an optional
 * opt-in (defaults to false). `tos` covers Terms of Service, Privacy Policy,
 * 18+ business-use, account-related emails, and 12-month inactivity deletion.
 */
export const signupConsentsSchema = z.object({
  tos: z.literal(true),
  marketing: z.boolean().optional().default(false),
});

export type SignupConsents = z.infer<typeof signupConsentsSchema>;

export const signupBodySchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(200),
  password: z.string().min(8),
  country: z.string().refine((val) => validCountryCodes.has(val.toUpperCase()), {
    message: "Invalid country code",
  }),
  company: z.string().max(200).optional(),
  regulatoryFocus: z.string().max(100).optional(),
  turnstileToken: z.string().optional(),
  consents: signupConsentsSchema,
});

export type SignupBody = z.infer<typeof signupBodySchema>;
