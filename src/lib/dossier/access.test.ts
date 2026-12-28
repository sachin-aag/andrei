import { describe, expect, it } from "vitest";
import { canCreateDossier, dossierPermission } from "@/lib/dossier/access";
import {
  dossierHolderDocumentNo,
  dossierHolderMetadata,
} from "@/lib/dossier/holder";
import { isVaultIngestHolderMetadata } from "@/lib/reports/vault-ingest-holder";
import {
  AMI_PACK,
  CONVERGENT_PACK,
  DEMO_PACK,
  LANCESOFT_PACK,
  MJ_PACK,
  XPER_PACK,
} from "@/lib/customers";

const dossier = { ownerId: "owner" };

describe("dossierPermission", () => {
  it("lets the owner and admins edit", () => {
    expect(dossierPermission({ id: "owner", role: "engineer" }, dossier, null)).toBe("edit");
    expect(dossierPermission({ id: "admin", role: "admin" }, dossier, null)).toBe("edit");
  });

  it("follows explicit grants", () => {
    expect(dossierPermission({ id: "u", role: "engineer" }, dossier, "editor")).toBe("edit");
    expect(dossierPermission({ id: "u", role: "manager" }, dossier, "viewer")).toBe("view");
  });

  it("gives QA read-only access to every dossier, even with an editor grant", () => {
    expect(dossierPermission({ id: "qa", role: "qa" }, dossier, null)).toBe("view");
    expect(dossierPermission({ id: "qa", role: "qa" }, dossier, "editor")).toBe("view");
  });

  it("hides other people's dossiers from engineers and managers", () => {
    expect(dossierPermission({ id: "u", role: "engineer" }, dossier, null)).toBe("none");
    expect(dossierPermission({ id: "u", role: "manager" }, dossier, null)).toBe("none");
  });

  it("lets every role except QA create dossiers", () => {
    expect(canCreateDossier({ id: "u", role: "engineer" })).toBe(true);
    expect(canCreateDossier({ id: "u", role: "manager" })).toBe(true);
    expect(canCreateDossier({ id: "u", role: "admin" })).toBe(true);
    expect(canCreateDossier({ id: "u", role: "qa" })).toBe(false);
  });
});

describe("dossier ingest holder", () => {
  it("reuses the vault-holder flag so report lists hide it", () => {
    const metadata = dossierHolderMetadata("d1");
    expect(isVaultIngestHolderMetadata(metadata)).toBe(true);
    expect(metadata).toMatchObject({ dossierIngestHolder: true, dossierId: "d1" });
  });

  it("uses a per-dossier document number distinct from the vault holder", () => {
    expect(dossierHolderDocumentNo("d1")).toBe("__dossier_ingest__:d1");
    expect(dossierHolderDocumentNo("d1")).not.toBe("__vault_ingest__");
  });
});

describe("dossiersEnabled pack flag", () => {
  it("is on for demo and LanceSoft", () => {
    expect(DEMO_PACK.dossiersEnabled).toBe(true);
    expect(LANCESOFT_PACK.dossiersEnabled).toBe(true);
    for (const pack of [MJ_PACK, CONVERGENT_PACK, XPER_PACK, AMI_PACK]) {
      expect(pack.dossiersEnabled, pack.id).toBe(false);
    }
  });
});
