import type { ReactNode } from "react";

import { healthResponseSchema } from "@handout/contracts";
import { formatLabel } from "@/lib/format";

export default function Page(): ReactNode {
  const label = formatLabel(healthResponseSchema.parse({ status: "ok" }).status);
  return <main>{label}</main>;
}
