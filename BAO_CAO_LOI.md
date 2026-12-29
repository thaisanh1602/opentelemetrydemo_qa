# Báo cáo lỗi: OpenTelemetry Demo 3.2.0

- **Ngày kiểm thử:** 28–29/12/2026
- **Môi trường:** Docker Compose (Core; thêm Kafka cho BUG-15, 16; thêm Jaeger và OpenSearch cho BUG-17, 19), http://localhost:8090, Windows 10
- **Tái hiện:** mỗi lỗi có test tự động, cho kết quả giống nhau trong 3 vòng chạy
- **Chạy lại:** trong thư mục `tests`, dùng `npm run test:api`, `npm run test:ui`, `npm run test:flags`, `npm run test:kafka` hoặc `npm run test:telemetry`. Hai bộ cuối cần chạy `npm run app:kafka` hoặc `npm run app:telemetry` trước, xem `README.md`

Dự án không có đặc tả mã lỗi HTTP. Các lỗi về mã trạng thái (BUG-03, 06, 07, 08) đánh giá theo thông lệ REST; nhóm phát triển có thể chọn không sửa.

| Mã | Mức độ | Lỗi | Test |
|---|---|---|---|
| BUG-01 | Nghiêm trọng | Mã tiền tệ lạ cho phép đặt hàng với giá 0 | API-13a, 13b |
| BUG-13 | Nghiêm trọng | Đã trừ tiền và tạo vận đơn nhưng khách nhận lỗi 504 | FF-04 |
| BUG-15 | Nghiêm trọng | Đơn đặt lúc Kafka ngừng bị mất dù khách nhận xác nhận thành công | KF-05 |
| BUG-19 | Nghiêm trọng | Mất `otel-collector` thì phần lớn lượt báo giá ship và đặt hàng bị lỗi | TL-05 |
| BUG-04 | Cao | Sản phẩm không tồn tại làm hỏng cả giỏ hàng | API-07c |
| BUG-10 | Cao | Thẻ bị từ chối nhưng giao diện không báo gì | UI-10 |
| BUG-11 | Cao | Giỏ hàng hiện dữ liệu cũ nếu thêm hàng khi giỏ đang tải | UI-12 |
| BUG-17 | Cao | Số thẻ viết liền lộ nguyên vẹn trong trace khi bật `emitRawPii` | TL-03 |
| BUG-18 | Cao | Giới hạn RAM 20 MB làm `product-catalog` chậm hơn 20 lần, nghẽn cả cửa hàng | Hiệu năng |
| BUG-12 | Trung bình | Một sản phẩm lỗi làm hỏng cả mục gợi ý | FF-03 |
| BUG-14 | Trung bình | Ảnh chậm làm trang tiếp theo không tải được | FF-06 |
| BUG-16 | Trung bình | Flag độ trễ Kafka làm mỗi đơn bị gửi thêm hàng nghìn bản sao | KF-02 |
| BUG-02 | Trung bình | Đơn giá USD bị cắt phần lẻ | API-08b |
| BUG-05 | Trung bình | Giỏ hàng nhận số lượng 0 hoặc âm | API-06 |
| BUG-06 | Trung bình | Thiếu trường bắt buộc khi thêm giỏ hàng không bị báo 400 | API-07a, 07b |
| BUG-09 | Trung bình | Danh sách tháng hết hạn thẻ ghi tháng 12 là "January" | UI-11 |
| BUG-03 | Thấp | Sản phẩm không tồn tại trả 500 thay vì 404 | API-03 |
| BUG-07 | Thấp | Tham số shipping thiếu hoặc sai trả 500 thay vì 400 | API-11b |
| BUG-08 | Thấp | Đặt hàng với giỏ trống trả 500 thay vì 4xx | API-10b |

## BUG-01: Mã tiền tệ lạ cho phép đặt hàng với giá 0

**Các bước**
1. `POST /api/cart` thêm 1 sản phẩm `2ZYFJ3GM2N` (209,95 USD).
2. `POST /api/checkout?currencyCode=ZZZ` với `userCurrency` là `ZZZ`, thẻ hợp lệ.
3. `GET /api/currency`.

**Mong đợi:** đơn bị từ chối, danh sách tiền tệ không đổi.

