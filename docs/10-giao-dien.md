# 10. Giao diện TimGiaSu và các chức năng mới

> Trạng thái: **giai đoạn backend xong** (2026-11-30, nhánh `feat/timgiasu-backend`, mục 2.1–2.12) và **giai đoạn giao diện xong** (2026-11-30, nhánh `feat/timgiasu-ui`, mục 2.13–2.33, hệ thống thiết kế ở mục 4, sơ đồ trang ở mục 5). Thuật ngữ ở [GLOSSARY.md](../GLOSSARY.md) mục "TimGiaSu"; API ở [docs/02](02-cac-service.md); quy tắc và event ở [docs/01](01-nghiep-vu.md).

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

### Giai đoạn giao diện (2.13–2.42)

Các mục dưới đây là màn hình và thay đổi nhỏ thêm ở giai đoạn giao diện. Mục nào cần thêm API thì ghi rõ (2.30, 2.31); còn lại chỉ dùng API của 2.1–2.12 và API có sẵn.

### 2.13 Thương hiệu TimGiaSu và hệ thống thiết kế

- **Là gì:** logo tự vẽ (ngôi sao bốn cánh trên ô trời đêm, một hành tinh vàng nhỏ; `components/brand.tsx`, favicon `app/icon.svg`), bảng màu "galaxy" chỉ chế độ sáng, font Be Vietnam Pro, icon lucide, các thành phần dùng chung (nút, thẻ, nhãn, tab, bảng, trạng thái trống, khung chờ, thông báo nổi, hộp thoại). Chi tiết ở mục 4.
- **Mục tiêu:** một bộ mặt riêng, dễ nhận ra, đạt WCAG AA (G1), không chép của trang tham khảo (G2).
- **Kết quả:** mọi màn hình (kể cả Admin, Giáo vụ) dùng cùng token màu, chữ, khoảng cách; viền focus tím rõ khi dùng bàn phím; tôn trọng "giảm chuyển động" của hệ điều hành.

### 2.14 Khung ứng dụng theo vai trò

- **Là gì:** thanh trên màu trời đêm (logo, chuông thông báo có số chưa xem, tài khoản, đăng xuất); menu trái chia nhóm như danh mục khóa học của Moodle ("Lớp và học sinh", "Tìm và đăng ký", "Học tập", "Học phí", nhóm "Thêm" gập sẵn ở cuối), trên điện thoại thành ngăn kéo trượt; **thanh điều hướng dưới** cho phụ huynh và học sinh trên điện thoại (Trang chủ, Tìm gia sư, Hoạt động, Học phí hoặc Bài tập, Lịch). Thanh trên ghi **tên** người dùng (gia sư: tên trên hồ sơ; phụ huynh, học sinh: họ tên), không ghi email (2.36).
- **Mục tiêu:** trọng tâm của từng vai trò nằm ở chỗ dễ bấm nhất (G3), dùng tốt bằng một tay trên điện thoại (G1).
- **Kết quả:** gia sư thấy số việc cần làm trên chuông (bài chờ chấm, đơn xin nghỉ, phản ánh, 2.7); gia đình thấy số hoạt động chưa xem trên chuông, ở mục menu "Hoạt động" và trên thanh dưới.

### 2.15 Trang chủ công khai với ô tìm kiếm lớn

- **Là gì:** `/` cho khách: tiêu đề, ô tìm kiếm (môn, khối, hình thức, học phí mỗi buổi, tỉnh → phường/xã, giờ rảnh), "Cách TimGiaSu làm việc" (ba bước), vài dòng bảng học phí niêm yết, lý do chọn trung tâm. Người đã đăng nhập được đưa về trang chủ của vai trò mình.
- **Mục tiêu:** người lạ hiểu trung tâm làm gì và tìm được ngay, không cần tài khoản (G7).
- **Kết quả:** bấm "Tìm gia sư" mở `/search` với đúng bộ lọc trên địa chỉ (gửi link cho người khác được).

### 2.16 Bộ chọn giờ rảnh cho khách

- **Là gì:** lưới 7 ngày × 3 buổi (sáng 08:00–11:30, chiều 14:00–17:30, tối 18:00–21:30), mỗi ô là một nút bật / tắt, gửi lên API dạng `slots=…` (2.4). Gia đình đã đăng nhập mặc định dùng khung giờ trong hồ sơ học tập (`slotsOf`), có thể "Chọn giờ khác".
- **Mục tiêu:** khách cũng thấy "Khớp x/y khung giờ" mà không phải gõ giờ (G6).
- **Kết quả:** nhãn khớp lịch trên từng lớp và gia sư; ô "Hợp lịch nhất lên đầu" sắp xếp theo mức khớp.

