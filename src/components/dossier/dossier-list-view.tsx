"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderCheck, Loader2, Plus } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dossierHref, type DossierSummaryDto } from "@/lib/dossier/dto";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function DossierListView({
  dossiers,
  canCreate,
}: {
  dossiers: DossierSummaryDto[];
  canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-10 py-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dossiers</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Upload an IVDR technical file as you keep it, confirm how it was sorted, and get a
            cited completeness and consistency report.
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => setOpen(true)} data-testid="new-dossier">
            <Plus className="size-4" aria-hidden />
            New dossier
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-10 py-6">
        {dossiers.length === 0 ? (
          <div className="mx-auto mt-16 flex max-w-md flex-col items-center text-center">
            <FolderCheck className="size-10 text-[var(--muted-foreground)]" aria-hidden />
            <h2 className="mt-4 text-lg font-medium">No dossiers yet</h2>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Start with the device scope (Basic UDI-DI, class, notified body), then upload the
              technical documentation folder or zip.
            </p>
            {canCreate && (
              <Button className="mt-6" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden />
                New dossier
              </Button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="dossier-list">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <th className="py-2 pr-4 font-medium">Dossier</th>
                <th className="py-2 pr-4 font-medium">Class</th>
                <th className="py-2 pr-4 font-medium">Files</th>
                <th className="py-2 pr-4 font-medium">Owner</th>
                <th className="py-2 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {dossiers.map((dossier) => (
                <tr
                  key={dossier.id}
                  className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--muted)]/40"
                >
                  <td className="py-3 pr-4">
                    <Link
                      href={dossierHref(dossier.id)}
                      className="font-medium text-[var(--foreground)] hover:underline"
                    >
                      {dossier.name}
                    </Link>
                    {dossier.permission === "view" && (
                      <Badge variant="secondary" className="ml-2">
                        View only
                      </Badge>
                    )}
                  </td>
                  <td className="py-3 pr-4">{dossier.deviceClass ? `Class ${dossier.deviceClass}` : "—"}</td>
                  <td className="py-3 pr-4 tabular-nums">{dossier.fileCount}</td>
                  <td className="py-3 pr-4">{dossier.ownerName ?? "—"}</td>
                  <td className="py-3 text-[var(--muted-foreground)]">
                    {dateFormat.format(new Date(dossier.updatedAt))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <CreateDossierDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function CreateDossierDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const response = await fetch("/api/dossiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        dossier?: { id: string };
        error?: string;
      };
      if (!response.ok || !data.dossier) {
        throw new Error(data.error ?? "Could not create the dossier");
      }
      // Overview lists the onboarding steps; upload first so scope can be pre-filled.
      router.push(dossierHref(data.dossier.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the dossier");
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={create}>
          <DialogHeader>
            <DialogTitle>New dossier</DialogTitle>
            <DialogDescription>
              Name it after the device. You will confirm the scope (Basic UDI-DI, class, notified
              body) before uploading files.
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-2">
            <Label htmlFor="dossier-name">Dossier name</Label>
            <Input
              id="dossier-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. NeckarAmp CT/NG Real-Time PCR Kit"
              autoFocus
              maxLength={200}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating || !name.trim()}>
              {creating && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Create dossier
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
