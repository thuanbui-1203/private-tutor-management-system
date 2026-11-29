# Tài khoản demo

Đăng nhập tại http://localhost:5173. Tạo bằng `pnpm seed` (Admin) và `pnpm seed:demo` (còn lại), xem [scripts/seed-demo.mjs](scripts/seed-demo.mjs).

Đăng nhập bằng **Google**, không có mật khẩu ([ADR-0004](docs/adr/0004-firebase-authentication.md)). Các địa chỉ dưới đây không phải tài khoản Google thật nên chỉ dùng được với Auth Emulator (`pnpm emulators`): ở trang đăng nhập, nhập địa chỉ muốn đóng vai. Admin thật: đặt `SEED_ADMIN_EMAIL` (hoặc `ADMIN_EMAILS`) là địa chỉ Google của mình trong `.env`.

Các tài khoản mật khẩu cũ trên project thật không vào app được nữa, nhưng mật khẩu cũ từng nằm trong repo công khai nên vẫn cần đổi: `node scripts/rotate-demo-passwords.mjs --apply`.

## Admin

| Email           | Dùng để demo                                                                     |
| --------------- | -------------------------------------------------------------------------------- |
| admin@tms.local | Bảng điều khiển trung tâm, quản lý người dùng, cấp vai trò Giáo vụ, đơn giá công |

## Giáo vụ (STAFF)

| Email           | Dùng để demo                                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| giaovu@tms.demo | Bảng điều khiển trung tâm (`/staff`): yêu cầu chờ ghép (An, Tiếng Anh), hồ sơ gia sư chờ duyệt (cô Ngọc), đánh giá chờ duyệt (An đánh giá thầy Dũng); ghép gia sư, phản ánh, hóa đơn, ghi nhận thanh toán. Vai trò do Admin cấp, không tự chọn được |

## Giáo viên (TUTOR)

| Email            | Tên                         | Lớp                                                                                                                                                      | Học sinh                               |
| ---------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| gv.minh@tms.demo | Thầy Nguyễn Văn Minh (Toán) | **Toán 9 – Ôn thi vào 10**: nhóm tối đa 6, 1.200.000 ₫/tháng, T2 + T5 18:00–19:30<br>**Toán 7 – Kèm 1-1**: 250.000 ₫/buổi, T3 17:30–19:00                | Minh Khoa, Thu Hà, Gia Bảo, Hoàng Phúc |
| gv.lan@tms.demo  | Cô Trần Thị Lan (Tiếng Anh) | **IELTS Foundation**: nhóm tối đa 8, 1.500.000 ₫/tháng, T2 + T4 19:00–20:30<br>**Tiếng Anh 6 – Nhóm nhỏ**: nhóm tối đa 4, 200.000 ₫/buổi, CN 09:00–10:30 | Quỳnh Anh, Đức Huy, Bảo Ngọc           |

Mô hình trung tâm ([docs/08](docs/08-trung-tam-spec.md)):

| Email            | Tên                      | Tình huống demo                                                                                                                                                                                                                                            |
| ---------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| gv.hanh@tms.demo | Cô Phạm Thu Hạnh (Toán)  | Đã xác minh. Gia đình Linh chọn cô sau khi Giáo vụ đề xuất 2 gia sư; cô dạy buổi học thử, ghi đánh giá đầu vào. Lớp **Toán 9 – Nhóm nhỏ ôn thi vào 10** (1.000.000 ₫/tháng, T3 + T6 19:00): link phòng học, tài liệu, bài tập Linh đã nộp và được chấm 8,5 |
| gv.dung@tms.demo | Thầy Lê Quốc Dũng (Toán) | Đã xác minh. Lớp **Toán 12 – Luyện thi THPT** (300.000 ₫/buổi, CN 08:00); buổi hôm chạy seed đã điểm danh, có tóm tắt, An đã xác nhận                                                                                                                      |
| gv.ngoc@tms.demo | Cô Ngô Bích Ngọc (Anh)   | Hồ sơ **đã gửi, chờ Giáo vụ duyệt**                                                                                                                                                                                                                        |

## Phụ huynh (PARENT)

| Email             | Tên            | Con                             | Tình huống demo                                                                                                                                                                          |
| ----------------- | -------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ph.hoa@tms.demo   | Nguyễn Thị Hoa | Nguyễn Minh Khoa, Nguyễn Thu Hà | Phụ huynh có **2 con**: Khoa học Toán 9 (đã đóng đủ), Hà học Toán 7 (tính theo buổi)                                                                                                     |
| ph.nam@tms.demo   | Trần Văn Nam   | Trần Gia Bảo                    | Toán 9 **chưa thanh toán** (chờ thanh toán, có VietQR). Quá 7 ngày không trả thì tự rút khỏi lớp                                                                                         |
| ph.tuan@tms.demo  | Lê Minh Tuấn   | Lê Hoàng Phúc                   | Toán 9 **đã trả một phần** (600.000 / 1.200.000 ₫)                                                                                                                                       |
| ph.thao@tms.demo  | Võ Thị Thảo    | Võ Đức Huy                      | Học 2 lớp: Tiếng Anh 6 (theo buổi) và IELTS (đã đóng đủ)                                                                                                                                 |
| ph.mai@tms.demo   | Đặng Thị Mai   | Đặng Bảo Ngọc                   | Tiếng Anh 6 (theo buổi)                                                                                                                                                                  |
| ph.trang@tms.demo | Đỗ Thu Trang   | Đỗ Khánh Linh                   | Tự đăng ký, **liên kết với con bằng mã gia đình**, là phụ huynh chính: gửi phiếu yêu cầu học, chọn gia sư, chấm buổi học thử, đồng ý đơn xin nghỉ của con; xác nhận buổi học thử còn chờ |

## Học sinh (STUDENT)

| Email                | Tên                      | Tình huống demo                                                                                                       |
| -------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| hs.khoa@tms.demo     | Nguyễn Minh Khoa (lớp 9) | Học sinh có phụ huynh: xem lịch học, chuyên cần                                                                       |
| hs.quynhanh@tms.demo | Phạm Quỳnh Anh (lớp 12)  | **Tự thanh toán**, không có phụ huynh: IELTS đã đóng đủ                                                               |
| hs.linh@tms.demo     | Đỗ Khánh Linh (15 tuổi)  | **Tự đăng ký**: yêu cầu học đã đi hết học thử → ghi danh; bài tập đã chấm, tiến trình, đơn xin nghỉ đã được mẹ đồng ý |
| hs.an@tms.demo       | Trần Bảo An (20 tuổi)    | Tự đăng ký, tự thanh toán: đã xác nhận buổi của thầy Dũng kèm đánh giá 5 sao; yêu cầu học Tiếng Anh đang chờ ghép     |

Thu Hà, Gia Bảo, Hoàng Phúc, Đức Huy và Bảo Ngọc không có tài khoản riêng; xem các em bằng tài khoản phụ huynh.

## Lưu ý

- Lịch học hằng tuần bắt đầu từ ngày sau khi chạy seed. Chỉ hai buổi đã diễn ra: buổi học thử của Linh và buổi của An, được hẹn 1–2 phút sau lúc chạy seed (seed chờ tới giờ rồi điểm danh).
- Các tài khoản nằm trên project Firebase mà stack đang dùng (emulator nếu có `FIREBASE_AUTH_EMULATOR_HOST`, nếu không thì project thật).