### 2.17 Kết quả tìm kiếm: lớp và gia sư cạnh nhau

- **Là gì:** hai tab "Lớp đang tuyển sinh (n)" và "Gia sư (n)" cùng bộ lọc, mỗi tab có phân trang. Thẻ lớp: môn, khối, hình thức và phường, chỗ trống, lịch hằng tuần, học phí niêm yết của lớp, khớp lịch. Thẻ gia sư: "Đã xác minh bởi Trung tâm", loại gia sư, trường, các môn kèm **học phí dự kiến từng môn**, "Học phí dự kiến từ … /buổi", số buổi đã dạy, điểm đánh giá, khu vực, khớp lịch. Không lớp nào khớp mà có gia sư khớp thì tự mở tab Gia sư.
- **Mục tiêu:** so sánh theo đúng bốn tiêu chí của chủ dự án (môn, nơi học, học phí, lịch) ở một chỗ (G3–G6).
- **Kết quả:** khách và gia đình chọn được lớp hoặc gia sư phù hợp; không có số điện thoại, email hay công của gia sư.

### 2.18 Hồ sơ gia sư công khai

- **Là gì:** `/tutors/{id}` cho khách và `/parent|student/tutors/{id}` cho gia đình: tên, xác minh, thống kê, đánh giá đã duyệt (không tên người viết), môn dạy với học phí dự kiến (chọn "Học trực tiếp" / "Học online" để xem giá theo hình thức), bằng cấp đã xác minh, **lịch trống 4 tuần tới nhóm theo ngày**, khớp lịch, các lớp đang tuyển sinh của gia sư.
- **Mục tiêu:** đủ thông tin để quyết định gửi yêu cầu, mà mọi liên hệ vẫn qua trung tâm (G7, G11).
- **Kết quả:** nút "Gửi yêu cầu" (khách: mời đăng nhập; gia đình: gửi cho trung tâm), "Yêu thích" cho gia đình.

### 2.19 Mời đăng nhập đúng lúc

- **Là gì:** khách bấm "Đăng ký học" (một lớp) hoặc "Gửi yêu cầu" (một gia sư) thì hiện hộp thoại "Đăng nhập để …" với "Đăng nhập", "Tạo tài khoản", "Để sau"; sau khi đăng nhập quay lại đúng trang đang xem (`?next=`), và gia đình được chuyển sang trang tìm kiếm của mình với cùng bộ lọc.
- **Mục tiêu:** chỉ bắt đăng nhập khi người xem thật sự hành động (G7).
- **Kết quả:** không mất bộ lọc, không phải tìm lại từ đầu.

### 2.20 Gửi yêu cầu học ngay từ kết quả tìm kiếm

- **Là gì:** gia đình bấm "Đăng ký học" / "Gửi yêu cầu" trên thẻ → hộp thoại xác nhận (với gia sư: chọn môn trong các môn đã duyệt; ghi chú cho trung tâm) → `POST /learning-requests` (kịch bản 1, docs/08 §4.2). Học sinh dưới 18 tuổi thấy "Gửi cho phụ huynh" → `POST /proposals`. Lỗi nghiệp vụ hiện bằng câu dễ hiểu (đã có yêu cầu đang mở cho môn này, chưa có phụ huynh chính, phụ huynh phụ không gửi được…).
- **Mục tiêu:** từ tìm thấy đến gửi yêu cầu trong hai lần bấm, vẫn qua trung tâm (docs/08 C10).
- **Kết quả:** thông báo "Đã gửi yêu cầu học cho trung tâm" và đường dẫn tới "Yêu cầu học" (hoặc "Đề xuất").

### 2.21 Chọn con và "Tất cả" (phụ huynh)

- **Là gì:** thanh chọn con dính trên đầu mọi màn phụ huynh (có cả khi mới có một con, kèm "+ Thêm con"; "Tất cả" xuất hiện từ hai con): "Tất cả" và từng con (kèm số hoạt động chưa xem của con đó). "Tất cả" mở được Trang chủ (thẻ từng con: chưa xem, cần đóng), Hoạt động (gộp các con, ghi tên con) và Học phí (thẻ từng con); màn chỉ dành cho một con thì hỏi "Chọn con để tiếp tục". Lựa chọn được nhớ trên trình duyệt.
- **Mục tiêu:** phụ huynh nhiều con không phải đăng xuất / chọn lại mỗi lần (G3).
- **Kết quả:** mọi màn (tìm gia sư, học phí, lịch, điểm…) theo đúng con đang chọn.

