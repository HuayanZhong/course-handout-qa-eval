import { Body, Controller, HttpCode, Post, Req } from "@nestjs/common";

import { qaAskRequestSchema, type QaAskRequest, type QaAskResponse } from "@handout/contracts";

import { ApiError } from "../../access/api-error";
import { getRequestContext } from "../../access/request-context";
import { ZodValidationPipe } from "../../access/zod-validation.pipe";
import { QaService, type RunQaInput } from "./qa.service";

/**
 * 问答接入端点 `POST /qa/ask`（无全局前缀；仅接受 BFF 转发，Global SupabaseAuthGuard 校验 JWT）。
 * `mode` / `requestId` 不出现在请求体（由服务端生成 / 内部传入）。
 */
@Controller("qa")
export class QaController {
  constructor(private readonly qaService: QaService) {}

  @Post("ask")
  @HttpCode(200)
  async ask(
    @Body(new ZodValidationPipe(qaAskRequestSchema)) request: QaAskRequest,
    @Req() rawRequest: object,
  ): Promise<QaAskResponse> {
    const ctx = getRequestContext(rawRequest);
    if (ctx === undefined) {
      throw new ApiError("UNAUTHORIZED");
    }
    const input: RunQaInput = { ctx, request, mode: "online" };
    return this.qaService.runQa(input);
  }
}
