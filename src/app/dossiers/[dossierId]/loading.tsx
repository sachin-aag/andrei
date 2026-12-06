import { Loader2 } from "lucide-react";

/** Tab switches render on the server (the compare and matrix take a moment): show it, so a click never looks ignored. */
export default function DossierTabLoading() {
  return (
    <p className="flex items-center gap-2 px-6 py-10 text-sm text-[var(--muted-foreground)]" role="status" data-testid="dossier-tab-loading">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      Loading…
    </p>
  );
}