### 2.22 Trang chủ học sinh và phụ huynh

- **Là gì:** `/student`, `/parent`: "Tìm gia sư cho {tên}" với bộ lọc tự điền từ hồ sơ học tập (khối, môn cần giúp nhất, hình thức, tỉnh / phường, giờ rảnh), "Hoạt động mới" (5 mục gần nhất), thẻ "Cần đóng" (người thanh toán và học sinh dưới 18 tuổi), "Bài cần làm", "Lịch học" 7 ngày tới. Trên điện thoại thẻ "Cần đóng" lên đầu.
- **Mục tiêu:** trọng tâm của học sinh (tìm gia sư, hoạt động lớp mình) và của phụ huynh (tìm cho con, học phí) thấy ngay khi mở app (G3).
- **Kết quả:** một màn trả lời "có gì mới, phải làm gì, phải đóng bao nhiêu".

### 2.23 Màn "Hoạt động" (dòng thời gian)

- **Là gì:** `/…/activity` dựa trên 2.6: biểu tượng theo loại (buổi học kèm điểm danh, nội dung buổi, tài liệu, bài tập, điểm, bài trả lại, đơn xin nghỉ, xác nhận buổi), chấm đỏ "chưa xem", lọc theo lớp, "Chỉ mục chưa xem", "Đánh dấu đã xem" từng mục hoặc "Đánh dấu đã xem tất cả", "Xem thêm" theo con trỏ. Mở một mục là tự đánh dấu đã xem và cập nhật chuông.
- **Mục tiêu:** G8, thay cho chat / diễn đàn (G11).
- **Kết quả:** biết ngay điều gì mới ở lớp của con, đi thẳng tới bài, lớp, đơn liên quan.

### 2.24 Lịch tháng (gia đình và gia sư)

- **Là gì:** `/…/calendar` và `/tutor/calendar` dựa trên 2.8: lưới tháng (thứ Hai đầu tuần) trên máy tính, danh sách theo ngày trên điện thoại; buổi học màu tím, hạn nộp màu vàng, buổi hủy / dời gạch ngang; bấm để mở lớp hoặc bài.
- **Mục tiêu:** nhìn cả tháng một chỗ như lịch Moodle (G11).
- **Kết quả:** chuyển tháng trước / sau / "Tháng này".

### 2.25 Màn "Bảng điểm" có biểu đồ

- **Là gì:** `/…/grades` dựa trên 2.9: điểm trung bình chung và từng lớp, **biểu đồ điểm thang 10 theo thời gian**, bảng từng bài (hạn nộp, trạng thái, điểm, thang 10, nhận xét). Biểu đồ vẽ bằng SVG ngay trong app (không thêm thư viện), có bảng ẩn cho trình đọc màn hình.
- **Mục tiêu:** theo dõi kết quả học tập theo thời gian (G11).
- **Kết quả:** gia đình thấy con tiến bộ hay đi xuống mà không phải mở từng bài.

### 2.26 Màn "Học phí" mới

- **Là gì:** `/…/billing`: thẻ lớn **"Cần đóng: X đ, hạn …"** với **mã VietQR ngay bên cạnh** (hóa đơn còn nợ có hạn sớm nhất), cờ đỏ "Quá hạn"; "Hóa đơn theo tháng" (dòng quá hạn nền đỏ), "Lịch sử thanh toán" (cả bút toán đảo); nút **"Gửi hóa đơn qua email"** ở thẻ và ở từng hóa đơn (2.12; báo rõ khi quá 3 lần / giờ, khi người thanh toán chưa có email). Học sinh dưới 18 tuổi xem cùng màn nhưng **chỉ đọc**, có dòng nói phụ huynh chính là người thanh toán (2.11); không ai trong gia đình ghi nhận được thanh toán.
- **Mục tiêu:** G9, G10: biết phải đóng bao nhiêu, đóng ngay bằng một lần quét.
- **Kết quả:** phụ huynh quét mã là xong; hết nợ thì thẻ xanh "Không còn khoản nào cần đóng" kèm số tạm tính của tháng.

### 2.27 Trang chủ gia sư

