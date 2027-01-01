import path from "node:path";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { healthResponseSchema } from "@handout/contracts";

export const sessionConfig = {
  dir: path.sep,
  createClient,
  createServerClient,
  schema: healthResponseSchema,
};
