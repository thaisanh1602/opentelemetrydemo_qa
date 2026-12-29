# Kế hoạch thực hiện: Test tự động cho OpenTelemetry Demo

- **Phiên bản test:** 3.2.0 (commit `a099e92`)
- **Công cụ:** Playwright + TypeScript (UI, API), k6 (hiệu năng), pytest có sẵn trong repo (telemetry)
- **Trạng thái:** xong cả 8 giai đoạn (29/12/2026); workflow CI chưa chạy thử trên GitHub. Trừ mục có ghi "đã quan sát", các nhận định về hành vi dưới đây lấy từ mã nguồn, chưa chạy thử.

## 1. Cấu trúc thư mục

```text
OpenTelemetry Demo/
├── README.md             # Hướng dẫn chạy
├── KE_HOACH_TEST.md
├── BAO_CAO_LOI.md
├── .github/workflows/    # CI
├── evidence/             # Ảnh, trace của lỗi
├── app/                  # Mã nguồn demo 3.2.0, không sửa
├── config/               # Cấu hình riêng: cổng, giới hạn RAM
└── tests/
    ├── playwright.config.ts
    ├── pages/            # Page Object: Home, Product, Cart, Order
    ├── helpers/          # API client, tính tiền, bật/tắt flag
    ├── data/             # Thẻ, địa chỉ, sản phẩm
    ├── specs/
    │   ├── smoke/
    │   ├── api/
    │   ├── ui/
    │   ├── flags/        # Chạy tuần tự
    │   ├── kafka/
    │   └── telemetry/
    ├── scripts/          # Dựng, dừng demo
    └── perf/             # Script k6
```

## 2. Các giai đoạn

Từ giai đoạn 8, các lệnh `docker compose` bên dưới được gộp vào `npm run app:up`, `app:kafka`, `app:telemetry` và `app:down` (chạy trong `tests/`). Xem `README.md`.

### Giai đoạn 0: Chuẩn bị máy

- [ ] Đóng bớt tab Chrome và cửa sổ VS Code, để trống khoảng 4–5 GB RAM (lúc kiểm tra chỉ còn 1,3 GB).
- [ ] Giữ nguyên các container của dự án khác. Chúng dùng khoảng 1,4 GB.
- [ ] Không tăng RAM Docker, không tạo `.wslconfig`.

### Giai đoạn 1: Dựng ứng dụng

- [x] Clone đúng phiên bản. Giữ xuống dòng kiểu LF để script trong container không lỗi:

```powershell
git clone --depth 1 --branch 3.2.0 -c core.autocrlf=input https://github.com/open-telemetry/opentelemetry-demo.git app
```

- [x] Tạo `config/demo.env`. Cổng 8080 đang bị `shop-app` dùng nên chuyển sang 8090:

```ini
COMPOSE_PROJECT_NAME=otel-demo
ENVOY_PORT=8090
DEMO_VERSION=3.2.0
LOCUST_AUTOSTART=false
PUBLIC_OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:8090/otlp-http/v1/traces
PUBLIC_OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://localhost:8090/otlp-http/v1/logs
```

- [x] Tải image và khởi chạy cấu hình Core:

```powershell
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml pull
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml up -d --no-build
```

- [x] Dừng bộ tạo tải để tiết kiệm RAM, làm lại sau mỗi lần `up`: `docker stop load-generator`
- [x] Đặt thử một đơn (đã làm qua API; chưa kiểm tra bằng trình duyệt).

Nếu `pull` lỗi `TLS handshake timeout`, đặt `$env:COMPOSE_PARALLEL_LIMIT=4` rồi chạy lại.

**Xong khi:** không container nào khởi động lại liên tục và đặt được một đơn.

Dừng ứng dụng (chỉ tác động tới demo): dùng lại lệnh trên, thay `up -d --no-build` bằng `down`.

### Giai đoạn 2: Khung test và smoke

- [x] Khởi tạo Playwright, `baseURL` là `http://localhost:8090`, `testIdAttribute` là `data-cy`.
- [x] Mỗi test dùng `userId` riêng để không lẫn giỏ hàng.
- [x] Bật trace, ảnh và video khi test trượt.
- [x] Viết 4 smoke test: trang chủ, danh sách sản phẩm, thêm giỏ hàng, đặt hàng.

**Xong khi:** smoke đạt 3 lần liên tiếp.

**Kết quả:** đạt 5 vòng liên tiếp (20/20). Trước đó có 1 lần trượt trong 12 lượt, xem mục 4, dòng "Request bị treo".

Chạy: `cd tests`, rồi `npm run test:smoke`. Xem báo cáo: `npm run report`.

### Giai đoạn 3: Test API (P0)