- **Là gì:** `/tutor` dựa trên 2.10, đúng thứ tự: "Hôm nay" (giờ, số học sinh, đã điểm danh / đã ghi nội dung chưa, nút Vào lớp online, Điểm danh, Ghi nội dung buổi) → "Bài chờ chấm" → "Đơn xin nghỉ, phản ánh" → thẻ lớp kiểu Moodle (bìa trời đêm theo màu của lớp, số học sinh, bài chờ chấm, buổi kế tiếp) → "Công tháng này".
- **Mục tiêu:** trọng tâm của gia sư là lớp và học sinh của mình (G3).
- **Kết quả:** mở app là biết hôm nay dạy gì, việc gì còn tồn.

### 2.28 Trang lớp theo tuần (gia sư)

- **Là gì:** `/tutor/classes/{id}/learning`: đầu trang màu của lớp; tab **"Theo tuần"** (mỗi tuần một khối như trang khóa học Moodle: các buổi kèm nội dung, Điểm danh, Ghi nội dung, Vào lớp; tài liệu thêm trong tuần; bài tập có hạn trong tuần với số đã nộp / chờ chấm; tuần này tô màu và mở sẵn, các tuần xa hơn hai tuần nữa ẩn sau "Hiện n tuần sau"; **mục lục lớp** liệt kê mọi tuần, 2.38), tab **"Học sinh"** (thành viên, ngày vào / rời lớp, mở trang học sinh), tab **"Điểm"** (bảng điểm cả lớp, ô "Chờ chấm", trung bình thang 10), tab **"Quản lý lớp"** (link phòng học, thêm tài liệu, giao bài, như trước).
- **Mục tiêu:** G2, G3: một trang lớp tổ chức theo thời gian thay cho các khối rời rạc.
- **Kết quả:** gia sư thấy cả tiến trình lớp theo tuần và chấm điểm từ một chỗ.

### 2.29 Trang học sinh (gia sư xem)

- **Là gì:** `/tutor/students/{id}` (gia sư không thấy số điện thoại, email phụ huynh, người thanh toán hay học phí: 2.34) thêm phần "Điểm theo thời gian" (điểm trung bình, biểu đồ, bảng bài nộp với trạng thái và điểm, chỉ các lớp của gia sư đó) và "Mục tiêu và hồ sơ học tập" (mục tiêu, trường, khối, chương trình, học lực theo môn, hình thức, giờ rảnh). Chuyên cần, ghi chú riêng như trước.
- **Mục tiêu:** gia sư hiểu học sinh để dạy đúng chỗ yếu (G3).
- **Kết quả:** một trang đủ để chuẩn bị buổi học.

### 2.30 Màn quản lý bảng học phí và trang bảng học phí công khai

- **Là gì:** `/admin/price-list`: Admin thêm, sửa, xóa dòng giá (môn, từ lớp, đến lớp, hình thức, loại phí, số tiền, ngày áp dụng) với trạng thái "Đang áp dụng / Sắp áp dụng / Đã thay"; Giáo vụ xem cả bảng, không có nút sửa. `/price-list`: trang công khai các dòng đang áp dụng và sắp áp dụng, lọc theo hình thức. Seed demo (`pnpm seed:demo`, phần 3) tạo 11 dòng giá mẫu khi trung tâm chưa có bảng giá.
- **Mục tiêu:** giao diện cho 2.1: trung tâm đổi giá ở một chỗ, gia đình xem giá trước khi đăng ký.
- **Kết quả:** "Học phí dự kiến" trong danh bạ gia sư cập nhật theo bảng này.

### 2.31 Danh sách tỉnh, phường cho khách (thay đổi API nhỏ)

- **Là gì:** `GET /tutors/locations/provinces` và `/provinces/{code}/wards` thêm vào loại đường dẫn `guest` của gateway (giới hạn theo IP như 2.5) và `@GuestAllowed()` ở tutor-service. Đây chỉ là danh mục hành chính, không có dữ liệu cá nhân.
- **Mục tiêu:** bộ lọc tỉnh → phường/xã chạy được trên trang công khai (G5, G7).
- **Kết quả:** khách chọn được nơi học; trên một trang, danh sách chỉ tải một lần dù có nhiều thẻ kết quả.

### 2.32 Danh sách hóa đơn kèm thanh toán (thay đổi API nhỏ)

- **Là gì:** `GET /billing/students/{id}/invoices` trả thêm `paid`, `outstanding` và `payments` (khoản thu và bút toán đảo) cho từng hóa đơn; không có dòng phí (vẫn ở chi tiết). Quyền xem không đổi.
- **Mục tiêu:** "Lịch sử thanh toán" và "còn …" trên màn Học phí (2.26) trong một lần gọi, không gọi chi tiết từng hóa đơn (mục 3).
- **Kết quả:** màn Học phí tải nhanh dù có nhiều tháng.

