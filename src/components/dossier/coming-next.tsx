/** Placeholder for dossier tabs that land in a later commit of this checkpoint. */
export function DossierComingNext({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mx-auto max-w-xl px-6 py-16 text-center">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">{detail}</p>
    </div>
  );
}
