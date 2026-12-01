# Công gia sư theo rank, vi phạm có duyệt, scan chứng chỉ bằng Claude

> Ngày 2026-12-01. Chi tiết ở [docs/11](../11-rank-vi-pham-spec.md). Sửa đổi một phần [ADR-0010](0010-centre-model.md) (C3, C10) và BR-TU-05.

Trước đây Admin đặt đơn giá công **theo từng lớp** (`PayRate`), học thử lấy đơn giá của đề xuất, và gia đình chấm sao gia sư **một lần mỗi tháng**. Chủ dự án muốn công chuẩn hóa theo năng lực gia sư và có kỷ luật rõ ràng.

## Quyết định

- **Công = đơn giá rank mỗi giờ × số giờ buổi.** 13 rank, 50.000 → 350.000 đ/giờ, +25.000 đ mỗi rank, lên rank mỗi 25 buổi tốt. Bỏ `PayRate` theo lớp và đơn giá của đề xuất học thử. Bậc lương là hằng số trong `@tms/contracts`.
- **Buổi tốt** = buổi đã dạy, đã được gia đình xác nhận, trung bình sao ≥ 4, không có vi phạm. Vì vậy gia đình chấm sao **từng buổi** (bỏ giới hạn mỗi tháng). Rank không giảm; gia sư cũ được tính lại từ lịch sử.
- **Rank và vi phạm nằm ở schedule-service**: đây là service duy nhất có cả buổi, xác nhận, điểm sao và giờ vào / bắt đầu / kết thúc. Billing nhận `TutorRankChanged`, `ViolationConfirmed`, `ViolationRevoked` và chỉ lo tiền.
- **Vi phạm không bao giờ tự áp phạt**: hệ thống tạo vi phạm chờ duyệt, gia sư giải trình, Giáo vụ xác nhận. Đếm theo từng loại: nhắc nhở → không công buổi đó → không công + trừ 100.000 đ → thông báo dừng hợp tác, Admin quyết định tạm ngưng.
- **Giờ thực tế của buổi** lấy từ các nút Vào lớp / Bắt đầu / Kết thúc trong app (lớp học diễn ra trên Meet / Zoom bên ngoài), cộng báo cáo của gia đình.
- **Scan chứng chỉ** gọi Claude API (vision, structured output), chỉ điền sẵn form, không lưu ảnh hay kết quả. Model cấu hình bằng `CREDENTIAL_SCAN_MODEL`. Thiếu key thì tính năng tự ẩn.

## Hệ quả

- `PayRate`, `PUT /billing/payroll/rates`, `PUT …/matches/{id}/pay-rate`, `ClassCreated.trialPay`, `PAY_RATE_REQUIRED` bị bỏ. Công đã vào kỳ lương giữ nguyên; công chưa chi tính lại theo rank.
- BR-TU-05 đổi: mỗi xác nhận buổi một điểm; nhận xét vẫn qua Giáo vụ duyệt, điểm không kèm nhận xét tự duyệt.
- Thêm một tích hợp ngoài (Anthropic) chứa dữ liệu cá nhân của gia sư; ghi ở docs/04, thông báo trước lần scan đầu.
- Giáo vụ có thêm hàng đợi vi phạm; Admin có thêm mục "gia sư cần quyết định".

## Phương án đã loại

- **Tự áp phạt ngay khi phát hiện**: nút bấm và giờ ghi nhận có thể sai (mạng, quên bấm); phạt tiền nhầm khó sửa hơn chờ Giáo vụ duyệt.
- **Lấy giờ vào / ra từ API Zoom, Google Meet**: chính xác nhất nhưng cần tài khoản trả phí / Workspace và tích hợp riêng cho mỗi nền tảng.
- **Buổi tốt = chỉ cần được xác nhận**: dễ đạt hơn, nhưng chủ dự án muốn rank phản ánh đánh giá thật của gia đình.
- **OCR tự chạy (Tesseract)**: miễn phí nhưng chỉ ra chữ thô, tách trường kém với ảnh chụp điện thoại và giấy tờ tiếng Việt.
