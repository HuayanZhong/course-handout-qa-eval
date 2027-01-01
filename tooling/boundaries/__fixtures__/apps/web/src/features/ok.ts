import { healthResponseSchema } from "@handout/contracts";
import { formatLabel } from "@/lib/format";

export const okFeature = { schema: healthResponseSchema, label: formatLabel("ok") };
