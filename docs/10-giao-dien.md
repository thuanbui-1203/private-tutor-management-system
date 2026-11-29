# 10. Giao diện TimGiaSu và các chức năng mới

> Trạng thái: **giai đoạn backend xong** (2026-11-30, nhánh `feat/timgiasu-backend`). Giao diện mới (thương hiệu, bố cục, màn hình theo vai trò) làm ở giai đoạn sau, dựa trên các API dưới đây. Thuật ngữ ở [GLOSSARY.md](../GLOSSARY.md) mục "TimGiaSu"; API ở [docs/02](02-cac-service.md); quy tắc và event ở [docs/01](01-nghiep-vu.md).

## 1. Quyết định của chủ dự án (2026-11-30)

| # | Quyết định |
|---|---|
| G1 | Thương hiệu **TimGiaSu** (timgiasu.date), logo đơn giản tự làm, màu chủ đạo "galaxy" (chàm, tím, tím vũ trụ, điểm sao nhẹ), **chỉ chế độ sáng**, font Be Vietnam Pro, ưu tiên điện thoại (thanh điều hướng dưới cho phụ huynh và học sinh), WCAG AA, icon lucide, một thư viện biểu đồ nhẹ, CSS theo design token |
| G2 | Bố cục và cách tổ chức tham khảo trang e-learning dạng Moodle (thẻ khóa học, dòng thời gian việc sắp tới, lịch, danh mục lớp bên trái, trang lớp theo tuần). Không chép logo, màu hay tên của trang tham khảo |
| G3 | Trọng tâm theo vai trò: **gia sư**: lớp và học sinh của mình; **học sinh**: tìm gia sư / lớp theo nhu cầu (môn, nơi học, học phí, lịch) và hoạt động của lớp mình; **phụ huynh**: tìm cho từng con và học phí |
| G4 | Học phí: **bảng học phí niêm yết** của trung tâm theo môn × khối × hình thức, Admin đặt (phương án b); tìm gia sư hiện "Học phí dự kiến" và lọc theo khoảng giá |
| G5 | Nơi học: lọc tỉnh + phường/xã (không bản đồ), mặc định theo hồ sơ người học |
| G6 | Lịch: so khung giờ rảnh của học sinh với lịch trống thực tế của gia sư / lịch của lớp, hiện "Khớp x/y khung giờ", sắp xếp theo mức khớp |
| G7 | Tìm kiếm công khai: trang chủ công khai, catalog và danh bạ gia sư xem được khi **chưa đăng nhập** (giới hạn theo IP, không dữ liệu cá nhân); chỉ đăng nhập khi bấm "Đăng ký học" / "Gửi yêu cầu" |
| G8 | Hoạt động của học sinh: một dòng thời gian gộp, lọc theo lớp, đánh dấu đã xem / chưa xem, có số chưa xem |
| G9 | Học sinh **dưới 18 tuổi** cũng xem học phí của mình (chỉ đọc; phụ huynh chính vẫn là người thanh toán) |
| G10 | Hóa đơn gửi được qua **email** ("Gửi hóa đơn qua email") thay cho tải PDF |
| G11 | Được thêm chức năng kiểu Moodle: lịch (tháng: buổi học + hạn nộp), bảng điểm, dòng thời gian, thông báo trong app có số chưa xem. **Không** có diễn đàn hay chat (liên hệ trực tiếp gia sư sẽ đưa giao dịch ra ngoài trung tâm) |
| G12 | Mỗi chức năng mới phải ghi ở tài liệu này: là gì, để làm gì, người dùng nhận được gì |

## 2. Chức năng mới

Mỗi mục: **là gì** – **mục tiêu (vì sao thêm)** – **kết quả đầu ra (người dùng nhận được gì)**. Tất cả đã có API và test ở giai đoạn backend; màn hình làm ở giai đoạn sau.

### 2.1 Bảng học phí niêm yết của trung tâm

