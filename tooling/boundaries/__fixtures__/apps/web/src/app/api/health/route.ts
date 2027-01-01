import { readFileSync } from "node:fs";

import { healthResponseSchema } from "@handout/contracts";
import { sessionConfig } from "@/server/session";

export function GET(): unknown {
  return { schema: healthResponseSchema, session: sessionConfig, readFileSync };
}
