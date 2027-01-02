/** 适配器调用记录（测试断言调用入参 / 零网络等；fixture 适配器内置可选记录器）。 */
export type AdapterKind = "desktop" | "cloud";

export interface AdapterCall {
  adapter: AdapterKind;
  method: string;
  input?: unknown;
}

export interface AdapterCallRecorder {
  readonly calls: AdapterCall[];
  record(adapter: AdapterKind, method: string, input?: unknown): void;
  count(method?: string): number;
  last(method?: string): AdapterCall | undefined;
}

export function createAdapterCallRecorder(): AdapterCallRecorder {
  const calls: AdapterCall[] = [];
  return {
    calls,
    record(adapter, method, input) {
      calls.push(input === undefined ? { adapter, method } : { adapter, method, input });
    },
    count(method) {
      return method === undefined
        ? calls.length
        : calls.filter((call) => call.method === method).length;
    },
    last(method) {
      if (method === undefined) {
        return calls[calls.length - 1];
      }
      for (let index = calls.length - 1; index >= 0; index -= 1) {
        const call = calls[index];
        if (call !== undefined && call.method === method) {
          return call;
        }
      }
      return undefined;
    },
  };
}