### 2.33 Đăng nhập và đăng ký mới

- **Là gì:** bố cục hai nửa trên máy tính (trái: trời đêm, logo, ba lợi ích; phải: biểu mẫu), một cột có logo trên điện thoại; dùng cho đăng nhập, đăng ký, kích hoạt lời mời và liên kết gia đình. Cách đăng nhập không đổi (Google, email + mật khẩu, xác minh email, đặt lại mật khẩu).
- **Mục tiêu:** G1: lần gặp đầu tiên đã đúng thương hiệu.
- **Kết quả:** đường dẫn "Xem lớp và gia sư" cho người chưa muốn tạo tài khoản.

### Vòng sửa sau đánh giá thiết kế (2.34–2.42)

Người đánh giá độc lập chấm vòng đầu và chỉ ra các lỗi dưới đây; mỗi mục là một thay đổi người dùng thấy được.

### 2.34 Gia sư không thấy liên lạc gia đình và học phí

- **Là gì:** trên trang học sinh (gia sư xem) bỏ "Người thanh toán", số điện thoại và email của phụ huynh (chỉ còn tên và nhãn "Phụ huynh chính", kèm dòng "Cần trao đổi với gia đình? Nhắn Giáo vụ của trung tâm") và cột "Học phí" của các lớp; danh sách lớp và trang thông tin lớp của gia sư không còn học phí và nút "Đổi học phí"; gửi lại lời mời không hiện email người nhận. Giáo vụ và Admin mở cùng trang vẫn thấy đủ.
- **Mục tiêu:** C10 (gia sư không thấy học phí) và G11 (không có kênh liên lạc trực tiếp gia sư – gia đình để giao dịch không đi ra ngoài trung tâm). docs/08 P4 nói gia sư đang dạy "liên lạc gia đình"; hai quy tắc này mâu thuẫn, giao diện chọn cách chặt hơn. Chủ dự án đã xác nhận ngày 2026-12-01: từ [docs/11 S1](11-rank-vi-pham-spec.md) API student-service cũng không còn trả liên hệ gia đình và ghi chú cho gia sư.
- **Kết quả:** mọi việc giữa gia sư và gia đình đi qua Giáo vụ; gia sư vẫn thấy đủ để dạy (chuyên cần, điểm, mục tiêu, ghi chú riêng).

### 2.35 Học phí lớp do trung tâm niêm yết, gia sư không nhập

- **Là gì:** gia sư tạo lớp ở `/tutor/classes/new` không còn ô "Cách tính học phí", "Học phí mỗi buổi"; học phí của lớp lấy từ bảng học phí niêm yết (2.1) theo môn, khối (cả khoảng khối phải nằm trong một dòng giá) và hình thức, ưu tiên giá theo buổi. Chưa chọn khối hoặc hình thức → nhắc chọn; trung tâm chưa niêm yết giá cho môn, khối, hình thức đó → "Nhờ Giáo vụ tạo lớp này". Giáo vụ, Admin vẫn nhập học phí, có gợi ý "Bảng niêm yết: X đ/buổi". Thẻ lớp trong kết quả tìm kiếm ghi rõ "Học phí lớp"; hồ sơ gia sư giải thích "Học phí dự kiến" là giá cho lớp mới xếp theo yêu cầu.
- **Mục tiêu:** G4: gia đình chỉ thấy giá niêm yết của trung tâm; C10: gia sư không đặt và không thấy học phí.
- **Chặn cả ở API (class-service):** gia sư gửi học phí nào cũng bị bỏ qua, lớp lấy giá niêm yết, không có giá thì 422 `NO_LISTED_PRICE`; gia sư đổi môn, khối hoặc hình thức thì lớp lấy lại giá niêm yết (không có giá → 422); gia sư sửa học phí → 403; câu trả lời gửi cho gia sư không có `feeAmount`, `feeEffectiveFrom`, `chargeAbsent`.
- **Kết quả:** lớp mới của gia sư luôn đúng bảng giá. Lớp cũ (kể cả lớp demo tạo trước khi có bảng giá, ví dụ 1.200.000 đ/tháng) giữ học phí đã có cho tới khi Giáo vụ / Admin đổi.

### 2.36 Tên trên thanh trên, chữ cái avatar theo tên