- **Là gì:** bảng giá do Admin lập: mỗi dòng là môn × khoảng khối (1–12) × hình thức (`ONLINE` / `OFFLINE`) × loại phí (`PER_SESSION` / `MONTHLY`) → số tiền, kèm ngày áp dụng. Admin thêm, sửa, xóa (`POST`, `PATCH`, `DELETE /price-list`); Giáo vụ xem mọi dòng kể cả cũ và sắp áp dụng (`GET /price-list?all=true`); ai cũng xem các dòng đang áp dụng (`GET /price-list`, kể cả khách). Mỗi thay đổi ghi Change record và phát `PriceListChanged` mang cả bảng.
- **Mục tiêu:** gia đình chỉ thấy giá của trung tâm, không bao giờ thấy công của gia sư (docs/08 C10); trung tâm đổi giá một chỗ, có ngày áp dụng, không phải sửa từng gia sư.
- **Kết quả:** trang "Bảng học phí" công khai; Admin có màn quản lý bảng giá với lịch sử (`CURRENT` / `UPCOMING` / `PAST`).

### 2.2 "Học phí dự kiến" và lọc theo khoảng giá trong danh bạ gia sư

- **Là gì:** mỗi môn đã duyệt của gia sư trong danh bạ có `estimatedFee` (giá mỗi buổi theo bảng niêm yết, cho khối và hình thức đang tìm), thẻ gia sư có `estimatedFeeFrom` (giá thấp nhất). Lọc `feeMin` / `feeMax` chạy trong database của tutor-service trên bản sao bảng giá (nhận qua event, không gọi class-service mỗi lần tìm). Catalog lớp vẫn dùng học phí niêm yết của từng lớp.
- **Mục tiêu:** học sinh và phụ huynh tìm theo ngân sách ngay khi chọn gia sư.
- **Kết quả:** thẻ gia sư hiện "Học phí dự kiến: từ 250.000 đ/buổi"; thanh lọc khoảng giá; kết quả và tổng số đúng trên mọi trang.

### 2.3 Lọc theo phường/xã

- **Là gì:** danh bạ gia sư lọc thêm `wardCode` (cùng `provinceCode`): gia sư dạy ở đúng phường đó hoặc nhận cả tỉnh. Catalog lớp đã lọc được tỉnh / phường từ P3.
- **Mục tiêu:** tìm người dạy gần nhà mà không cần bản đồ (G5).
- **Kết quả:** hai ô chọn tỉnh → phường, mặc định theo hồ sơ người học của em.

### 2.4 Khớp lịch ("Khớp x/y khung giờ") và sắp xếp theo mức khớp

- **Là gì:** catalog lớp, danh bạ gia sư và hồ sơ công khai của gia sư nhận khung giờ rảnh của học sinh: gửi thẳng (`slots=1@18:00-20:00,3@19:00-21:00`), hoặc `slotsOf=mine` (học sinh đang đăng nhập) / `slotsOf=<studentId>` (phụ huynh chọn con; gia sư đang dạy em, trung tâm) để đọc từ hồ sơ người học (student-service kiểm tra quyền, người ngoài 404). Mỗi mục trả `slotMatch: {matched, total}`; `sort=match` sắp xếp toàn bộ kết quả theo mức khớp trước khi chia trang.
- **Mục tiêu:** chọn lớp / gia sư hợp lịch học của em mà không phải tự đối chiếu (G6).
- **Kết quả:** nhãn "Khớp 2/3 khung giờ" trên từng thẻ; sắp xếp "Hợp lịch nhất"; với lớp là số khung giờ hằng tuần của lớp nằm gọn trong giờ rảnh của em, với gia sư là số khung giờ rảnh của em gặp giờ trống thực tế của gia sư (ít nhất 1 giờ) trong 4 tuần tới.

### 2.5 Tìm kiếm công khai cho khách

