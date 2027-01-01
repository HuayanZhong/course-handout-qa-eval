import fs from "node:fs";

import { healthResponseSchema } from "@handout/contracts";
import { summarizeOutcomes } from "@handout/deterministic";

export const evalOk = { fs, healthResponseSchema, summarizeOutcomes };