- **Là gì:** thanh trên hiện tên (gia sư `GET /tutors/me`, phụ huynh `GET /parents/me`, học sinh `GET /students/me`), email chỉ còn ở chú thích khi rê chuột; Admin, Giáo vụ không có hồ sơ tên nên vẫn hiện email. Chữ cái trong avatar lấy từ **tên** (chữ cuối), bỏ danh xưng "Thầy", "Cô"…: "Thầy Nguyễn Văn Minh" → M, "Cô Trần Thị Lan" → L. Trang chủ gia sư bỏ email khỏi dòng phụ.
- **Mục tiêu:** G1: giao diện thân thiện, đúng cách gọi tên của người Việt.
- **Kết quả:** danh sách gia sư không còn toàn chữ T và C.

### 2.37 Menu gia đình gọn, "Tìm gia sư" nổi bật

- **Là gì:** một mục "Tìm gia sư" (tô màu như nút chính, đứng đầu nhóm) thay cho ba mục "Tìm gia sư", "Tìm lớp", "Gia sư" (trang tìm lớp và danh bạ cũ vẫn mở được, mục "Tìm gia sư" sáng khi đang ở đó); các màn ít dùng (Tiến trình, Chuyên cần, Hồ sơ học tập, Khảo sát đầu vào, Gia đình, Tài khoản ngân hàng) gom vào nhóm **"Thêm"** gập sẵn, tự mở khi đang ở một trang trong nhóm. Thanh dưới ghi "Tìm gia sư" thay cho "Tìm".
- **Mục tiêu:** G3: trọng tâm "tìm gia sư" của học sinh, phụ huynh không bị loãng giữa gần 20 mục.
- **Kết quả:** menu trái còn khoảng 12 mục nhìn thấy.

### 2.38 Mục lục lớp (trang lớp theo tuần)

- **Là gì:** trên trang lớp của gia sư, cạnh các tuần là "Mục lục" liệt kê mọi tuần (ngày, số mục, "Tuần này"), như ngăn mục lục khóa học của Moodle: cột dính bên trái trên máy tính, hàng nút cuộn ngang trên điện thoại. Bấm một tuần là mở tuần đó và cuộn tới (kể cả tuần đang ẩn sau "Hiện n tuần sau").
- **Mục tiêu:** G2: đi nhanh tới một tuần bất kỳ của khóa học.
- **Kết quả:** không phải cuộn qua từng tuần để tìm buổi học xa.

### 2.39 Bảng gọn trên điện thoại

- **Là gì:** dưới 640 px các bảng chính (bảng học phí niêm yết trên trang chủ và `/price-list`, bảng điểm, bài tập, chuyên cần, lớp của gia sư, lớp và phụ huynh trên trang học sinh) chuyển thành thẻ: dòng tiêu đề (tên bài, môn, ngày) rồi từng cột có nhãn bên trái; bảng học phí thành dòng "môn, khối, hình thức — giá". Trang học sinh (gia sư xem) không còn tràn ngang ở 390 px (bảng ẩn của biểu đồ gây tràn đã được bọc lại).
- **Mục tiêu:** G1: dùng tốt trên điện thoại, không phải kéo ngang để thấy cột "Học phí" hay "Điểm".
- **Kết quả:** mọi trang đã kiểm tra rộng đúng 390 px.

### 2.40 Thứ trong lịch tháng viết đúng

- **Là gì:** đầu cột lịch tháng ghi "T2, T3, T4, T5, T6, T7, CN" (rê chuột thấy tên đầy đủ) thay cho "THai, TBa…".
- **Mục tiêu:** chữ tiếng Việt đúng chuẩn (G1).
- **Kết quả:** lịch tháng của mọi vai trò đọc tự nhiên.

### 2.41 Hộp thoại giữ phím Tab bên trong

- **Là gì:** mọi hộp thoại (mời đăng nhập, xác nhận, gửi yêu cầu…) giữ focus bên trong: Tab ở nút cuối quay về nút đầu, Shift+Tab ngược lại, Esc đóng (hộp xác nhận cũng vậy) và focus trở lại nút đã mở hộp thoại.
- **Mục tiêu:** WCAG 2.1.2 / 2.4.3 cho hộp thoại `aria-modal`.
- **Kết quả:** người dùng bàn phím, trình đọc màn hình không lạc ra trang phía sau.

### 2.42 Bỏ mã quy tắc nội bộ và các chỗ trống khó hiểu