- **Là gì:** gateway có loại đường dẫn mới `guest`: `GET /classes/catalog`, `/tutors/directory`, `/tutors/directory/{id}`, `/price-list` không cần token. Không token thì chuyển tiếp như khách (không có `X-User-*`), giới hạn riêng theo IP (`RATE_LIMIT_GUEST_PER_MINUTE`, mặc định 60/phút, ngoài giới hạn chung 600/phút); có token thì xác thực như thường. Service đánh dấu các route này `@GuestAllowed()` và chỉ trả trường công khai.
- **Mục tiêu:** người lạ xem được trung tâm có gì trước khi tạo tài khoản (G7); chỉ phải đăng nhập khi đăng ký học hay gửi yêu cầu.
- **Kết quả:** trang chủ công khai với ô tìm kiếm lớn; test chứng minh khách không nhận email, số điện thoại, tên học sinh, liên hệ người thanh toán, học phí đề xuất hay ghi chú của gia sư.

### 2.6 Dòng thời gian hoạt động của học sinh (đã xem / chưa xem)

- **Là gì:** `GET /academic/students/{id}/activity?classId=&unread=&cursor=&limit=` gộp, mới nhất trước: buổi đã học (kèm điểm danh của em), nội dung buổi (khi có tóm tắt), tài liệu mới, bài tập được giao, bài đã chấm / trả lại, đơn xin nghỉ và từng trạng thái, xác nhận buổi và từng trạng thái. Lọc theo lớp, phân trang bằng con trỏ, có số chưa xem. Đánh dấu một mục (`POST /academic/activity/{id}/read`), một lớp hoặc tất cả (`POST .../activity/read-all[?classId=]`). Trạng thái đã xem tính **riêng cho từng tài khoản** đang xem: học sinh và mỗi phụ huynh ("Xem như con" đọc bằng tài khoản phụ huynh).
- **Mục tiêu:** học sinh và phụ huynh thấy ngay điều gì mới ở các lớp của em, không phải mở từng màn (G8).
- **Kết quả:** màn "Hoạt động" với bộ lọc theo lớp, chấm "chưa xem", nút "Đánh dấu đã xem tất cả". Không bao giờ có lý do xin nghỉ, lý do phản ánh hay dữ liệu bạn cùng lớp. Cách cài đặt (ai sở hữu dữ liệu) ở [docs/02 §7](02-cac-service.md).

### 2.7 Huy hiệu thông báo trong app

- **Là gì:** `GET /academic/notifications/badge`: gia đình gửi `studentIds` và nhận số chưa xem của từng em và tổng; gia sư nhận số bài chờ chấm, đơn xin nghỉ của các buổi sắp tới và phản ánh đang mở.
- **Mục tiêu:** một con số trên chuông thông báo, thay cho chat hay diễn đàn (G11).
- **Kết quả:** chuông có số đỏ ở thanh trên / thanh dưới; bấm vào mở dòng thời gian hoặc trang chủ gia sư.

### 2.8 Lịch tháng (buổi học và hạn nộp)

- **Là gì:** `GET /academic/calendar?from=&to=&studentId=&classId=` (tối đa 62 ngày): các buổi học và hạn nộp bài trong khoảng ngày (giờ Việt Nam). Gia sư: các lớp mình dạy; học sinh / phụ huynh: các lớp của em trong thời gian em học, mỗi hạn nộp kèm trạng thái bài của em; Giáo vụ: theo một lớp.
- **Mục tiêu:** nhìn cả tháng một chỗ như lịch của Moodle (G11).
- **Kết quả:** màn "Lịch" dạng tháng, chấm màu cho buổi học và hạn nộp.

### 2.9 Bảng điểm

- **Là gì:** `GET /academic/students/{id}/grades?classId=`: theo từng lớp, các bài của em với điểm, điểm thang 10, nhận xét và điểm trung bình, cùng trung bình chung; `GET /academic/classes/{id}/grades`: cả lớp, mỗi em một dòng (gia sư của lớp, Giáo vụ, Admin).
- **Mục tiêu:** xem kết quả học tập theo thời gian (G11), và cho tab "Điểm" trên trang lớp của gia sư.
- **Kết quả:** màn "Bảng điểm" cho gia đình, tab "Điểm" và biểu đồ điểm theo thời gian trên trang học sinh của gia sư.

