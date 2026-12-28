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
| Document types | Investigation Report (`investigation_report`) and Design Verification (`design_verification`) |

Word export uses the demo investigation and DV forms with LanceSoft chrome (`templates/lancesoft-*-template.docx`, rebuilt with `pnpm build-lancesoft-templates`). Criteria are the shared investigation / demo DV sets. Conclusion stays visible. Word import, Insights, and the Templates gallery stay off. Analytics is on.

First users are Andrei plus-aliases (`sachin@` / `aditya@` engineer, `+manager`, `+admin`), not `@lancesoft.com`.

## In git

- Pack id `lancesoft` in `src/lib/customers/`
- Branding / logos (`public/logo-lancesoft*.png` from [lancesoft.com](https://lancesoft.com/logofiinal.png))
- Investigation + demo DV enablement
- Neon preview id in `CUSTOMER_NEON_PREVIEW_PROJECTS`
- GCS tenant `lancesoft` in `infra/gcs`

## Local overlay check

```bash
ANDREI_CUSTOMER=lancesoft
NEXT_PUBLIC_ANDREI_CUSTOMER=lancesoft
```

in `.env.local`, then `pnpm db:local:up` and `pnpm dev`. Create one investigation report and one design verification report, then export Word.

```bash
pnpm build-lancesoft-templates
```

## Follow-ups with LanceSoft (not blockers)

- Customer SOP / form numbers for the Word header and footer (today: demo form chrome, Andrei/MJ SOP strings stripped).
- Whether they also want CAPA, QRA, or generic Document on this tenant.
