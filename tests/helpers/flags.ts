import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, type APIRequestContext } from '@playwright/test';

interface Flag {
  defaultVariant: string;
  targeting?: { if: [unknown, string, string] };
}
interface FlagFile {
  flags: Record<string, Flag>;
}

const FLAG_FILE = path.resolve(__dirname, '../../app/src/flagd/demo.flagd.json');
// productCatalogFailure chỉ có hiệu lực với sản phẩm này.
export const FAILING_PRODUCT = 'OLJCESPC7Z';

export class FeatureFlags {
  private constructor(
    private readonly request: APIRequestContext,
    private readonly original: FlagFile,
    private readonly rawFile: string | null,
  ) {}

  static async open(request: APIRequestContext) {
    const response = await request.get('/feature/api/read');
    expect(response.status()).toBe(200);
    const original: FlagFile = await response.json();
    const active = Object.entries(original.flags)
      .filter(([, f]) => f.defaultVariant !== 'off' || (f.targeting && f.targeting.if[1] !== 'off'))
      .map(([name]) => name);
    expect(active, 'Mọi flag phải đang tắt. Chạy "npm run app:reset-flags" để khôi phục').toEqual([]);
    return new FeatureFlags(request, original, existsSync(FLAG_FILE) ? readFileSync(FLAG_FILE, 'utf8') : null);
  }

  /** Bật một flag, các flag khác giữ nguyên; chờ tới khi flagd áp dụng. */
  async set(name: string, variant: string) {
    const next = structuredClone(this.original);
    const flag = next.flags[name];
    if (flag.targeting) flag.targeting.if[1] = variant;
    else flag.defaultVariant = variant;
    await this.write(next);
    await expect.poll(() => this.variant(name), { timeout: 15_000 }).toBe(variant);
  }

  async restore() {
    await this.write(this.original);
    await expect
      .poll(async () => Object.values(await this.resolveAll()).filter(f => f.variant !== 'off').length, { timeout: 15_000 })
      .toBe(0);
    // flagd-ui ghi lại file ở dạng nén; trả về đúng nội dung ban đầu. Trên Linux file mới thuộc về
    // container nên không ghi đè được, phải thay bằng rename.
    if (this.rawFile?.includes('\n')) {
      // flagd-ui trả lời trước khi ghi xong, nên phải chờ bản nén xuất hiện rồi mới thay.
      await expect.poll(() => readFileSync(FLAG_FILE, 'utf8') !== this.rawFile, { timeout: 15_000 }).toBe(true);
      writeFileSync(`${FLAG_FILE}.restore`, this.rawFile);
      renameSync(`${FLAG_FILE}.restore`, FLAG_FILE);
    }
  }

  private async write(data: FlagFile) {
    expect((await this.request.post('/feature/api/write', { data: { data } })).status()).toBe(200);
  }

  private async variant(name: string) {
    return (await this.resolveAll())[name]?.variant;
  }

  private async resolveAll(): Promise<Record<string, { variant: string }>> {
    const response = await this.request.post('/flagservice/flagd.evaluation.v1.Service/ResolveAll', {
      data: { context: { product_id: FAILING_PRODUCT } },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).flags;
  }
}

/** Fixture `flags`: luôn trả flag về trạng thái ban đầu, kể cả khi test trượt. */
export const test = base.extend<{ flags: FeatureFlags }>({
  flags: async ({ playwright, baseURL }, use) => {
    const request = await playwright.request.newContext({ baseURL });
    const flags = await FeatureFlags.open(request);
    try {
      await use(flags);
    } finally {
      await flags.restore();
      await request.dispose();
    }
  },
});