- **Là gì:** bỏ các mã như "(BR-BI-08)", "(BR-ST-07)" khỏi chữ người dùng thấy (form tạo lớp, thêm học sinh, lịch dạy, điểm danh, hóa đơn, thông báo lỗi); trang chủ gia sư chỉ hiện thẻ lớp đang mở (hoặc đã đóng nhưng còn bài chờ chấm), kèm dòng "n lớp đã đóng không hiện ở đây"; lớp không còn tên trong danh sách (lớp học thử đã xong) ghi "Lớp học thử" / "Lớp đã kết thúc" thay cho "Lớp học"; bảng điểm bỏ lớp học thử đã kết thúc không có bài, lớp chưa có bài ghi "Lớp này chưa có bài tập nào" thay cho bảng trống.
- **Mục tiêu:** G1, G3: chữ dành cho người dùng, không cho lập trình viên; trang chủ tập trung vào lớp đang dạy.
- **Kết quả:** không còn mã nội bộ hay bảng trống trên màn hình.

### 2.43 Tiền "50.000 VND", ô nhập tiền và ô tìm kiếm danh sách (docs/11 S1)

- **Là gì:** `formatMoney` / `<Money/>` viết mọi số tiền "1.500.000 VND"; `CurrencyInput` (`components/currency-input.tsx`) là ô nhập tiền duy nhất: chèn dấu chấm khi gõ, chữ "VND" trong ô, gửi số nguyên sạch. Các danh sách của Admin có `ListToolbar` (bộ lọc bên trái, `SearchBox` bên phải, ngoài bảng; xuống hàng trên điện thoại), tìm ở server sau 300 ms (`useDebounced`). Ô số điện thoại (`PhoneInput`) và tỉnh / thành (`ProvinceSelect`) dùng chung ở `components/contact-fields.tsx`.
- **Mục tiêu:** một cách viết tiền và một cách tìm kiếm cho cả app.
- **Kết quả:** chi tiết ở [docs/11 §10](11-rank-vi-pham-spec.md).

## 3. Ghi chú cho giai đoạn giao diện

- Các màn hình gọi đúng API ở mục 2; không màn nào cần gọi N API cho một danh sách.
- Bộ lọc mặc định lấy từ hồ sơ người học: `GET /students/{id}/learning-profile` (khối, khu vực, hình thức, khung giờ rảnh) rồi truyền `slotsOf` thay vì tự gửi khung giờ.
- Khách: chỉ các đường dẫn công khai ở 2.5 và danh mục tỉnh / phường (2.31); mọi nút ghi (đăng ký học, gửi yêu cầu) đưa tới đăng nhập, khách không có nút yêu thích.
- Ngoại lệ có chủ đích: chế độ "Tất cả" của phụ huynh gọi dòng thời gian / công nợ một lần cho mỗi con (số con nhỏ, tối đa 10 theo huy hiệu 2.7).

## 4. Hệ thống thiết kế

Mã nguồn: `frontend/src/app/globals.css` (token và thành phần), `frontend/src/app/pages.css` (mẫu trang), `frontend/src/components/ui.tsx`, `brand.tsx`, `chart.tsx`. Không dùng Tailwind: CSS thuần với token trên `:root`.

**Màu (chỉ chế độ sáng, chữ đạt AA ≥ 4,5:1 trên nền dùng):**

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--night` / `--night-2` | `#1a1446` / `#2a1f6e` | Trời đêm: thanh trên, trang chủ công khai, thẻ "Cần đóng", đầu trang lớp |
| `--ink` | `#1b1640` | Chữ chính (15,9:1 trên trắng) |
| `--muted` | `#5b5675` | Chữ phụ, gợi ý (6,8:1) |
| `--primary` / `--primary-strong` | `#4b2fbf` / `#351e95` | Nút chính, liên kết, mục đang chọn (8,7:1) |
| `--nebula` | `#7c3aed` | Chỉ dùng trong dải chuyển màu |
| `--star` | `#f5b83d` | Điểm sao, nút "Đăng ký" trên trời đêm (chữ `--night` trên vàng 9,6:1); không dùng làm màu chữ trên nền trắng |
| `--bg` / `--surface` | `#f7f6fc` / `#ffffff` | Nền trang / thẻ |
| `--danger`, `--success`, `--warning` | `#b42318`, `#067647`, `#93370d` | Quá hạn, đã xong, cần chú ý (kèm nền nhạt tương ứng) |

**Chữ:** Be Vietnam Pro (next/font, có bộ ký tự tiếng Việt), cỡ 15 px gốc, thang 0,8 / 0,875 / 1 / 1,15 / 1,4 / 1,75 / 2,4 rem; tiêu đề trang chủ công khai co giãn tới 3,6 rem. Số tiền và giờ dùng chữ số đều (`tabular-nums`).

**Khoảng cách và bo góc:** lưới 4 px (`--s-1` … `--s-10`), bo góc 6 / 10 / 16 px theo cấp (ô nhập và nút / thẻ / khối lớn), ba mức bóng.