**Thực tế:** trả 200 kèm mã đơn và mã vận đơn; giá hàng và phí ship đều là 0. `ZZZ` xuất hiện trong danh sách tiền tệ của mọi người dùng cho tới khi service `currency` khởi động lại.

**Nguyên nhân:** `app/src/currency/src/server.cpp:233` và `:237` tra tỷ giá bằng `currency_conversion[mã]`. Với `std::map`, toán tử này tự thêm khóa chưa có với giá trị 0.

**Gợi ý sửa:** tra bằng `find()` và trả `INVALID_ARGUMENT` khi không có mã.

## BUG-13: Đã trừ tiền và tạo vận đơn nhưng khách nhận lỗi 504

**Điều kiện:** kho dữ liệu giỏ hàng không phản hồi khi xóa giỏ. Tái hiện bằng flag `cartFailure` = `100%`.

**Các bước**
1. Bật flag, thêm 1 sản phẩm vào giỏ và đặt hàng.
2. Nhận lỗi, đặt lại lần nữa như khách thường làm.

**Mong đợi:** đơn đã trừ tiền thì khách nhận được xác nhận; xóa giỏ lỗi không làm hỏng đơn.

**Thực tế:** cả hai lần đều trả 504 sau 15 giây, giỏ hàng còn nguyên. Service `payment` ghi nhận 2 giao dịch hoàn tất và `shipping` tạo 2 vận đơn: khách mua trùng mà không biết.

**Nguyên nhân:** `PlaceOrder` trong `app/src/checkout/main.go` trừ tiền và giao hàng xong mới gọi `emptyUserCart`, và bỏ qua lỗi của bước này. Tuy nhiên lời gọi không có giới hạn thời gian, nên phản hồi bị giữ lại quá 15 giây và proxy trả 504.

**Gợi ý sửa:** đặt thời gian chờ ngắn cho bước xóa giỏ hoặc xóa giỏ ở chế độ nền; thêm khóa chống trùng (idempotency key) cho đặt hàng.

Sự cố được giả lập bằng flag có sẵn; phần cần sửa là cách checkout xử lý khi nó xảy ra.

## BUG-15: Đơn đặt lúc Kafka ngừng bị mất

**Các bước**
1. Chạy cấu hình có Kafka, dừng container `kafka`.
2. Đặt một đơn hàng: trả 200, thẻ bị trừ tiền.
3. Bật lại `kafka`, chờ hệ thống phục hồi.
4. Tìm đơn trong bảng `accounting."order"`.

**Mong đợi:** đơn được gửi lại khi Kafka chạy, hoặc có cơ chế đối soát.

**Thực tế:** đơn không bao giờ xuất hiện. Đơn đặt sau khi phục hồi thì được lưu bình thường.

**Đối chứng:** nếu chỉ `accounting` ngừng (KF-04) thì đơn chờ trong Kafka và được lưu đủ khi service chạy lại.

**Nguyên nhân:** `app/src/checkout/kafka/producer.go:52` đặt `RequiredAcks = NoResponse`, tức là không chờ Kafka xác nhận. `sendToPostProcessor` trong `app/src/checkout/main.go` chỉ ghi log khi lỗi, không gửi lại và không lưu tạm.

**Gợi ý sửa:** chờ xác nhận (`WaitForAll`) và lưu đơn vào hàng đợi bền vững trước khi gửi (transactional outbox).

## BUG-19: Mất otel-collector thì không đặt hàng được

**Các bước**
1. Dừng công cụ giám sát: `docker stop otel-collector`.
2. Lặp lại việc xem phí ship và đặt hàng trong khoảng 45 giây.

**Mong đợi:** cửa hàng vẫn bán được. Mất telemetry chỉ làm mất dữ liệu giám sát.

**Thực tế:** phần lớn lượt gọi chờ 5 giây rồi trả 500.

| Trạng thái collector | Báo giá ship lỗi | Đặt hàng lỗi |
|---|---|---|
| Đang chạy | 0/25 | 0/25 |
| Dừng, lần 1 (60 giây) | 5/7 | 5/7 |
| Dừng, lần 2 (45 giây) | 4/6 | 4/6 |
| Chạy lại | 0/41 | 0/41 |

