import { Body, Controller, Get, HttpCode, Post, Query, Req } from "@nestjs/common";

import type { QaAskResponse, QaRecordsResponse } from "@handout/contracts";

import { ApiError } from "../../access/api-error";
import { getRequestContext, type RequestContext } from "../../access/request-context";
import { QaService, type RunQaInput } from "./qa.service";

/**
 * 问答接入端点 `POST /qa/ask`、`GET /qa/records`（无全局前缀；仅接受 BFF 转发，
 * Global SupabaseAuthGuard 校验 JWT）。`mode` / `requestId` 不出现在请求体（由服务端生成 / 内部传入）。
 */
@Controller("qa")
export class QaController {
  constructor(private readonly qaService: QaService) {}

  @Post("ask")
  @HttpCode(200)
  async ask(@Body() request: unknown, @Req() rawRequest: object): Promise<QaAskResponse> {
    const input: RunQaInput = { ctx: requireContext(rawRequest), request, mode: "online" };
    return this.qaService.runQa(input);
  }

  @Get("records")
  async listRecords(
    @Query() query: unknown,
    @Req() rawRequest: object,
  ): Promise<QaRecordsResponse> {
    return this.qaService.listRecords(requireContext(rawRequest), query);
  }
}

function requireContext(rawRequest: object): RequestContext {
  const ctx = getRequestContext(rawRequest);
  if (ctx === undefined) {
    throw new ApiError("UNAUTHENTICATED");
  }
  return ctx;
}
