/**
 * Work email validation for free-tier signup.
 * Rejects consumer and disposable email domains.
 */

/** Common consumer email domains to reject. */
const CONSUMER_EMAIL_DOMAINS = new Set([
  // Google
  "gmail.com",
  "googlemail.com",
  // Microsoft
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  // Yahoo
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.fr",
  "yahoo.de",
  "yahoo.ca",
  "ymail.com",
  "rocketmail.com",
  // Apple
  "icloud.com",
  "me.com",
  "mac.com",
  // AOL
  "aol.com",
  // ProtonMail (personal)
  "protonmail.com",
  "proton.me",
  "pm.me",
  // Zoho (personal)
  "zoho.com",
  "zohomail.com",
  // Mail.com
  "mail.com",
  "email.com",
  // GMX
  "gmx.com",
  "gmx.net",
  "gmx.de",
  // Yandex
  "yandex.com",
  "yandex.ru",
  // Mail.ru
  "mail.ru",
  "inbox.ru",
  "list.ru",
  "bk.ru",
  // QQ / 163
  "qq.com",
  "163.com",
  "126.com",
  // Other common personal
  "fastmail.com",
  "tutanota.com",
  "tutanota.de",
  "posteo.de",
  "posteo.net",
  "mailbox.org",
  "disroot.org",
  "cock.li",
  "airmail.cc",
  "usa.com",
  "rediffmail.com",
  "web.de",
]);

/** Disposable/temporary email domains to reject. */
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  // Common disposable services
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "sharklasers.com",
  "grr.la",
  "guerrillamailblock.com",
  "pokemail.net",
  "spam4.me",
  "tempmail.com",
  "tempmail.net",
  "temp-mail.org",
  "tempail.com",
  "tempr.email",
  "throwaway.email",
  "throwawaymail.com",
  "fakeinbox.com",
  "fakemailgenerator.com",
  "getnada.com",
  "nada.email",
  "dispostable.com",
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "minutemail.com",
  "emailondeck.com",
  "maildrop.cc",
  "mailnesia.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "cool.fr.nf",
  "jetable.fr.nf",
  "nospam.ze.tc",
  "nomail.xl.cx",
  "mega.zik.dj",
  "speed.1s.fr",
  "courriel.fr.nf",
  "moncourrier.fr.nf",
  "monemail.fr.nf",
  "monmail.fr.nf",
  "trashmail.com",
  "trashmail.de",
  "trashmail.net",
  "trashmail.me",
  "trashmail.org",
  "trash-mail.com",
  "trash-mail.de",
  "trash2009.com",
  "trashmails.com",
  "getairmail.com",
  "mailcatch.com",
  "mailexpire.com",
  "mailtemp.info",
  "mintemail.com",
  "mt2015.com",
  "mt2014.com",
  "mytrashmail.com",
  "privy-mail.com",
  "privymail.de",
  "sneakemail.com",
  "spamgourmet.com",
  "spamex.com",
  "spamobox.com",
  "spamspot.com",
  "temporaryemail.net",
  "temporaryemail.us",
  "temporaryforwarding.com",
  "thanksnospam.info",
  "throwawaymail.com",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "wegwerfmail.org",
  "emailfake.com",
  "fakeinbox.com",
  "tempinbox.com",
  "tempomail.fr",
  "tmpmail.org",
  "tmpmail.net",
  "moakt.com",
  "mohmal.com",
  "discard.email",
  "discardmail.com",
  "discardmail.de",
]);

export type EmailValidationReason = "invalid_format" | "consumer_domain" | "disposable_domain";

export type EmailValidationResult =
  | { valid: true }
  | { valid: false; reason: EmailValidationReason };

/**
 * Validates an email address for work email requirements.
 * Rejects consumer and disposable email domains.
 */
export function validateWorkEmail(email: string): EmailValidationResult {
  const trimmed = email.trim().toLowerCase();

  // Basic format validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(trimmed)) {
    return { valid: false, reason: "invalid_format" };
  }

  // Extract domain
  const parts = trimmed.split("@");
  if (parts.length !== 2 || !parts[1]) {
    return { valid: false, reason: "invalid_format" };
  }
  const domain = parts[1];

  // Check against consumer domains
  if (CONSUMER_EMAIL_DOMAINS.has(domain)) {
    return { valid: false, reason: "consumer_domain" };
  }

  // Check against disposable domains
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return { valid: false, reason: "disposable_domain" };
  }

  return { valid: true };
}

/**
 * Returns a user-friendly error message for email validation failures.
 */
export function emailValidationErrorMessage(reason: EmailValidationReason): string {
  switch (reason) {
    case "invalid_format":
      return "Please enter a valid email address.";
    case "consumer_domain":
      return "Please use your work email address. Consumer email providers (Gmail, Yahoo, etc.) are not accepted.";
    case "disposable_domain":
      return "Temporary or disposable email addresses are not accepted. Please use your work email.";
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