Lỗi cũng xảy ra khi collector được tạo lại và nhận IP mới: `quote` vẫn gọi IP cũ khoảng 100 giây. Khi báo giá lỗi, giỏ hàng hiện phí ship **$ 0.00** thay vì báo lỗi.

**Nguyên nhân:** `quote` chỉ có một luồng xử lý. Bộ hẹn giờ trong `app/src/quote/public/index.php` gọi `forceFlush()` theo kiểu chờ, nên khi không nối được collector, mọi request phải đợi, có lúc tới 10 giây. `shipping` chỉ đợi `quote` 5 giây rồi trả lỗi.

**Gợi ý sửa:** đặt thời gian chờ gửi telemetry của `quote` rất ngắn (`OTEL_EXPORTER_OTLP_TIMEOUT`) và giảm số lần gửi lại, hoặc gửi telemetry ở tiến trình riêng. Giao diện cần báo lỗi khi không lấy được phí ship. Chưa thử các cách sửa này.

**Bằng chứng:** `evidence/BUG-19-phi-ship-0/`

## BUG-04: Sản phẩm không tồn tại làm hỏng cả giỏ hàng

**Các bước**
1. Thêm một sản phẩm hợp lệ vào giỏ.
2. Thêm sản phẩm `KHONGTONTAI` vào cùng giỏ: trả 200.
3. `GET /api/cart`.

**Mong đợi:** bước 2 bị từ chối, hoặc bước 3 vẫn trả các sản phẩm hợp lệ.

**Thực tế:** bước 3 trả 500, không đọc được cả sản phẩm hợp lệ.

**Nguyên nhân:** khi thêm không kiểm tra sản phẩm có tồn tại; khi đọc, `app/src/frontend/pages/api/cart.ts` lấy chi tiết mọi sản phẩm bằng `Promise.all`, một sản phẩm lỗi là hỏng toàn bộ.

## BUG-10: Thẻ bị từ chối nhưng giao diện không báo gì

**Các bước**
1. Thêm một sản phẩm vào giỏ.
2. Ở trang giỏ hàng, đổi số thẻ thành `4432-8015-6152-0455` (sai số kiểm tra).
3. Bấm Place Order.

**Mong đợi:** có thông báo thanh toán thất bại.

**Thực tế:** trang giữ nguyên, không có thông báo. Khách không biết đơn đã thất bại hay chưa. Giỏ hàng vẫn còn nguyên.

**Nguyên nhân:** API trả 422 kèm nội dung lỗi rõ ràng, nhưng `onPlaceOrder` trong `app/src/frontend/components/Cart/CartDetail.tsx` không bắt lỗi để hiển thị.

## BUG-11: Giỏ hàng hiện dữ liệu cũ nếu thêm hàng khi giỏ đang tải

**Các bước**
1. Làm chậm phản hồi `GET /api/cart`, ví dụ 3 giây.
2. Mở trang sản phẩm, bấm Add To Cart ngay khi nút xuất hiện.

**Mong đợi:** trang giỏ hàng hiện sản phẩm vừa thêm.

**Thực tế:** máy chủ đã lưu sản phẩm nhưng trang báo giỏ trống, hoặc thiếu sản phẩm vừa thêm nếu giỏ đã có hàng. Tải lại trang thì hiện đúng. Khách có thể thêm lại lần nữa và mua thừa.

**Tần suất:** không cần làm chậm nhân tạo vẫn gặp 5/8 lần trên máy kiểm thử đang thiếu RAM. Trong thí nghiệm đối chứng, bấm khi giỏ đã tải xong thì đúng 4/4, bấm khi đang tải thì sai 4/4.

**Nguyên nhân có khả năng nhất:** sau khi thêm hàng, `app/src/frontend/providers/Cart.provider.tsx` gọi `invalidateQueries`. Khi lần tải đầu chưa xong, React Query dùng tiếp request đang chạy, vốn chứa dữ liệu trước khi thêm. Quan sát khớp với điều này: không có request đọc giỏ mới sau khi thêm.

**Gợi ý sửa:** API thêm hàng đã trả về giỏ mới. Gọi `cancelQueries` trước khi thêm, hoặc chờ request cũ xong rồi mới tải lại.