| Mã | Kịch bản | Mong đợi |
|---|---|---|
| API-01 | `GET /api/products` | 200, 10 sản phẩm, đúng schema |
| API-02 | `GET /api/products/{id}` hợp lệ | 200, đúng ID và giá |
| API-03 | ID sản phẩm không tồn tại | 404 (*) |
| API-04 | Thêm cùng sản phẩm 2 lần | Số lượng cộng dồn |
| API-05 | `DELETE /api/cart` | 204, giỏ trống |
| API-06 | Thêm số lượng 0, hoặc âm khi giỏ trống | Bị từ chối (*) |
| API-07 | Thêm giỏ hàng thiếu `item` | 400 (*) |
| API-08 | Checkout bằng Visa, Mastercard | 200, có `orderId` và mã vận đơn |
| API-09 | Checkout thẻ sai số, hết hạn, Amex | 422, `PAYMENT_FAILED` |
| API-10 | Checkout giỏ trống | Bị từ chối (*) |
| API-11 | `GET /api/shipping` thiếu hoặc sai JSON | 400 (*) |
| API-12 | `GET /api/currency` | 200, có USD, EUR, JPY |
| API-13 | Mã tiền tệ không tồn tại | Lỗi 4xx rõ ràng (*) |
| API-14 | Gợi ý sản phẩm | 200, tối đa 4 sản phẩm |
| API-15 | Method không hỗ trợ trên mỗi endpoint | 405 |

(*) Kỳ vọng theo chuẩn REST, dự án không có đặc tả. Nếu kết quả khác, ghi nhận và phân loại trước khi báo lỗi.

**Kết quả:** 37 test, chạy 3 vòng giống nhau: 25 đạt, 12 trượt do 8 lỗi đã xác nhận trong `BAO_CAO_LOI.md`.

Test vướng lỗi được đánh dấu bằng `knownBug`, nên bộ test vẫn xanh. Khi lỗi được sửa, test đó báo đỏ để nhắc gỡ dấu. Nhóm API-13 làm bẩn service `currency` và tự khởi động lại nó, vì vậy phải giữ 1 worker.

Chạy: `npm run test:api`

### Giai đoạn 4: Test giao diện (P0)

| Mã | Kịch bản | Mong đợi |
|---|---|---|
| UI-01 | Mở trang chủ | Có sản phẩm, ảnh và giá |
| UI-02 | Mở chi tiết sản phẩm | Đúng thông tin, có gợi ý và quảng cáo |
| UI-03 | Thêm hàng rồi tải lại trang | Giỏ hàng còn nguyên |
| UI-04 | Tăng, giảm số lượng trong giỏ | Số lượng và tổng tiền đúng |
| UI-05 | Bấm Empty Cart | Giỏ trống |
| UI-06 | Đổi tiền tệ | Giá nhất quán giữa các trang |
| UI-07 | Đặt hàng 1 sản phẩm | Trang xác nhận đúng sản phẩm, giỏ trống |
| UI-08 | Đặt hàng nhiều sản phẩm | Tổng = tiền hàng + ship; ship gốc 8,99 USD mỗi món |
| UI-09 | Bỏ trống hoặc nhập sai định dạng form | Không gửi được đơn |
| UI-10 | Thẻ bị từ chối | Có thông báo lỗi, giỏ còn nguyên |
| UI-11 | Danh sách tháng hết hạn thẻ | Đủ 12 tháng, đúng tên |
| UI-12 | Thêm hàng khi giỏ hàng còn đang tải | Giỏ hiện đúng sản phẩm vừa thêm |

**Kết quả:** 13 test, chạy 3 vòng giống nhau: 10 đạt, 3 trượt do BUG-09, BUG-10, BUG-11. UI-12 được thêm sau khi UI-08 phát hiện BUG-11.

Chạy: `npm run test:ui`

**Xong khi (giai đoạn 3 và 4):** mọi test chạy ổn định 3 lần liên tiếp; mọi test trượt đều có báo cáo lỗi.

### Giai đoạn 5: Feature flag (P1)

Đọc và ghi flag qua `/feature/api/read` và `/feature/api/write`. Luôn khôi phục trạng thái ban đầu, kể cả khi test trượt.

| Mã | Flag | Mong đợi |
|---|---|---|
| FF-01 | `paymentFailure` = 100% | 422, `PAYMENT_FAILED` |
| FF-02 | `paymentUnreachable` | 500, không báo nhầm là thẻ bị từ chối |
| FF-03 | `productCatalogFailure` | Chỉ `OLJCESPC7Z` lỗi (sửa ở `targeting`, không phải `defaultVariant`) |
| FF-04 | `cartFailure` = 100% | Chỉ ảnh hưởng thao tác xóa giỏ; kiểm tra giỏ sau khi đặt hàng |
| FF-05 | `adFailure` | Vẫn mua hàng được |
| FF-06 | `imageSlowLoad` = 10sec | Ảnh chậm, trang vẫn thao tác được |
| FF-07 | `intlShippingSlowdown` = 5sec | Chỉ địa chỉ ngoài Mỹ bị chậm |

