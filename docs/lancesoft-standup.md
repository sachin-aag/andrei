# LanceSoft — pack notes

Pilot pack for [LanceSoft Inc.](https://lancesoft.com/) and their [medical device & life sciences](https://lancesoftmedtech.com/) practice (Herndon, Virginia). Infra stand-up is **[Add a customer](./whitelabel-vercel-deploy.md#add-a-customer)** (`pnpm standup-customer -- … --slug lancesoft`). This file is pack/product notes only — do not copy it for the next tenant.

| Piece | Value |
|-------|--------|
| Vercel project | `andrei-lancesoft` |
| Pack env | `lancesoft` |
| Public host / `AUTH_URL` | `https://lancesoft.andreihealth.com` |
| Neon | `andrei-lancesoft` (`damp-violet-18836406`) |
| `GCS_BUCKET` | `andrei-493614-lancesoft-attachments` |
| `promptVersion` | `lancesoft-quality-v1` |
| Document types | Investigation Report, Design Verification, Document (`generic_document`), and Biocompatibility Assessment |
| Templates / Dossiers | On (`documentTemplatesEnabled`, `dossiersEnabled`) — same gallery as demo |

Word export uses the demo forms with LanceSoft chrome (`templates/lancesoft-*-template.docx`, rebuilt with `pnpm build-lancesoft-templates`). Criteria are the shared investigation / demo DV / biocompatibility sets. Conclusion stays visible. Pack Word import and Insights stay off. Generic Document Word upload is type-owned. Analytics is on.

First users are Andrei plus-aliases (`sachin@` / `aditya@` engineer, `+manager`, `+admin`), not `@lancesoft.com`.

## In git

- Pack id `lancesoft` in `src/lib/customers/`
- Branding / logos (`public/logo-lancesoft*.png` from [lancesoft.com](https://lancesoft.com/logofiinal.png))
- Demo document types, Templates gallery, and Dossiers
- Neon preview id in `CUSTOMER_NEON_PREVIEW_PROJECTS`
- GCS tenant `lancesoft` in `infra/gcs`

## Local overlay check

```bash
ANDREI_CUSTOMER=lancesoft
NEXT_PUBLIC_ANDREI_CUSTOMER=lancesoft
```

in `.env.local`, then `pnpm db:local:up` and `pnpm dev`. Open Templates, create a gallery document, and export Word. Dossiers should appear in the sidebar.

```bash
pnpm build-lancesoft-templates
```

## Follow-ups with LanceSoft (not blockers)

- Customer SOP / form numbers for the Word header and footer (today: demo form chrome, Andrei/MJ SOP strings stripped).
- Whether they also want CAPA as a structured type, or QRA, on this tenant.
