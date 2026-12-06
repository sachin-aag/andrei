"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { DOSSIER_TABS, dossierHref } from "@/lib/dossier/dto";

export function DossierHeader({
  dossierId,
  name,
  deviceClass,
  canEdit,
}: {
  dossierId: string;
  name: string;
  deviceClass: string | null;
  canEdit: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [busy, setBusy] = useState(false);
  const base = dossierHref(dossierId);

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const response = await fetch(`/api/dossiers/${dossierId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: draftName.trim() }),
    });
    setBusy(false);
    if (!response.ok) {
      toast.error("Could not rename the dossier");
      return;
    }
    setRenaming(false);
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    const response = await fetch(`/api/dossiers/${dossierId}`, { method: "DELETE" });
    if (!response.ok) {
      setBusy(false);
      toast.error("Could not delete the dossier");
      return;
    }
    router.push("/dossiers");
  }

  return (
    <header className="shrink-0 border-b border-[var(--border)] bg-[var(--card)] px-6 pt-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/dossiers"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <ChevronLeft className="size-3" aria-hidden />
            Dossiers
          </Link>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="truncate text-xl font-semibold tracking-tight" data-testid="dossier-name">
              {name}
            </h1>
            {canEdit && (
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 text-[var(--muted-foreground)]"
                aria-label="Rename dossier"
                onClick={() => {
                  setDraftName(name);
                  setRenaming(true);
                }}
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
            )}
            {deviceClass && <Badge variant="outline">Class {deviceClass}</Badge>}
            {!canEdit && <Badge variant="secondary">View only</Badge>}
          </div>
        </div>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Dossier actions">
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => setDeleting(true)}
                className="text-[var(--destructive)]"
              >
                <Trash2 className="size-4" aria-hidden />
                Delete dossier
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <nav className="mt-3 flex gap-1" aria-label="Dossier sections">
        {DOSSIER_TABS.map((tab) => {
          const href = `${base}${tab.href}`;
          const active = tab.href === "" ? pathname === base : pathname.startsWith(href);
          return (
            <Link
              key={tab.key}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "border-b-2 px-3 pb-2 text-sm transition-colors",
                active
                  ? "border-[var(--brand-600)] font-medium text-[var(--foreground)]"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent>
          <form onSubmit={rename}>
            <DialogHeader>
              <DialogTitle>Rename dossier</DialogTitle>
            </DialogHeader>
            <div className="my-4 space-y-2">
              <Label htmlFor="dossier-rename">Dossier name</Label>
              <Input
                id="dossier-rename"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                maxLength={200}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !draftName.trim()}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this dossier?</DialogTitle>
            <DialogDescription>
              The dossier and its uploaded files leave everyone&apos;s list. The audit trail keeps
              the record of what was uploaded and confirmed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={remove} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}
