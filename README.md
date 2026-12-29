# Test tự động cho OpenTelemetry Demo

Bộ test cho [OpenTelemetry Demo](https://github.com/open-telemetry/opentelemetry-demo) (Astronomy Shop) phiên bản 3.2.0: giao diện, API, feature flag, Kafka, telemetry và hiệu năng.

Bộ test đã tìm ra 19 lỗi của ứng dụng, xem [BAO_CAO_LOI.md](BAO_CAO_LOI.md).

## Cần có

- Git
- Node.js 22
- Docker Desktop (hoặc Docker Engine kèm Compose v2), cấp ít nhất 7 GB RAM cho Docker
- Cổng 8090 còn trống

## Chạy lần đầu

```bash
cd tests
npm ci
npx playwright install chromium
npm run app:up
npm run test:smoke
```

`npm run app:up` tải mã nguồn demo 3.2.0 vào `app/`, tải image, khởi chạy và chờ cửa hàng sẵn sàng tại http://localhost:8090. Lần đầu lâu hơn vì phải tải image.

Trên Linux, nếu test `flags` báo lỗi khi ghi flag, chạy `chmod -R a+rwX app/src/flagd` ở thư mục gốc.

## Các nhóm test

Chạy mọi lệnh trong `tests/`. Mỗi nhóm cần demo ở đúng chế độ; lệnh `app:*` tự chuyển chế độ và dừng phần không cần.

| Nhóm | Dựng demo | Chạy test | Số test |
|---|---|---|---|
| Smoke | `npm run app:up` | `npm run test:smoke` | 4 |
| API | `npm run app:up` | `npm run test:api` | 37 |
| Giao diện | `npm run app:up` | `npm run test:ui` | 13 |
| Feature flag | `npm run app:up` | `npm run test:flags` | 8 |
| Kafka | `npm run app:kafka` | `npm run test:kafka` | 6 |
| Telemetry | `npm run app:telemetry` | `npm run test:telemetry` | 5 |
| Hiệu năng (k6, khoảng 7 phút) | `npm run app:up` | `npm run test:perf` | |

- Xem báo cáo HTML của lần chạy gần nhất: `npm run report`
- Dừng và xóa container của demo: `npm run app:down`
- Test Kafka và telemetry tự bỏ qua nếu demo chưa ở đúng chế độ.
- Không tăng số worker. Feature flag áp dụng cho cả hệ thống và vài test dừng hoặc khởi động lại container.

`app:*` nâng giới hạn RAM của `product-catalog` và `checkout` lên 100 MB, vì mức 20 MB mặc định làm cả cửa hàng chậm (BUG-18). Để giữ mức mặc định: `npm run app:up -- --default-limits`.

## Đọc kết quả

Test luôn kiểm tra hành vi **đúng**. Test đang vướng một lỗi đã biết được đánh dấu bằng `knownBug('BUG-xx', ...)`:

- Lỗi còn đó: test trượt đúng như dự đoán và được tính là đạt.
- Lỗi đã được sửa: test báo đỏ với dòng `Expected to fail, but passed`. Khi đó gỡ `knownBug` khỏi test và cập nhật báo cáo lỗi.

Khi một test đỏ, mở báo cáo HTML để xem ảnh, video và trace.

## CI

| Workflow | Khi nào chạy | Nội dung |
|---|---|---|
| [pr.yml](.github/workflows/pr.yml) | Mỗi PR và mỗi lần đẩy lên `main` | Smoke, API, giao diện |
| [nightly.yml](.github/workflows/nightly.yml) | 1 giờ sáng giờ Việt Nam, hoặc chạy tay | Feature flag, Kafka, telemetry |

Báo cáo HTML nằm trong mục Artifacts của mỗi lần chạy. Test hiệu năng không chạy trên CI vì kết quả phụ thuộc vào máy.

## Cấu trúc

```text
app/        Mã nguồn demo, tự tải về, không commit và không sửa
config/     Cổng, giới hạn RAM riêng của dự án này
evidence/   Ảnh và trace cho các lỗi trong báo cáo
tests/
  specs/    Test theo nhóm
  pages/    Page Object
  helpers/  API client, tính tiền, flag, Docker, telemetry
  data/     Sản phẩm, thẻ, địa chỉ mẫu
  perf/     Script k6
  scripts/  Dựng và dừng demo
```

Mở file trace: `npx playwright show-trace ../evidence/BUG-11-gio-hang-cu/trace.zip`

## Khi gặp sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| `TLS handshake timeout` khi tải image | Chạy lại lệnh `app:*`; phần đã tải được giữ lại |
| Cổng 8090 đã bị dùng | Dừng chương trình đang dùng cổng đó |
| Báo "Mọi flag phải đang tắt" (thường do bấm Ctrl+C giữa chừng) | `npm run app:reset-flags` |
| Nhiều test chậm hoặc hết thời gian chờ | Kiểm tra RAM bằng `docker stats`, đóng bớt chương trình khác |

Kế hoạch, danh sách kịch bản và số đo hiệu năng: [KE_HOACH_TEST.md](KE_HOACH_TEST.md).
