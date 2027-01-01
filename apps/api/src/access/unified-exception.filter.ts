import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from "@nestjs/common";

import { ERROR_CODE_HTTP_STATUS, errorResponseSchema } from "@handout/contracts";

import { writeAccessLog } from "./access-log";
import { mapExceptionToError } from "./error-mapping";
import { asRequestObject, getRequestId } from "./request-context";

interface ErrorResponseLike {
  status(statusCode: number): { json(body: unknown): unknown };
}

/**
 * 全局统一异常过滤器（ERR-RESP）：
 * - ApiError / HttpException / 未预期异常统一输出 `{ code, message, requestId }`；
 * - 未预期异常兜底 `INTERNAL_ERROR`（500），不泄露原始错误；
 * - 记录一条脱敏访问日志（错误码 + 白名单元数据）。
 */
@Catch()
export class UnifiedExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("AccessLog");

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = asRequestObject(http.getRequest());
    const response = http.getResponse<ErrorResponseLike>();

    const mapped = mapExceptionToError(exception);
    const body = errorResponseSchema.parse({
      code: mapped.code,
      message: mapped.message,
      requestId: getRequestId(request),
    });

    writeAccessLog(this.logger, {
      request,
      status: ERROR_CODE_HTTP_STATUS[mapped.code],
      errorCode: mapped.code,
    });

    if (mapped.code === "INTERNAL_ERROR") {
      this.logger.error(JSON.stringify({ requestId: body.requestId, errorCode: mapped.code }));
    }

    response.status(ERROR_CODE_HTTP_STATUS[mapped.code]).json(body);
  }
}