**Bằng chứng:** `evidence/BUG-11-gio-hang-cu/`

## BUG-17: Số thẻ viết liền lộ trong trace

**Điều kiện:** flag `emitRawPii` đang bật. Mặc định flag này tắt.

**Các bước**
1. Bật flag, đặt hàng qua API với số thẻ `4432801561520454`.
2. Mở trace trong Jaeger, xem thuộc tính `demo.payment.card_number`.

**Mong đợi:** `****-****-****-0454`, như khi số thẻ có dấu gạch.

**Thực tế:** hiện đủ 16 số ở span của cả `checkout` và `payment`. CVV và email được che đúng.

**Nguyên nhân:** quy tắc che trong `app/src/otel-collector/otelcol-config.yml:305` chỉ khớp dạng `dddd-dddd-dddd-`. Bộ lọc `redaction` phía sau lại bỏ qua đúng trường này (`ignored_keys`), nên không còn lớp bảo vệ nào.

**Gợi ý sửa:** cho dấu gạch là tùy chọn trong biểu thức, và che toàn bộ nếu giá trị không khớp dạng nào.

## BUG-18: Giới hạn RAM 20 MB làm nghẽn cả cửa hàng

**Các bước:** chạy cấu hình mặc định rồi chạy `npm run test:perf`.

**Mong đợi:** với 5 người dùng, trang sản phẩm phản hồi trong vài chục mili giây.

**Thực tế:** cùng kịch bản, chỉ khác giới hạn RAM của `product-catalog` và `checkout`:

| Chỉ số | 20 MB (mặc định) | 100 MB |
|---|---|---|
| Mở một sản phẩm, gọi lẻ | khoảng 230 ms | khoảng 10 ms |
| p95 duyệt hàng, 5 người dùng | 2.798 ms | 40 ms |
| p95 checkout, 5 người dùng | 3.071 ms | 53 ms |
| Thông lượng, 10 người dùng | 3,5 request/giây | 16,1 request/giây |
| Tỷ lệ lỗi, 10 người dùng | 3,07% | 0% |

**Nguyên nhân:** 20 MB không đủ chứa chương trình đang chạy, nên hệ điều hành liên tục đẩy trang nhớ ra rồi đọc lại từ đĩa. `product-catalog` đã đọc 47 GB từ đĩa trong vài phút, trong khi truy vấn database chỉ mất dưới 0,1 ms. Sau khi nâng giới hạn, lượng đọc đĩa dừng hẳn.

**Gợi ý sửa:** tăng giới hạn trong `app/compose.yaml`. Khi chạy 50 người dùng, hai service dùng 26–29 MB, nên 50 MB có thể đã đủ; mới thử với 100 MB.

**Lưu ý:** mức chậm phụ thuộc tốc độ đĩa, nên máy khác có thể nhẹ hơn. Chưa xác định 3,07% lỗi là loại lỗi gì.

## BUG-12: Một sản phẩm lỗi làm hỏng cả mục gợi ý

**Các bước:** bật flag `productCatalogFailure` (chỉ sản phẩm `OLJCESPC7Z` lỗi), gọi `GET /api/recommendations` 20 lần.

**Mong đợi:** vẫn trả các sản phẩm gợi ý còn lại.

**Thực tế:** từ 6 đến 13 lần trong 20 lần trả 500, là những lần sản phẩm lỗi nằm trong danh sách gợi ý.

**Nguyên nhân:** `app/src/frontend/pages/api/recommendations.ts` dùng `Promise.all`, cùng kiểu với BUG-04.

## BUG-14: Ảnh chậm làm trang tiếp theo không tải được

**Các bước:** bật flag `imageSlowLoad` = `10sec`, mở trang chủ, bấm vào một sản phẩm.

**Mong đợi:** trang chi tiết mở ngay, ảnh hiện sau.

**Thực tế:** trang chi tiết chỉ hiện nội dung khi các ảnh chậm của trang chủ tải xong, khoảng 10 giây.

**Nguyên nhân:** với HTTP/1.1, trình duyệt mở tối đa 6 kết nối tới một địa chỉ. 5 ảnh chậm và 1 luồng `EventStream` theo dõi flag chiếm hết. Môi trường chạy HTTPS với HTTP/2 có thể không gặp lỗi này; chưa kiểm tra.

