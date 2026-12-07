-- Design-selection biocompatibility and toxicology assessment (ISO 10993-1:2025).
-- Adding the value only; no existing row changes to this type.
ALTER TYPE "public"."document_type" ADD VALUE IF NOT EXISTS 'biocompatibility_assessment';
