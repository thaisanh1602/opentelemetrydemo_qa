import http from 'k6/http';
import { check, sleep } from 'k6';
import { uuidv4 } from './uuid.js';

// Chạy qua perf/run.mjs. k6 nằm trong mạng Docker của demo nên không đi qua cổng
// được Docker chuyển tiếp trên Windows, nơi từng có kết nối bị ngắt.
const BASE = __ENV.BASE_URL || 'http://frontend-proxy:8090';
const PRODUCTS = ['0PUK6V6EV0', '1YMWWN1N4O', '2ZYFJ3GM2N', '66VCHSJNUP', '6E92ZMYYFZ', '9SIQT8TOJO', 'L9ECAV7KIM', 'LS4PSXUNUM', 'OLJCESPC7Z', 'HQTGWGPNH4'];
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || '60s',
  thresholds: {
    'http_req_failed': ['rate<0.01'],
    'http_req_duration{group_name:browse}': [`p(95)<${__ENV.BROWSE_P95 || 200}`],
    'http_req_duration{group_name:cart}': ['p(95)<100000'], // chỉ để số liệu có trong kết quả
    'http_req_duration{group_name:checkout}': [`p(95)<${__ENV.CHECKOUT_P95 || 300}`],
  },
};

const tagged = (group_name, name, extra = {}) => ({ ...extra, tags: { group_name, name } });
const ok = response => check(response, { 'trả 200': r => r.status === 200 });

// Một lượt khách: xem 3 sản phẩm, thêm vào giỏ; khoảng 1/3 số lượt đặt hàng.
export default function () {
  const product = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];
  const userId = `perf-${uuidv4()}`;

  ok(http.get(`${BASE}/api/products?currencyCode=USD`, tagged('browse', 'products')));
  sleep(1);
  for (let i = 0; i < 3; i++) {
    const id = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];
    ok(http.get(`${BASE}/api/products/${id}?currencyCode=USD`, tagged('browse', 'product')));
    ok(http.get(`${BASE}/api/recommendations?productIds=${id}&sessionId=${userId}&currencyCode=USD`, tagged('browse', 'recommendations')));
    sleep(1);
  }
  const item = JSON.stringify({ userId, item: { productId: product, quantity: 1 } });
  ok(http.post(`${BASE}/api/cart`, item, tagged('cart', 'add to cart', { headers: JSON_HEADERS })));
  sleep(1);
  if (Math.random() < 1 / 3) {
    const order = JSON.stringify({
      userId,
      userCurrency: 'USD',
      email: 'perf@example.com',
      address: { streetAddress: '1600 Amphitheatre Parkway', city: 'Mountain View', state: 'CA', country: 'United States', zipCode: '94043' },
      creditCard: { creditCardNumber: '4432-8015-6152-0454', creditCardCvv: 672, creditCardExpirationYear: new Date().getFullYear() + 3, creditCardExpirationMonth: 1 },
    });
    ok(http.post(`${BASE}/api/checkout?currencyCode=USD`, order, tagged('checkout', 'checkout', { headers: JSON_HEADERS })));
  }
}

export function handleSummary({ metrics }) {
  const latency = group => {
    const values = metrics[`http_req_duration{group_name:${group}}`]?.values;
    return values && { median: values.med, p95: values['p(95)'], max: values.max };
  };
  return {
    stdout: JSON.stringify({
      requests: metrics.http_reqs.values.count,
      rps: metrics.http_reqs.values.rate,
      errorRate: metrics.http_req_failed.values.rate,
      browse: latency('browse'),
      cart: latency('cart'),
      checkout: latency('checkout'),
    }),
  };
}
