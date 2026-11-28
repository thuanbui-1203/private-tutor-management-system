# Mô hình trung tâm: Giáo vụ, học sinh và phụ huynh là khách hàng của trung tâm

> Ngày 2026-11-29. Chi tiết, so sánh với phần gia sư đã có và các phase P0–P7 nằm ở [docs/08](../08-trung-tam-spec.md). ADR này chỉ tóm tắt các quyết định C1–C10 đã chốt.

Hệ thống ban đầu được làm cho giáo viên độc lập: mỗi học sinh thuộc một giáo viên (`Student.tutorId`), Admin chỉ là chủ trung tâm có thể dạy. Chủ dự án chuyển sang mô hình **trung tâm gia sư**: trung tâm nhận yêu cầu học của gia đình, ghép gia sư, xếp học thử, thu học phí về tài khoản trung tâm và trả công cho gia sư. Vẫn là **một trung tâm** cho mỗi lần triển khai ([ADR-0001](0001-single-tenant-deployment.md)).

## Quyết định

| # | Quyết định |
|---|---|
| C1 | Đăng nhập **Google hoặc email + mật khẩu đã xác minh** ([ADR-0004](0004-firebase-authentication.md)), không theo đề xuất "chỉ Google" |
| C2 | Thêm vai trò **`STAFF` (Giáo vụ)**: duyệt hồ sơ gia sư, tiếp nhận yêu cầu học, ghép gia sư, xếp học thử, quản lý lớp, học sinh, hóa đơn, khiếu nại. **Không** xem số tài khoản ngân hàng đầy đủ, không chi lương, không xem audit, không phân quyền. Chỉ ADMIN cấp hoặc thu hồi; không ai tự chọn STAFF hay ADMIN khi đăng ký |
| C3 | **Học thử** 1–2 buổi mỗi yêu cầu: miễn phí cho gia đình, trung tâm trả gia sư đủ đơn giá buổi |
| C4 | **Vắng không phép hoặc báo nghỉ dưới 24 giờ**: thu phí gia đình theo `chargeAbsent` (BR-BI-08), gia sư không được công cho học sinh đó. BR-PY-01 "cả lớp không ai đến thì không có công" giữ nguyên |
| C5 | Báo nghỉ **từ 24 giờ** trở lên là `EXCUSED`: không thu phí, không tính công |
| C6 | Sau buổi, gia đình **xác nhận** hoặc **phản ánh trong 48 giờ**; quá hạn tự xác nhận. Buổi đang bị phản ánh chưa đủ điều kiện chi trả công |
| C7 | Chốt lương **theo tháng**, giữ luồng sandbox một QR tự chia (docs/07 §6) |
| C8 | File vẫn lưu trên RTDB qua port `FileStorage`, không thêm MinIO |
| C9 | Học sinh và phụ huynh là **khách hàng của trung tâm**; một học sinh học nhiều lớp với nhiều gia sư; bỏ `Student.tutorId`, quyền của gia sư suy ra từ ghi danh |
| C10 | Học phí thu về **tài khoản trung tâm**. Gia đình chỉ thấy học phí niêm yết; gia sư chỉ thấy đơn giá công của mình (`PayRate`) |

## Hệ quả

- **Vai trò thứ năm** (P0, đã làm): `Role` trong `@tms/contracts` và enum `Role` của identity-service có `STAFF`. Gateway không đổi cách định tuyến; mỗi service kiểm tra `@Roles(...)` và dùng `isCentreRole` (ADMIN, STAFF) cho phạm vi "mọi giáo viên". Ma trận đầy đủ ở [docs/02 §2b](../02-cac-service.md), kiểm tra hai chiều bằng test end-to-end. Giáo vụ không dạy, nên học sinh và lớp do Giáo vụ tạo luôn ghi `tutorId`.
- **Ranh giới dữ liệu giữ nguyên** ([ADR-0003](0003-postgresql-database-per-service.md)): mỗi khái niệm mới thuộc một service (`FamilyLink`, `LearningProfile` ở student; `LearningRequest`, học thử ở class; `LeaveRequest`, `SessionConfirmation` ở schedule; nội dung buổi, bài tập ở academic-service mới). Quan hệ giữa service đi qua event có trong docs/01 §5 và contract test.
- **Bỏ `Student.tutorId` theo nhiều bước** (P1): thêm bảng quyền suy ra từ ghi danh, ghi song song, chuyển đọc, rồi mới xóa cột, để dữ liệu đang chạy trên VPS không gãy.
- **Không làm gãy luồng cũ**: mỗi phase một PR, chỉ merge khi build, lint, format, unit, integration của service bị đổi, e2e và test trình duyệt đều xanh.

## Phương án đã loại

- **Cho Admin làm hết, không thêm vai trò**: Admin là chủ trung tâm; trao toàn quyền (lương, số tài khoản, audit) cho người vận hành hằng ngày là quá rộng.
- **Phân quyền chi tiết theo từng quyền (permission) thay cho vai trò**: một trung tâm nhỏ chỉ cần năm vai trò cố định; bảng quyền động thêm màn quản trị và rủi ro cấu hình sai mà không có nhu cầu thật.
- **Thu CCCD / hộ chiếu, lưu số thẻ NAPAS** như đề xuất: cố ý không làm để giảm dữ liệu nhạy cảm (Nghị định 13/2023), xem docs/08 §2.
