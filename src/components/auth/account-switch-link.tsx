import Link from "next/link";

export function AccountSwitchLink({
  prompt,
  href,
  action,
}: {
  prompt: string;
  href: string;
  action: string;
}) {
  return (
    <p className="text-center text-sm text-[var(--muted-foreground)]">
      {prompt}{" "}
      <Link href={href} className="text-[var(--brand-600)] hover:underline">
        {action}
      </Link>
    </p>
  );
}
