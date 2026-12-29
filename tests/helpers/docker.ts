import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';

export const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });

export function isRunning(container: string) {
  try {
    return docker('inspect', '-f', '{{.State.Running}}', container).trim() === 'true';
  } catch {
    return false;
  }
}

export async function startAndWaitHealthy(container: string) {
  docker('start', container);
  await expect
    .poll(() => docker('inspect', '-f', '{{.State.Health.Status}}', container).trim(), { timeout: 60_000 })
    .toBe('healthy');
}

const query = (sql: string) =>
  docker('exec', 'astronomy-db', 'psql', '-U', 'postgres', '-d', 'astronomy_db', '-At', '-c', sql).trim();

/** Đơn hàng như service accounting đã lưu, hoặc null nếu chưa có. */
export function accountingOrder(orderId: string) {
  if (!/^[0-9a-f-]{36}$/.test(orderId)) throw new Error(`orderId không hợp lệ: ${orderId}`);
  const json = query(`
    select json_build_object(
      'trackingId', s.shipping_tracking_id,
      'country', s.country,
      'shipping', json_build_object('currencyCode', s.shipping_cost_currency_code, 'units', s.shipping_cost_units, 'nanos', s.shipping_cost_nanos),
      'items', (select json_agg(json_build_object('productId', i.product_id, 'quantity', i.quantity,
                  'cost', json_build_object('currencyCode', i.item_cost_currency_code, 'units', i.item_cost_units, 'nanos', i.item_cost_nanos))
                  order by i.product_id)
                from accounting.orderitem i where i.order_id = s.order_id))
    from accounting.shipping s where s.order_id = '${orderId}'`);
  return json ? JSON.parse(json) : null;
}

const fraudLogs = () => docker('logs', 'fraud-detection');

export const fraudDetectionSaw = (orderId: string) => fraudLogs().includes(`Consumed record with orderId: ${orderId}`);

/** Vị trí bản ghi đầu tiên của đơn trong topic orders, theo log của fraud-detection. */
export function firstOffset(orderId: string) {
  const match = fraudLogs().match(new RegExp(`orderId: ${orderId},.*?offset=(\\d+)`));
  if (!match) throw new Error(`fraud-detection chưa nhận đơn ${orderId}`);
  return Number(match[1]);
}
