import { redirect } from "next/navigation";
import { isDossiersEnabled } from "@/lib/customers";

export default function DossiersLayout({ children }: { children: React.ReactNode }) {
  if (!isDossiersEnabled()) redirect("/");
  return children;
}