### 2.10 Trang chủ gia sư trong một lần gọi

- **Là gì:** `GET /academic/tutor/home`: buổi học hôm nay (link vào lớp và giờ mở link, đã điểm danh chưa, đã ghi nội dung chưa, số học sinh), bài chờ chấm (số và 10 bài lâu nhất), đơn xin nghỉ mới của các buổi sắp tới, phản ánh đang mở, thẻ từng lớp (số học sinh, buổi kế tiếp, bài chờ chấm). Công tháng này ở `GET /billing/payroll/work/summary?period=` (tổng, đã trả, đang chi, đủ điều kiện, đang chờ, đang phản ánh, chưa có đơn giá).
- **Mục tiêu:** trang chủ của gia sư theo đúng thứ tự trọng tâm (G3) mà không phải gọi N API.
- **Kết quả:** trang chủ gia sư: "Hôm nay" (vào lớp, điểm danh, ghi nội dung) → "Chờ chấm" → "Đơn xin nghỉ, phản ánh" → thẻ lớp → "Công tháng này".

### 2.11 Học sinh dưới 18 tuổi xem học phí của mình

- **Là gì:** student-service trả thêm `minor` trong `/internal/students/{id}/access`; billing cho học sinh dưới 18 đọc hóa đơn, công nợ và VietQR của chính em. Ghi nhận thanh toán, đảo, hủy vẫn chỉ Giáo vụ / Admin; gửi email chỉ người thanh toán (em gửi → 403 `PAYER_ONLY`). Học sinh từ 18 tuổi mà phụ huynh trả thì vẫn không xem (như cũ).
- **Mục tiêu:** em biết lớp mình học tốn bao nhiêu, có thể nhắc phụ huynh, mà phụ huynh chính vẫn là người thanh toán (G9).
- **Kết quả:** màn "Học phí" của học sinh: thẻ "Cần đóng: X đ, hạn …", VietQR, hóa đơn theo tháng, không có nút thanh toán hay gửi.

### 2.12 Gửi hóa đơn qua email

- **Là gì:** `POST /billing/invoices/{id}/email`: người thanh toán, Giáo vụ, Admin gửi một hóa đơn đã phát hành (`ISSUED`, `PARTIALLY_PAID`, `OVERDUE`, `PAID`) tới email của người thanh toán: các dòng phí, tổng, đã trả, còn phải đóng, hạn, và ảnh VietQR (tài khoản trung tâm) khi còn nợ. Qua cùng cấu hình SMTP với identity-service (Mailpit khi chạy local). Tối đa 3 lần mỗi hóa đơn mỗi giờ (429 `INVOICE_EMAIL_LIMIT` kèm `retryAfter`), mỗi lần một Change record (địa chỉ email bị che).
- **Mục tiêu:** phụ huynh lưu hoặc chuyển tiếp hóa đơn mà không cần tải PDF (G10).
- **Kết quả:** nút "Gửi hóa đơn qua email" trên màn học phí; phụ huynh nhận email có mã QR quét được ngay.

## 3. Ghi chú cho giai đoạn giao diện

- Các màn hình gọi đúng API ở mục 2; không màn nào cần gọi N API cho một danh sách.
- Bộ lọc mặc định lấy từ hồ sơ người học: `GET /students/{id}/learning-profile` (khối, khu vực, hình thức, khung giờ rảnh) rồi truyền `slotsOf` thay vì tự gửi khung giờ.
- Khách: chỉ bốn đường dẫn công khai ở 2.5; mọi nút ghi (đăng ký học, gửi yêu cầu, yêu thích) đưa tới đăng nhập.