**Bằng chứng:** `evidence/BUG-14-anh-cham/`

## BUG-16: Flag độ trễ Kafka làm mỗi đơn bị gửi thêm hàng nghìn bản sao

**Các bước:** bật flag `kafkaQueueProblems` = `1sec`, đặt một đơn, đếm bản ghi trong topic `orders`.

**Mong đợi:** 1 bản ghi; `fraud-detection` chậm 1 giây, đúng như mô tả của flag.

**Thực tế:** 1.001 bản ghi. Với `5sec` là khoảng 5.000 bản ghi mỗi đơn.

**Ảnh hưởng:** hàng đợi ứ nặng hơn nhiều so với mô tả, vì mỗi bản sao cũng bị làm chậm. `accounting` bỏ qua bản trùng nên dữ liệu kế toán vẫn đúng. Theo mã nguồn, `fraud-detection` tính cả bản trùng vào số liệu đơn hàng; chưa kiểm tra số liệu này.

**Nguyên nhân:** giá trị flag là số mili giây, nhưng `app/src/checkout/main.go:666` dùng cùng giá trị đó làm số lần gửi thêm.

## BUG-02: Đơn giá USD bị cắt phần lẻ

**Các bước:** đặt 1 sản phẩm `2ZYFJ3GM2N` bằng USD, xem `items[0].cost` trong phản hồi.

**Mong đợi:** `units: 209, nanos: 950000000`

**Thực tế:** `units: 209, nanos: 949999999`

**Ảnh hưởng:** giao diện làm tròn 2 số nên không thấy, nhưng dữ liệu đơn hàng lệch với giá niêm yết.

**Nguyên nhân:** `app/src/currency/src/server.cpp:200` ép số thực sang số nguyên nên phần lẻ bị cắt, không được làm tròn. USD sang USD cũng đi qua bước quy đổi này.

## BUG-05: Giỏ hàng nhận số lượng 0 hoặc âm

**Các bước:** với giỏ trống, `POST /api/cart` với `quantity` là 0 hoặc -3.

**Mong đợi:** 400. **Thực tế:** 200, giỏ chứa sản phẩm số lượng 0 hoặc -3.

**Lưu ý khi sửa:** giao diện gửi số âm để giảm hàng đã có trong giỏ. Chỉ nên từ chối khi tổng số lượng sau khi cộng nhỏ hơn 0. Khi thử đặt giỏ có số lượng -1, đơn bị từ chối (500), không bị tính tiền âm.

## BUG-09: Danh sách tháng hết hạn thẻ ghi tháng 12 là "January"

**Các bước:** ở trang giỏ hàng, mở danh sách Month trong phần thanh toán.

**Mong đợi:** mục cuối là "December". **Thực tế:** mục cuối là "January", nên danh sách có hai "January".

**Ảnh hưởng:** giá trị gửi đi vẫn là 12, nhưng khách có thẻ hết hạn tháng 12 không tìm thấy tháng của mình, và người chọn nhầm "January" thứ hai sẽ gửi sai tháng.

**Vị trí:** `app/src/frontend/components/CheckoutForm/CheckoutForm.tsx:164`

## BUG-06: Thiếu trường bắt buộc khi thêm giỏ hàng

- **Thiếu `item`:** trả 500 thay vì 400.
- **Thiếu `userId`:** trả 200 và ghi vào giỏ tên `"undefined"`. Mọi client quên gửi `userId` sẽ dùng chung giỏ này.

## BUG-03, 07, 08: Lỗi của người gọi nhưng trả 500

| Mã | Yêu cầu | Thực tế | Mong đợi |
|---|---|---|---|
| BUG-03 | `GET /api/products/KHONGTONTAI` | 500 | 404 |
| BUG-07 | `GET /api/shipping` thiếu tham số hoặc JSON sai | 500 | 400 |
| BUG-08 | `POST /api/checkout` với giỏ trống | 500 | 4xx |

**Ảnh hưởng:** lỗi nhập liệu bị tính là lỗi máy chủ, làm sai số liệu và cảnh báo giám sát.
