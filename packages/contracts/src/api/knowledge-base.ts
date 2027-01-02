import { z } from "zod";

import { handoutSyncStatusSchema } from "./enums.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";

/** 云端同步 / 索引状态（`GET /api/knowledge-base/status?handoutVersionId=`）：基础形状 + `updatedAt?`。 */
export const kbCloudStatusSchema = handoutSyncStatusSchema.extend({
  updatedAt: isoTimestampSchema.optional(),
});
export type KbCloudStatus = z.infer<typeof kbCloudStatusSchema>;