**Kết quả:** 8 test, chạy 3 vòng giống nhau: 5 đạt, 3 trượt do BUG-12, BUG-13, BUG-14.

Chạy: `npm run test:flags`. Phải giữ 1 worker vì flag áp dụng cho toàn hệ thống.

**Khôi phục flag:** test tự trả flag về ban đầu. Nếu bị ngắt giữa chừng (ví dụ bấm Ctrl+C), chạy `npm run app:reset-flags`.

### Giai đoạn 6: Kafka và telemetry (P1)

Chạy hai cấu hình riêng để tiết kiệm RAM. Cả hai chạy được mà không cần dừng container của dự án khác.

**Kafka**

```powershell
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml -f app/compose.full.yaml up -d --no-build kafka accounting fraud-detection checkout otel-collector
cd tests; npm run test:kafka
```

**Telemetry** (dừng `kafka`, `accounting`, `fraud-detection` trước)

```powershell
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml up -d --no-build --no-deps checkout
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml -f app/compose.observability.yaml up -d --no-build jaeger opensearch prometheus opamp-server otel-collector
cd tests; npm run test:telemetry
```

| Mã | Kịch bản | Mong đợi |
|---|---|---|
| KF-01 | Đặt một đơn 2 sản phẩm | `accounting` lưu đúng dữ liệu, `fraud-detection` nhận đơn |
| KF-02 | `kafkaQueueProblems` | `fraud-detection` chậm, checkout vẫn nhanh, mỗi đơn 1 bản ghi |
| KF-03 | `kafkaConsumerDead` | Đơn chờ trong Kafka, được xử lý khi consumer trở lại |
| KF-04 | `accounting` ngừng rồi chạy lại | Đơn không mất |
| KF-05 | `kafka` ngừng rồi chạy lại | Đơn không mất |
| TL-01 | Trace của một đơn | Một trace liền mạch qua 10 service |
| TL-02 | Thanh toán lỗi | Span lỗi trong Jaeger, log tra được theo trace ID |
| TL-03 | Bật `emitRawPii` | Không lộ CVV, email và số thẻ, cả hai kiểu viết số thẻ |
| TL-05 | `otel-collector` ngừng | Vẫn đặt hàng được |
| TL-04 | Bộ pytest có sẵn, phạm vi `minimal` | Đạt, trừ phần của `load-generator` đang tắt |

**Kết quả**
- Kafka: 6 test, 3 vòng giống nhau: 4 đạt, 2 trượt do BUG-15 và BUG-16.
- Telemetry: 5 test: 3 đạt, 2 trượt do BUG-17 và BUG-19. TL-05 được thêm ở giai đoạn 8.
- Pytest có sẵn: 52 đạt, 1 bỏ qua, 3 trượt; cả 3 là log, metric và trace của `load-generator` đang tắt.

### Giai đoạn 7: Hiệu năng (P2)

- [x] Đo baseline: 5 người dùng ảo, 3 lần, lấy trung vị.
- [x] Tăng dần 10, 20, 50 người dùng, dừng khi lỗi vượt 1%.
- [x] Chốt ngưỡng theo baseline.

**Kết quả ngày 29/12/2026** (p95, mili giây)

| Cấu hình | Người dùng | Request/giây | Lỗi | Duyệt | Giỏ hàng | Checkout |
|---|---|---|---|---|---|---|
| Mặc định | 5 (trung vị 3 lần) | 2,9–3,4 | 0–0,51% | 2.798 | 17 | 3.071 |
| Mặc định | 10 | 3,5 | 3,07% | 4.942 | 16 | 5.701 |
| RAM 100 MB | 5 (trung vị 3 lần) | 8,0–8,1 | 0% | 40 | 19 | 53 |
| RAM 100 MB | 10 | 16,1 | 0% | 45 | 21 | 65 |
| RAM 100 MB | 20 | 31,6 | 0% | 65 | 21 | 75 |
| RAM 100 MB | 50 | 77,4 | 0% | 115 | 32 | 89 |

Cấu hình mặc định bị nghẽn do BUG-18 nên dừng ở 10 người dùng. Với RAM 100 MB, 50 người dùng chưa phải giới hạn của hệ thống.

**Ngưỡng:** p95 duyệt < 200 ms, checkout < 300 ms, lỗi < 1%. Cấu hình mặc định không đạt cho tới khi BUG-18 được sửa.

**Chạy** (khoảng 7 phút):

