import { z } from "zod";

import { errorCodeSchema } from "./error-codes.ts";

/** 统一错误封套 ERR-RESP：`{ code, message, requestId }`。 */
export const errorResponseSchema = z
  .object({
    code: errorCodeSchema,
    message: z.string().min(1),
    requestId: z.string().uuid(),
  })
  .strict();

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