**Thành phần:** nút (`primary`, `secondary`, `ghost`, `danger`, `star`, cỡ `small` / `large`), thẻ, nhãn trạng thái (`green`, `red`, `amber`, `violet`, `star`), số đếm đỏ, tab có phím mũi tên (WAI-ARIA), bảng thành thẻ trên điện thoại (`.table-wrap.stack-sm`, nhãn cột qua `data-label`; bảng khác cuộn ngang trong khung), trạng thái trống có hướng dẫn, khung chờ (skeleton), thông báo nổi (toast, `aria-live`), hộp thoại (focus vào trong và giữ trong, Esc để đóng, focus trả về chỗ cũ), chip lọc (`aria-pressed`), nhãn khớp lịch, dòng thời gian, lịch tháng, biểu đồ điểm SVG.

**Truy cập:** viền focus 3 px `--focus` mọi phần tử; liên kết "Bỏ qua menu, đến nội dung"; mọi nút chỉ có icon đều có `aria-label`; chấm "chưa xem" có chữ ẩn cho trình đọc màn hình; biểu đồ có bảng số liệu ẩn; `prefers-reduced-motion` tắt mọi chuyển động.

**Bố cục:** ưu tiên điện thoại (390 px): một cột, thanh điều hướng dưới cho gia đình, menu thành ngăn kéo; từ 900 px menu trái cố định; từ 1100 px trang chủ gia đình có cột phải (cần đóng, bài cần làm, lịch học).

## 5. Sơ đồ trang theo vai trò

| Vai trò | Trang (đường dẫn) |
|---|---|
| Khách | Trang chủ `/` · Tìm kiếm `/search` · Hồ sơ gia sư `/tutors/{id}` · Bảng học phí `/price-list` · Đăng nhập `/login` · Đăng ký `/register` |
| Học sinh | Trang chủ `/student` · Tìm gia sư `/student/find` (gồm lớp và gia sư; trang cũ `/student/catalog`, `/student/tutors` vẫn mở được) · Yêu cầu học · Đề xuất · Yêu thích · Hoạt động `/student/activity` · Lịch học `/student/schedule` · Lịch tháng `/student/calendar` · Bài tập `/student/learning` · Bảng điểm `/student/grades` · Xin nghỉ, Xác nhận buổi học · Học phí `/student/billing` (dưới 18 tuổi: chỉ đọc; tự trả: đầy đủ) · nhóm "Thêm": Tiến trình, Chuyên cần, Hồ sơ học tập, Khảo sát, Gia đình |
| Phụ huynh | Như học sinh dưới `/parent`, thêm thanh chọn con (từng con, "Tất cả" từ hai con, "+ Thêm con"), Đề xuất của con, Học phí đầy đủ với VietQR và gửi email, Tài khoản ngân hàng (nhóm "Thêm") |
| Gia sư | Tổng quan `/tutor` · Học sinh `/tutor/students` (trang học sinh có biểu đồ) · Lớp học `/tutor/classes` (không có cột học phí) → trang lớp theo tuần `/tutor/classes/{id}/learning` (Mục lục, Theo tuần, Học sinh, Điểm, Quản lý lớp) · Lịch dạy · Lịch tháng `/tutor/calendar` · Yêu cầu học · Công dạy · TK nhận lương · Hồ sơ (thẻ Tuyển dụng, mã GS, cấp độ) · nhóm "Nội quy" khi đã được nhận: Nội quy & Quy định `/tutor/rules`, Vi phạm của tôi `/tutor/violations` |
| Giáo vụ | Tổng quan `/staff` · Yêu cầu học · Phản ánh · Duyệt đánh giá · Duyệt gia sư · Duyệt phụ huynh `/admin/parents` · Quản lý vi phạm `/admin/violations` (ghi tay) · Người dùng (cột "Mã định danh", "Xem thông tin") · Thông tin liên hệ · Bảng học phí (chỉ xem) · Học sinh · Lớp học · Lịch dạy · Hóa đơn (bố cục cũ, hệ thống thiết kế mới) |
| Admin | Như Giáo vụ, thêm Gia sư (Xem thông tin `/admin/tutors/{id}`: Lên rank, Vô hiệu hóa), các bước tuyển dụng ở Duyệt gia sư, xét giải trình và cho thôi việc ở Quản lý vi phạm, Duyệt Up Rank `/admin/uprank`, Nhật ký, Trả công (tiền công theo lớp), Doanh thu, TK phụ huynh, Bảng học phí (sửa được) và các màn của gia sư |
