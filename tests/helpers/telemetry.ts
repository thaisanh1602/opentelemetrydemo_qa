import { expect, type APIRequestContext } from '@playwright/test';
import { docker } from './docker';

interface Attribute {
  key: string;
  value: { stringValue?: string; intValue?: string };
}
interface RawSpan {
  spanId: string;
  parentSpanId?: string;
  name: string;
  status?: { code?: number; message?: string };
  attributes?: Attribute[];
}
export interface Span extends RawSpan {
  service: string;
}
interface LogRecord {
  body?: unknown;
  traceId?: string;
  resource?: Record<string, string>;
}

export const STATUS_ERROR = 2;

// Chỉ thử lại khi kết nối bị ngắt (ECONNRESET), điều đôi khi xảy ra với cổng Docker trên Windows.
// Đây là bước đọc công cụ giám sát, nên không che lỗi của ứng dụng.
const RETRY = { maxRetries: 3 };

// Các cổng này do Docker cấp ngẫu nhiên.
const hostPort = (container: string, port: number) => docker('port', container, String(port)).split(/\s/)[0].split(':').pop();

export class Telemetry {
  private readonly jaeger = `http://localhost:${hostPort('jaeger', 16686)}/jaeger/ui/api/v3`;
  private readonly openSearch = `http://localhost:${hostPort('opensearch', 9200)}`;

  constructor(private readonly request: APIRequestContext) {}

  /** Log chứa đúng cụm từ này ở bất kỳ trường nào. */
  async logs(phrase: string): Promise<LogRecord[]> {
    const response = await this.request.get(`${this.openSearch}/otel-logs-*/_search`, {
      params: { size: 200, q: `"${phrase}"` },
      ...RETRY,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).hits.hits.map((h: { _source: LogRecord }) => h._source);
  }

  /** Tìm trace của lượt đặt hàng qua log của checkout, vì log này có user.id. */
  async checkoutTraceId(userId: string) {
    let traceId: string | undefined;
    await expect
      .poll(
        async () => {
          const logs = await this.logs(userId);
          traceId = logs.find(l => l.resource?.['service.name'] === 'checkout' && l.traceId)?.traceId;
          return traceId;
        },
        { timeout: 40_000 },
      )
      .toBeTruthy();
    return traceId!;
  }

  /** Lấy trace khi đã có span của mọi service cần thiết và không còn tăng thêm. */
  async trace(traceId: string, services: string[]) {
    let spans: Span[] = [];
    let raw = '';
    let previous = -1;
    await expect
      .poll(
        async () => {
          const response = await this.request.get(`${this.jaeger}/traces/${traceId}`, RETRY);
          if (!response.ok()) return false;
          raw = await response.text();
          spans = parseSpans(raw);
          const stable = spans.length === previous;
          previous = spans.length;
          return stable && services.every(s => spans.some(span => span.service === s));
        },
        { timeout: 60_000, intervals: [3_000] },
      )
      .toBe(true);
    return { spans, raw };
  }
}

function parseSpans(raw: string): Span[] {
  const { result } = JSON.parse(raw) as {
    result: { resourceSpans: { resource: { attributes: Attribute[] }; scopeSpans: { spans: RawSpan[] }[] }[] };
  };
  return result.resourceSpans.flatMap(({ resource, scopeSpans }) => {
    const service = resource.attributes.find(a => a.key === 'service.name')?.value.stringValue ?? '';
    return scopeSpans.flatMap(s => s.spans.map(span => ({ ...span, service })));
  });
}

export const attribute = (span: Span, key: string) => {
  const value = span.attributes?.find(a => a.key === key)?.value;
  return value?.stringValue ?? value?.intValue;
};
