# Tài khoản demo

> **Hướng dẫn đầy đủ: [docs/09-huong-dan-demo.md](docs/09-huong-dan-demo.md)**: danh sách tài khoản theo vai trò, cách seed lên VPS (`node scripts/seed-demo.mjs --real`), mật khẩu nằm ở đâu và kịch bản demo từng vai trò.

Tạo bằng `pnpm seed:demo` ([scripts/seed-demo.mjs](scripts/seed-demo.mjs)). Trên máy (Auth Emulator, `pnpm emulators`) các tài khoản dưới đây đăng nhập bằng **Google giả lập**: ở trang đăng nhập, nhập địa chỉ muốn đóng vai. Trên VPS (project Firebase thật) chúng là tài khoản **email + mật khẩu** do `--real` tạo; mật khẩu chung chỉ nằm trong `dumps/demo-passwords.txt` (git bỏ qua) trên máy đã chạy seed, không bao giờ trong repo.

`pnpm seed` không tạo tài khoản mẫu nào: nó chỉ đánh dấu Admin cho địa chỉ trong `SEED_ADMIN_EMAIL` (hoặc đặt `ADMIN_EMAILS` trong `.env`), là địa chỉ của chính bạn. Tài khoản tạm `reviewer@tms.demo` mà seed dùng để duyệt gia sư bị vô hiệu hóa lại cuối mỗi lần chạy `--real`.

Mật khẩu cũ của các tài khoản demo từng nằm trong repo công khai nên đã phải đổi: `node scripts/rotate-demo-passwords.mjs --apply` (cũng ghi vào `dumps/demo-passwords.txt`).

## Admin

Tài khoản của chủ dự án (`ADMIN_EMAILS`): bảng điều khiển trung tâm, quản lý người dùng, cấp vai trò Giáo vụ, đơn giá công, doanh thu, trả công.

## Giáo vụ (STAFF)

| Email           | Dùng để demo                                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| giaovu@tms.demo | Bảng điều khiển trung tâm (`/staff`): yêu cầu chờ ghép (An, Tiếng Anh), hồ sơ gia sư chờ duyệt (cô Ngọc), đánh giá chờ duyệt (An đánh giá thầy Dũng); ghép gia sư, phản ánh, hóa đơn, ghi nhận thanh toán. Vai trò do Admin cấp, không tự chọn được |

## Giáo viên (TUTOR)

| Email            | Tên                         | Lớp                                                                                                                                                      | Học sinh                               |
| ---------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| gv.minh@tms.demo | Thầy Nguyễn Văn Minh (Toán) | **Toán 9 – Ôn thi vào 10**: nhóm tối đa 6, 1.200.000 ₫/tháng, T3 + T6 18:00–19:30<br>**Toán 7 – Kèm 1-1**: 250.000 ₫/buổi, T4 17:30–19:00                | Minh Khoa, Thu Hà, Gia Bảo, Hoàng Phúc |
| gv.lan@tms.demo  | Cô Trần Thị Lan (Tiếng Anh) | **IELTS Foundation**: nhóm tối đa 8, 1.500.000 ₫/tháng, T3 + T5 19:00–20:30<br>**Tiếng Anh 6 – Nhóm nhỏ**: nhóm tối đa 4, 200.000 ₫/buổi, CN 09:00–10:30 | Quỳnh Anh, Đức Huy, Bảo Ngọc           |

Mô hình trung tâm ([docs/08](docs/08-trung-tam-spec.md)):

| Email            | Tên                      | Tình huống demo                                                                                                                                                                                                                                            |
| ---------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| gv.hanh@tms.demo | Cô Phạm Thu Hạnh (Toán)  | Đã xác minh. Gia đình Linh chọn cô sau khi Giáo vụ đề xuất 2 gia sư; cô dạy buổi học thử, ghi đánh giá đầu vào. Lớp **Toán 9 – Nhóm nhỏ ôn thi vào 10** (1.000.000 ₫/tháng, T4 + T7 19:00): link phòng học, tài liệu, bài tập Linh đã nộp và được chấm 8,5 |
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
| hs.khoa@tms.demo     | Nguyễn Minh Khoa (lớp 9) | Tự đăng ký, liên kết với mẹ bằng mã gia đình: xem lịch học, chuyên cần                                                |
| hs.quynhanh@tms.demo | Phạm Quỳnh Anh (lớp 12)  | **Tự thanh toán**, không có phụ huynh: IELTS đã đóng đủ                                                               |
| hs.linh@tms.demo     | Đỗ Khánh Linh (15 tuổi)  | **Tự đăng ký**: yêu cầu học đã đi hết học thử → ghi danh; bài tập đã chấm, tiến trình, đơn xin nghỉ đã được mẹ đồng ý |
| hs.an@tms.demo       | Trần Bảo An (20 tuổi)    | Tự đăng ký, tự thanh toán: đã xác nhận buổi của thầy Dũng kèm đánh giá 5 sao; yêu cầu học Tiếng Anh đang chờ ghép     |

Thu Hà, Gia Bảo, Hoàng Phúc, Đức Huy và Bảo Ngọc không có tài khoản riêng; xem các em bằng tài khoản phụ huynh.

## Lưu ý

- Lịch học hằng tuần bắt đầu từ ngày sau khi chạy seed. Chỉ hai buổi đã diễn ra: buổi học thử của Linh và buổi của An, được hẹn 1–2 phút sau lúc chạy seed (seed chờ tới giờ rồi điểm danh).
- Trên máy các tài khoản nằm trên Auth Emulator; `--real` tạo chúng trên project Firebase thật mà VPS dùng ([docs/09 §3](docs/09-huong-dan-demo.md)).