```powershell
docker compose --env-file app/.env --env-file config/demo.env -f app/compose.yaml -f config/compose.memory.yaml up -d --no-build
docker stop load-generator
cd tests; npm run test:perf
```

Bỏ `-f config/compose.memory.yaml` để đo cấu hình mặc định.

Kết quả trên máy cá nhân chỉ dùng để so sánh giữa các lần chạy, không đại diện cho môi trường thật. Khi đo có 6 container `jepsen-etcd-lab` gần như không hoạt động.

### Giai đoạn 8: CI và báo cáo

- [x] Đưa dự án vào Git trên máy, bỏ qua `app/`, `node_modules/` và báo cáo. Chưa đẩy lên GitHub.
- [x] Viết GitHub Actions: smoke và P0 trên mỗi PR; P1 chạy hằng đêm.
- [ ] Chạy thử workflow trên GitHub.
- [x] Xuất HTML report, viết README hướng dẫn chạy và danh sách lỗi.

**Kết quả:** làm theo README từ một bản sao mới, chuyển qua lại giữa ba chế độ 3 vòng: smoke, Kafka và telemetry đạt cả 3 vòng; API và giao diện đạt; feature flag đạt 3 vòng sau lần sửa cuối. Việc chuyển chế độ làm lộ ra BUG-19.

## 3. Điểm nghi có lỗi, cần xác nhận khi chạy

| # | Nghi vấn | Vị trí trong `app/src` | Test |
|---|---|---|---|
| 1 | **Đã xác nhận, BUG-09.** Danh sách tháng ghi tháng 12 là "January" | `frontend/components/CheckoutForm/CheckoutForm.tsx:164` | UI-11 |
| 2 | **Đã xác nhận, BUG-10.** Thẻ bị từ chối nhưng giao diện không báo lỗi | `CartDetail.tsx`, hàm `onPlaceOrder` không bắt lỗi | UI-10 |
| 3 | **Đã xác nhận, BUG-05.** Có thể tạo giỏ hàng có tổng số lượng âm | `cart/src/cartstore/ValkeyCartStore.cs` | API-06 |
| 4 | **Đã xác nhận, BUG-13.** Xóa giỏ lỗi sau khi đặt hàng bị bỏ qua, khách có thể đặt trùng | `checkout/main.go`, `emptyUserCart` | FF-04 |
| 5 | Trừ tiền trước khi gọi shipping, không thấy bước hoàn tiền | `checkout/main.go`, `PlaceOrder` | Dừng `shipping` khi đặt hàng |
| 6 | **Đã xác nhận, BUG-07.** Tham số shipping sai trả 500 thay vì 400 | `frontend/pages/api/shipping.ts` | API-11 |
| 7 | **Đã xác nhận, BUG-02.** Đơn giá USD bị lệch khi đặt hàng: sản phẩm 209,95 nhưng đơn ghi 209,949999999 (đã quan sát) | `currency/src/server.cpp:200` | API-08, UI-08 |

Lưu ý mục 3: gửi số lượng âm để **giảm** hàng là thiết kế có chủ đích, giao diện dùng cách này. Chỉ coi là lỗi khi tổng số lượng trong giỏ thành âm.

Mục 5: nếu dừng hẳn `shipping`, bước báo giá sẽ lỗi trước khi trừ tiền. Cần giả lập báo giá thành công nhưng giao hàng thất bại.

## 4. Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| Thiếu RAM làm test trượt giả | Chạy từng cấu hình; kiểm tra `docker stats` khi test trượt |
| Flag dùng chung ảnh hưởng test khác | Nhóm `flags` chạy tuần tự, tách riêng |
| Dữ liệu telemetry đến chậm | Chờ theo điều kiện, không dùng thời gian chờ cố định |
| Request bị treo: `GET /api/products` một lần không có phản hồi (đã quan sát; một lần gọi API không qua trình duyệt cũng gặp hiện tượng tương tự và kết nối tới Jaeger cũng từng bị ngắt `ECONNRESET`, nên nhiều khả năng là lớp mạng Docker trên máy, chưa chứng minh) | Không bật tự chạy lại; nếu lặp lại, đối chiếu `traceparent` với log frontend. Bằng chứng: `evidence/SM-01-request-treo/` |
| Ảnh hưởng dự án khác | Dùng cổng 8090; không dùng `docker system prune` hoặc `docker stop` hàng loạt |

## 5. Tiêu chí hoàn thành

- 100% kịch bản P0 và P1 được chạy; ít nhất 95% P1 đạt.
- Mọi test P0 trượt đều gắn với một lỗi đã xác nhận.
- Mỗi lỗi có bước tái hiện, kết quả thực tế, kết quả mong đợi, và trace ID nếu có.
- Người khác chạy được bộ test chỉ bằng hướng dẫn trong README.
