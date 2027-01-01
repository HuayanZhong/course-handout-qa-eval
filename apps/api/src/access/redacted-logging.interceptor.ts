import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from "@nestjs/common";
import { type Observable, tap } from "rxjs";

import { writeAccessLog } from "./access-log";

interface HttpResponseLike {
  statusCode?: number;
}

/** 成功响应访问日志拦截器：只写脱敏白名单字段；错误路径由统一异常过滤器记录。 */
@Injectable()
export class RedactedLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger("AccessLog");

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") {
      return next.handle();
    }
    const http = context.switchToHttp();
    const request: unknown = http.getRequest();
    const response = http.getResponse<HttpResponseLike>();
    const requestObject: object = typeof request === "object" && request !== null ? request : {};

    return next.handle().pipe(
      tap({
        next: () => {
          writeAccessLog(this.logger, {
            request: requestObject,
            status: typeof response.statusCode === "number" ? response.statusCode : 200,
          });
        },
      }),
    );
  }
}
