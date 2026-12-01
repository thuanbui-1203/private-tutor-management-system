# 11. Spec cấp độ (rank), mã định danh, tuyển dụng và vi phạm của gia sư

> Trạng thái: chủ dự án chốt ngày 2026-12-01, thay toàn bộ bản nháp trước (13 rank, lên rank sau mỗi 25 buổi tốt). Làm theo 5 giai đoạn S1–S5 ở mục 9; **S1 xong** (mục 10), **S2 xong** (mục 11), **S3 xong** (mục 12), **S4 xong** (mục 13), **S5 xong** (mục 14), **S6 xong** (mục 15), **S7 xong** (mục 16: tài liệu và sơ đồ của hệ thống mới). Nút Vào lớp / Bắt đầu / Kết thúc của gia sư và giờ hủy buổi (PR #109) là dữ liệu gốc để phát hiện bắt đầu muộn, kết thúc sớm.
>
> Thuật ngữ chuẩn nằm trong [GLOSSARY.md](../GLOSSARY.md). Mỗi tính năng mới ghi ba ý: **là gì**, **vì sao**, **người dùng được gì**.

## 1. Cấp độ (rank) và tiền công theo giờ

| Cấp độ | Mã | Tiền công |
| --- | --- | --- |
| Cơ bản | `C` | 50.000 VND / giờ |
| Tiêu chuẩn | `TC` | 70.000 VND / giờ |
| Tiên tiến | `TT` | 85.000 VND / giờ |

- Tiền công một buổi = đơn giá × số giờ **theo lịch** (`endTime − startTime`), không theo giờ bấm Bắt đầu / Kết thúc.
- Đơn giá mới áp dụng **từ tháng sau**, không tính lại các tháng trước.
- Mọi gia sư hiện có bắt đầu ở `C`. Admin nâng tay được (và qua hàng chờ lên rank, mục 6). Rank không bao giờ giảm.
- Đơn giá Admin gõ ở "Đề xuất gia sư" (tự điền theo rank của gia sư, sửa được) là **giá riêng của lớp đó**: giữ nguyên khi rank đổi. Lớp không có giá riêng theo rank (đổi rank thì từ tháng sau). Bỏ đơn giá học thử riêng của Admin: buổi học thử trả theo rank × giờ, ghi "Phí học thử".

## 2. Mã định danh

- Gia sư: `GS.<C|TC|TT>.<YY><XXX>`; `YY` = 2 số cuối năm được nhận (hoặc năm được xác minh với gia sư cũ), `XXX` = 3 số ngẫu nhiên 000–999. Lên rank chỉ đổi tiền tố, 5 chữ số giữ nguyên; lưu lịch sử mã.
- Học sinh: `HS.<YY><XXX>`, `YY` = năm tạo hồ sơ.
- Ràng buộc UNIQUE trong database, sinh ngẫu nhiên có thử lại; điền cho dữ liệu cũ và dữ liệu mẫu. Hết 1000 mã của một năm → báo lỗi rõ ràng.

## 3. Trang trả công

Mỗi dòng là một lớp: Tên lớp, Loại (Chính thức / Phí học thử), gia sư (Mã GS + cấp độ), số buổi + tổng giờ, đơn giá (VND / giờ), tổng tiền công, doanh thu (học phí phát sinh = hóa đơn đã phát hành; thực thu = tiền đã nhận), phần của trung tâm = thực thu − tiền công. Admin không còn gõ tiền công từng lớp.

## 4. Tuyển dụng

1. Gia sư gửi hồ sơ + CV (loại minh chứng mới `CV`, PDF hoặc ảnh) + minh chứng.
2. Admin duyệt vòng CV.
3. Một email mời **phỏng vấn và dạy thử**: ngày giờ phỏng vấn, ngày giờ dạy thử, địa điểm (mặc định địa chỉ trung tâm, hoặc link online), môn dạy thử, ghi chú.
4. Admin ghi kết quả phỏng vấn và kết quả dạy thử riêng (Đạt / Không đạt + ghi chú).
5. Nhận (rank `C`, sinh mã) hoặc từ chối (email từ chối).

Gia sư đã `VERIFIED` coi như đã nhận (`C` + mã). Gia sư đã nhận có thêm menu "Nội quy & Quy định" và "Vi phạm của tôi".

Máy trạng thái: `APPLIED` (Chờ duyệt CV) → `CV_PASSED` → `INVITED` → `HIRED` | `REJECTED`; mọi bước do Admin làm, hồ sơ giữ `SUBMITTED` suốt quá trình (chi tiết ở mục 12).

## 5. Vi phạm

**Tự phát hiện**: bắt đầu muộn từ 15 phút; kết thúc sớm; không ghi nội dung buổi trong 24 giờ sau buổi; bài tập chưa chấm 7 ngày sau hạn nộp; xin nghỉ / hủy buổi dưới 3 giờ trước giờ học.

**Ghi tay** (Giáo vụ hoặc Admin): thái độ / đạo đức, bỏ lớp, nghỉ việc, tự ý nghỉ dạy (nghỉ không phép). Chỉ Admin chấp nhận / bác giải trình của gia sư.

Đếm **cộng dồn mọi thời gian, theo từng loại vi phạm**:

| Loại | Lần 1 | Lần 2 | Lần 3 | Lần 4 |
| --- | --- | --- | --- | --- |
| Nhẹ | Cảnh cáo, 0 VND (vẫn ghi là vi phạm) | 25.000 VND | 25.000 VND | Cho thôi việc |
| Nghỉ có xin phép (≥ 3 giờ trước), tối đa 3 lần / tháng, đặt lại mỗi tháng | 0 VND | 50.000 VND | 100.000 VND | Lần thứ 4 trong tháng = nghỉ không phép |
| Nghỉ không phép (nặng) | 200.000 VND | 400.000 VND | Cho thôi việc | |
| Nặng khác | Ghi là nặng, Admin quyết định cho thôi việc | | | |

- Tiền phạt trừ vào lương **của tháng đó** khi Admin bác giải trình hoặc quá 3 ngày không có giải trình.
- Chạm mức cho thôi việc → cảnh báo nổi bật; Admin xác nhận vô hiệu hóa và chuyển các lớp đang mở (BR-CL-08); không bao giờ tự động.
- Cách đếm đã chốt khi làm S4 (mục 13): "lần" được tính **lúc ghi nhận** và giữ nguyên; vi phạm được Admin chấp nhận giải trình không tính vào các lần sau; vi phạm chỉ ghi cho gia sư **đã được nhận**; chỉ gia sư tự hủy buổi mới là nghỉ (Giáo vụ hủy hộ gia đình thì không).

## 6. Hàng chờ lên rank

Tự xét đủ điều kiện, Admin duyệt:

- Thâm niên 3 tháng cho `C → TC`, 4 tháng cho `TC → TT`, tính từ lần đổi rank trước (hoặc ngày nhận).
- Điểm đánh giá trung bình ≥ 4,5 với ít nhất 5 đánh giá đã duyệt trong khoảng đó.
- 0 vi phạm trong khoảng đó (vi phạm có giải trình được Admin chấp nhận không tính).
- Trách nhiệm: mọi buổi trong khoảng đó có điểm danh, nội dung buổi và bài tập đã chấm.

Duyệt → rank + 1, đổi tiền tố mã, đơn giá mới từ tháng sau.

Cách tính đã chốt khi làm S5 (mục 14): vi phạm "nghỉ có xin phép" lần 1 trong tháng (miễn phí, không phải lỗi) không chặn lên cấp, cảnh cáo 0 VND thì có; bài tập "đã chấm" = không có vi phạm "chưa chấm bài tập" trong khoảng đó; buổi kết thúc chưa quá 24 giờ chưa xét (gia sư còn thời gian điểm danh, ghi nội dung). Nút "Lên rank" tay ở "Xem thông tin" vẫn giữ (Admin nâng tay được, mục 1).

## 7. Đánh giá

Giữ đánh giá có duyệt như hiện nay, cho phép **chỉ chấm sao**: nhận xét không bắt buộc (ví dụ 5 sao, không nhận xét).

## 8. Màn Admin, liên hệ, tìm kiếm, quyền riêng tư

- "Xem thông tin" = trang `/admin/tutors/[id]`, **chỉ xem**, có nút "Lên rank" và "Vô hiệu hóa": thông tin cá nhân, Mã GS, cấp độ, minh chứng và tệp, môn, khu vực, giờ rảnh, lớp đang dạy, đánh giá, lịch sử duyệt, vi phạm, tài khoản ngân hàng **che số** (••••1234).
- Trang Người dùng: cột "Mã định danh" (GS… cho gia sư, HS… cho học sinh, — với vai trò khác) và "Xem thông tin" theo vai trò (học sinh: mã, tên, ngày sinh, SĐT, email, tỉnh, trường, khối, phụ huynh liên kết, lớp, ghi chú; phụ huynh: tên, SĐT, email, tỉnh, con liên kết, trạng thái tài khoản; Giáo vụ / Admin: tài khoản, SĐT, email, tỉnh, vai trò, trạng thái). Giáo vụ dùng được "Xem thông tin" nhưng không bao giờ thấy tiền công hay ngân hàng.
- Số điện thoại **bắt buộc** với gia sư và phụ huynh, không bắt buộc với học sinh, Giáo vụ, Admin; tỉnh / thành **bắt buộc** với gia sư, không bắt buộc với người khác. Số điện thoại = số di động Việt Nam, 10 chữ số.
- Ô tìm kiếm các danh sách của Admin: tìm ở server, chờ 300 ms sau phím cuối, đặt góc trên bên phải **ngoài bảng**, cùng hàng với bộ lọc (bộ lọc bên trái).
- API cho gia sư không còn trả liên hệ của gia đình (email học sinh, SĐT / email phụ huynh, `payerContact`, ghi chú): chỉ Admin / Giáo vụ.
- Toàn app: tiền hiển thị "50.000 VND" (giao diện, email hóa đơn, biểu đồ, thẻ VietQR); một ô nhập tiền chung chèn dấu chấm khi gõ, hiện "VND", gửi số nguyên sạch, dùng cho **mọi** ô nhập tiền. Gọi "Gia sư" thay "Giáo viên" ở giao diện, email, tài liệu, GLOSSARY; giữ "Giáo vụ" (STAFF) và loại hồ sơ "Giáo viên đang dạy ở trường".

## 9. Kế hoạch giai đoạn

| Giai đoạn | Nội dung |
| --- | --- |
| **S1** (xong) | Sửa "Tải tệp"; định dạng tiền + `CurrencyInput`; đổi "Giáo viên" → "Gia sư"; SĐT + tỉnh / thành; tìm kiếm và cột mới ở các danh sách Admin; bỏ liên hệ gia đình khỏi API của gia sư; tài liệu này |
| **S2** (xong) | Rank `C` / `TC` / `TT` và tiền công theo giờ; mã `GS` / `HS` (lịch sử mã, điền dữ liệu cũ); giá riêng của lớp ở "Đề xuất gia sư", bỏ đơn giá học thử riêng; trang trả công mới (doanh thu, phần trung tâm); cột "Mã định danh"; "Xem thông tin" gia sư (`/admin/tutors/[id]`) và các vai trò khác, nút "Lên rank" tay |
| **S3** (xong) | Tuyển dụng: minh chứng `CV`, vòng CV, email mời phỏng vấn + dạy thử, kết quả hai vòng, nhận / từ chối; menu "Nội quy & Quy định" và "Vi phạm của tôi" (trang chờ S4); đánh giá chỉ chấm sao; `GET /billing/payroll/rank-rates` chỉ Admin |
| **S4** (xong) | Vi phạm: tự phát hiện, ghi tay, giải trình, mức phạt và trừ lương tháng đó, cảnh báo cho thôi việc; menu "Vi phạm của tôi"; chuyển lớp (BR-CL-08); đơn giá riêng của lớp chỉ cho đúng gia sư được đặt giá |
| **S5** (xong) | Hàng chờ lên rank tự xét điều kiện, Admin duyệt ("Duyệt Up Rank"); điều kiện lên cấp ở "Xem thông tin"; sửa sau rà soát S4 (billing nhận `ClassTutorChanged`, dòng công đi theo gia sư của buổi, tìm kiếm vi phạm của một gia sư) |
| **S6** (xong) | Nghiệp vụ học sinh ↔ phụ huynh ([docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md)): gia sư không sửa học sinh / phụ huynh; "Duyệt phụ huynh" (`PARENT_NOT_VERIFIED`); "Tôi tự thanh toán" (`PAYER_REQUIRED`); đăng ký học sinh hỏi mã của phụ huynh trước; phụ huynh chính mời phụ huynh thứ hai; đồng ý đề xuất khi lớp đã rời catalog (mục 15) |
| **S7** (xong) | Tài liệu và sơ đồ của hệ thống mới: vẽ lại 9 sơ đồ PlantUML, thêm 5 sơ đồ luồng (tuyển dụng, vi phạm, lên cấp, trả công, gia đình), docs/README và các chỗ lỗi thời ở docs/01, 07, 08, 10 (mục 16) |

## 10. S1: các tính năng đã làm

### 10.1 Sửa nút "Tải tệp" minh chứng

- **Là gì**: nút "Tải tệp" ở màn Duyệt gia sư tải đúng tệp, đúng tên. Gateway cho trình duyệt đọc header `content-disposition` (CORS `exposedHeaders`); `downloadFile` gắn thẻ `<a>` vào trang trước khi bấm rồi gỡ và thu hồi URL. Test mới tải một tệp nhị phân qua gateway và so từng byte.
- **Vì sao**: trước đây tên tệp không đọc được qua CORS và một số trình duyệt không mở tải xuống từ thẻ `<a>` chưa gắn vào trang.
- **Người dùng được gì**: Admin / Giáo vụ mở được bằng cấp, chứng chỉ của gia sư khi duyệt.

### 10.2 Tiền "50.000 VND" và ô nhập tiền chung

- **Là gì**: `formatMoney` / `<Money/>` hiện "1.500.000 VND" ở mọi màn, email hóa đơn và thẻ VietQR; `CurrencyInput` chèn dấu chấm khi gõ, hiện "VND" trong ô, gửi số nguyên sạch; dùng ở bảng học phí, học phí lớp, ghi nhận thanh toán, trả công, ngân sách yêu cầu học, đơn giá ở "Đề xuất gia sư", học phí gợi ý của gia sư, bộ lọc học phí.
- **Vì sao**: "₫" và "đ" lẫn lộn, số dài khó đọc khi gõ.
- **Người dùng được gì**: một cách viết tiền duy nhất, gõ số tiền không nhầm số 0.

### 10.3 "Gia sư" thay "Giáo viên"

- **Là gì**: giao diện, email mời và tài liệu gọi người dạy là "gia sư"; giữ "Giáo vụ" và loại hồ sơ "Giáo viên đang dạy ở trường".
- **Vì sao**: mô hình trung tâm gia sư; tránh nhầm với giáo viên ở trường.
- **Người dùng được gì**: một tên gọi thống nhất.

### 10.4 Số điện thoại và tỉnh / thành

- **Là gì**: gia sư khai SĐT + tỉnh / thành trong hồ sơ (bắt buộc để gửi duyệt); phụ huynh khai SĐT (bắt buộc) và tỉnh (không bắt buộc) ở trang Gia đình; học sinh có SĐT, tỉnh không bắt buộc (Giáo vụ / Admin nhập); Giáo vụ và Admin tự điền ở menu "Thông tin liên hệ" (`PATCH /users/me`). Mọi SĐT là số di động Việt Nam 10 chữ số (`VnPhone` trong `@tms/contracts`: bỏ dấu cách, chấm, gạch; `+84` → `0`). identity-service giữ một bản sao trên tài khoản qua `TutorContactChanged` (tutor-service) và `FamilyContactChanged` (student-service), cả hai được phát bù cho dữ liệu cũ trong migration.
- **Vì sao**: trung tâm cần gọi được gia sư và gia đình, lọc theo địa bàn.
- **Người dùng được gì**: danh sách của Admin có Họ và tên, SĐT, Tỉnh/thành cho mọi người dùng.

### 10.5 Danh sách Admin: tìm kiếm và cột mới

- **Là gì**: ô tìm kiếm ở server (chờ 300 ms) góc trên bên phải, cùng hàng với bộ lọc: trang Gia sư và Người dùng tìm theo tên, SĐT, tỉnh (không dấu cũng được), email (`GET /users?q=`), thêm cột Họ và tên, Số điện thoại, Tỉnh/thành trước Email; Duyệt gia sư tìm theo tên, SĐT, tỉnh (`GET /tutors?q=`) và email (tài khoản khớp `GET /users?q=` được gửi kèm `orIds`), email của từng dòng lấy đúng theo các dòng đang hiện (`GET /users?ids=`), cột Gia sư → Số điện thoại → Loại → Trạng thái → Email → Gửi lúc → Mục chờ duyệt; Yêu cầu học tìm theo tên học sinh, môn (`GET /learning-requests?q=`), cột Số điện thoại cạnh Học sinh (học sinh không có SĐT thì lấy SĐT phụ huynh chính, `GET /students/contacts`, mỗi lần tối đa 100 học sinh; không tải được thì trang báo).
- **Vì sao**: danh sách dài, trước chỉ lọc theo trạng thái.
- **Người dùng được gì**: tìm một người trong vài phím, gọi ngay từ bảng.

### 10.6 Gia sư không còn nhận liên hệ của gia đình

- **Là gì**: API học sinh cho gia sư (`relation = 'tutor'`) bỏ email học sinh, SĐT / email phụ huynh, `payerContact`, ghi chú; giữ loại người thanh toán. Gia sư sửa liên hệ phụ huynh (`PATCH /parents/{id}`) cũng không nhận lại SĐT / email. Chỉ Admin / Giáo vụ nhận đủ. Form của gia sư không gửi các trường đó nữa.
- **Vì sao**: trung tâm là đầu mối liên lạc với gia đình (docs/08 G11).
- **Người dùng được gì**: gia đình yên tâm thông tin liên hệ không đi ra ngoài trung tâm.

## 11. S2: các tính năng đã làm

### 11.1 Cấp độ và mã gia sư

- **Là gì**: hồ sơ gia sư có cấp độ (`C`, `TC`, `TT`) và mã `GS.<cấp độ>.<YY><XXX>`. Lần xác minh (`VERIFY`) đầu tiên là **nhận** gia sư: cấp `C`, mã của năm nay (3 số ngẫu nhiên trong các số còn trống của năm; chỉ mục UNIQUE trên 5 chữ số, trùng thì rút lại; hết 1000 mã của năm → 409 `TUTOR_CODES_EXHAUSTED`). Mọi mã đã có nằm trong `tutor_code_history` (nhận vào / lên cấp, tháng trả đơn giá mới, người quyết định, lý do). Migration điền cho gia sư đã xác minh trước đây: cấp `C`, YY = năm được xác minh, số rút từ dãy 000–999 xáo trộn nên không trùng. Mã được chép sang tài khoản ở identity-service qua `TutorContactChanged.code`.
- **Vì sao**: trung tâm cần một mã ngắn, dễ đọc qua điện thoại, cho biết ngay cấp độ của gia sư; số không đổi khi lên cấp nên không lẫn người.
- **Người dùng được gì**: Admin và Giáo vụ gọi và tìm gia sư bằng mã; gia sư thấy mã và cấp độ của mình.

### 11.2 "Lên rank" bằng tay

- **Là gì**: `POST /tutors/{id}/rank-up` (chỉ Admin) nâng một cấp, chỉ đổi tiền tố mã, ghi lịch sử mã và phát `TutorRankChanged` với `effectiveFrom` = tháng sau. Đã ở `TT` → 409 `TOP_RANK`; chưa được nhận → 409 `NOT_HIRED`. Nút "Lên rank" ở trang "Xem thông tin" của gia sư (S5 sẽ thêm hàng chờ tự xét điều kiện).
- **Vì sao**: chủ trung tâm cần thưởng gia sư tốt ngay, trước khi có hàng chờ tự động.
- **Người dùng được gì**: một nút, kèm lý do; đơn giá mới tự áp dụng từ tháng sau, không phải sửa lương tay.

### 11.3 Mã học sinh

- **Là gì**: mỗi hồ sơ học sinh có mã `HS.<YY><XXX>` (YY = năm tạo hồ sơ), sinh khi tạo (Giáo vụ / Admin / gia sư thêm, phụ huynh thêm con, học sinh tự đăng ký), cùng cách rút số và UNIQUE như mã gia sư; migration điền cho hồ sơ cũ. `GET /students?q=` tìm được theo mã; mã của học sinh có tài khoản được chép sang identity-service (`FamilyContactChanged.code`).
- **Vì sao**: học sinh trùng tên là chuyện thường; cần một mã để trao đổi với gia đình và giữa các bộ phận.
- **Người dùng được gì**: cột "Mã định danh" và tìm theo mã.

### 11.4 Tiền công theo giờ

- **Là gì**: billing-service giữ bảng đơn giá theo cấp độ (`rank_rates`: C 50.000, TC 70.000, TT 85.000 VND/giờ, theo tháng áp dụng), cấp độ của từng gia sư theo tháng trả (`tutor_ranks`, từ `TutorRankChanged`; chưa có dòng = `C`), đơn giá riêng của lớp (`class_pay_overrides`, từ `ClassPayRateSet`) và giờ bắt đầu / kết thúc theo lịch của buổi (`session_times`, từ `SessionChanged`, billing là consumer mới). Tiền công một buổi = đơn giá × phút theo lịch / 60, làm tròn đến đồng (ràng buộc CHECK trong database), 0 khi không ai có mặt. Dòng công ghi `hourly`, `minutes`, `rate`, `rate_source` (`RANK` / `OVERRIDE`) và `rank`. Dòng chưa vào kỳ chi trả được tính lại khi giờ học, cấp độ hay đơn giá riêng đến sau điểm danh; dòng đã vào kỳ không bao giờ đổi (chênh lệch thành dòng điều chỉnh như trước). Migration: dòng công đã có đơn giá mỗi buổi giữ nguyên (`hourly = false`); dòng còn chờ đơn giá thành theo giờ ở cấp `C` và có số tiền khi giờ học đến (schedule-service phát lại `SessionChanged` cho mọi buổi `SCHEDULED` / `IN_PROGRESS` / `COMPLETED`). Bỏ `PUT /billing/payroll/rates` (Admin không gõ tiền công từng lớp nữa).
- **Vì sao**: buổi 60 và 120 phút trước đây trả như nhau; trả theo cấp độ khuyến khích gia sư lên cấp; công đã kiếm không được thay đổi.
- **Người dùng được gì**: tiền công tự tính đúng theo giờ dạy và cấp độ, không chờ Admin đặt mức.

### 11.5 Đơn giá riêng ở "Đề xuất gia sư", bỏ đơn giá học thử riêng

- **Là gì**: mỗi dòng gia sư hiện "Tên - Cấp độ - Môn" (bỏ "X buổi đã dạy"); chọn gia sư thì hiện "Đơn giá công (VND/giờ)" (ô nhập tiền chung, tự điền theo cấp độ, Admin sửa được) và "Ghi chú". Chỉ khi Admin sửa khác đơn giá cấp độ thì `payRate` (nay là VND/giờ) mới được gửi; khi học sinh vào lớp chính thức (`/enroll`), class-service phát `ClassPayRateSet` và đơn giá này thay đơn giá cấp độ cho các buổi của lớp đó từ ngày vào lớp, giữ nguyên khi gia sư lên cấp. Xếp học thử không cần đơn giá nữa (bỏ 409 `PAY_RATE_REQUIRED`, bỏ `ClassCreated.trialPay`): buổi học thử trả cấp độ × giờ. Migration xóa các `payRate` cũ (tính theo buổi) của đề xuất.
- **Vì sao**: một con số theo buổi không phản ánh độ dài buổi; Admin cần thương lượng riêng với một lớp mà không ảnh hưởng lớp khác.
- **Người dùng được gì**: đề xuất nhanh hơn (đơn giá đã điền sẵn), học thử không còn bị chặn chờ Admin.

### 11.6 Trang trả công theo lớp

- **Là gì**: `GET /billing/payroll/classes?period=` và bảng "Tiền công theo lớp" ở trang Trả công: Tên lớp, Loại (Chính thức / Phí học thử), gia sư (Mã GS + cấp độ), số buổi + tổng giờ, đơn giá (VND/giờ, "Giá riêng" khi là đơn giá của lớp), tổng tiền công, học phí phát sinh (dòng phí của hóa đơn đã phát hành cho tháng đó), thực thu (phần đã thu của các dòng đó, theo tỉ lệ đã trả của từng hóa đơn), phần của trung tâm = thực thu − tiền công, kèm dòng tổng. Ô "Mức công mỗi buổi" bị bỏ.
- **Vì sao**: chủ trung tâm cần thấy mỗi lớp lời hay lỗ, không chỉ tổng lương.
- **Người dùng được gì**: một bảng cho mỗi tháng, đọc được ngay lớp nào mang lại bao nhiêu.

### 11.7 Cột mã và "Xem thông tin"

- **Là gì**: trang Gia sư có cột "Mã GS" (trước Họ và tên) và nút "Xem thông tin" bên phải Vô hiệu hóa / Kích hoạt lại; trang Người dùng có cột "Mã định danh" (GS… / HS… / —) trước Họ và tên và "Xem thông tin" cạnh "Đổi vai trò"; ô tìm kiếm tìm theo mã (`GET /users?q=`, `GET /tutors?q=`). "Xem thông tin" của gia sư là trang `/admin/tutors/[id]`, chỉ xem: thông tin cá nhân, Mã GS, cấp độ, ngày nhận, lịch sử mã, minh chứng kèm tệp, môn, khu vực, giờ dạy và giờ còn trống, lớp đang dạy, đánh giá, lịch sử duyệt, vi phạm (S4 sẽ có dữ liệu), tài khoản ngân hàng **che số** (`GET /billing/bank-accounts/tutors/{id}`, chỉ Admin); nút "Lên rank" và "Vô hiệu hóa" chỉ Admin thấy. Với học sinh / phụ huynh / Giáo vụ / Admin, "Xem thông tin" mở ngay trên trang Người dùng: học sinh (mã, tên, ngày sinh, SĐT, email, tỉnh, trường, khối, phụ huynh liên kết, lớp, ghi chú; `GET /students/accounts/{userId}`), phụ huynh (tên, SĐT, email, tỉnh, con liên kết, trạng thái tài khoản), Giáo vụ / Admin (tài khoản, SĐT, email, tỉnh, vai trò, trạng thái). Giáo vụ dùng được mọi "Xem thông tin" nhưng không thấy đơn giá, tiền công hay ngân hàng (trang không gọi các API đó).
- **Vì sao**: trước đây phải mở màn Duyệt gia sư hoặc nhiều trang khác nhau để biết một người là ai.
- **Người dùng được gì**: mọi thông tin của một người trên một trang, không sửa nhầm được.

### 11.8 Dữ liệu mẫu

- **Là gì**: `scripts/seed-demo.mjs` không còn đặt mức công mỗi buổi cho lớp; hai gia sư được xác minh nên có mã `GS.C.…`, thầy Dũng được nâng lên `TC` bằng `POST /tutors/{id}/rank-up`; đề xuất của cô Hạnh có đơn giá riêng 60.000 VND/giờ; học sinh có mã `HS.…` từ khi tạo.
- **Vì sao**: buổi demo cần thấy cả hai cấp độ, mã và đơn giá riêng.
- **Người dùng được gì**: làm theo docs/09 mục 4.5 là thấy đủ các tính năng S2.

## 12. S3: các tính năng đã làm

### 12.1 CV và hồ sơ ứng tuyển

- **Là gì**: loại minh chứng mới `CV` (PDF hoặc ảnh, tối đa 5 MB như mọi minh chứng). Gia sư chưa được nhận phải có CV mới gửi được hồ sơ (`missing: ['a CV credential']`); CV không tính là minh chứng chuyên môn (vẫn cần ít nhất một bằng cấp / chứng chỉ / thẻ sinh viên / bảng điểm, và khi nhận phải có một minh chứng như vậy đã xác minh) và không bao giờ hiện ở danh bạ. Form "Thêm minh chứng" chọn sẵn CV cho ứng viên chưa có CV và ẩn các ô nơi cấp, quốc gia, số hiệu, ngày cấp. Lần gửi đầu tiên là **ứng tuyển**: tutor-service mở một dòng `recruitments` ở bước `APPLIED`.
- **Vì sao**: chủ trung tâm muốn xem CV trước khi gặp ứng viên.
- **Người dùng được gì**: ứng viên biết ngay phải nộp gì; trung tâm có CV cùng chỗ với bằng cấp.

### 12.2 Các bước tuyển dụng

- **Là gì**: máy trạng thái `APPLIED → CV_PASSED → INVITED → HIRED | REJECTED` (`recruitmentRefusal` trong `@tms/contracts`, có test đơn vị), chỉ **Admin** thực hiện, chỉ khi hồ sơ đang `SUBMITTED`: **Đạt vòng CV** (`POST /tutors/{id}/recruitment/cv`), **Gửi email mời** (`…/invite`), **Kết quả phỏng vấn** và **Kết quả dạy thử** ghi riêng, Đạt / Không đạt + ghi chú (`…/results`). **Nhận gia sư** là `VERIFY` của ứng viên, chỉ được khi cả hai vòng Đạt (409 `RECRUITMENT_NOT_DONE`), cấp `C` và mã `GS.C.…` như S2; **Từ chối** là `REJECT` kèm lý do, ở bất kỳ bước nào trước khi nhận. Giáo vụ vẫn xem hồ sơ, quyết định từng minh chứng / môn và yêu cầu bổ sung, nhưng không làm được các bước tuyển dụng (403). Gia sư đã `VERIFIED` trước S3 được migration ghi `HIRED`; hồ sơ đang chờ duyệt ghi `APPLIED`. Ràng buộc CHECK trong database: lời mời đủ cả hai thời điểm, địa điểm, môn; `HIRED` sau lời mời phải có hai kết quả Đạt.
- **Vì sao**: thay một nút "Xác minh" bằng quy trình tuyển thật của trung tâm: xem CV, gặp, cho dạy thử rồi mới nhận.
- **Người dùng được gì**: trang Duyệt gia sư có cột **Tuyển dụng**, bộ lọc "Chờ duyệt CV / Đạt vòng CV, chưa mời / Đã mời phỏng vấn" và thẻ **Tuyển dụng** trong hồ sơ với đúng nút của bước hiện tại; nút "Nhận gia sư" chỉ bấm được khi đủ hai vòng Đạt.

### 12.3 Email mời phỏng vấn và dạy thử, email nhận, email từ chối

- **Là gì**: **một** email cho cả hai vòng: ngày giờ phỏng vấn, ngày giờ dạy thử (giờ Việt Nam), địa điểm (để trống = địa chỉ trung tâm `CENTRE_ADDRESS` của tutor-service, trả qua `GET /tutors/recruitment/defaults`; trực tuyến thì phải là link `https://…`), môn dạy thử, ghi chú. Gửi lại với lịch mới được khi chưa ghi kết quả nào. Nhận → email chúc mừng kèm mã `GS`; từ chối → email kèm lý do. tutor-service phát `TutorRecruitmentChanged` qua outbox; identity-service (biết email của tài khoản) gửi bằng nodemailer với cấu hình `SMTP_*` sẵn có (Mailpit ở máy dev). Gửi lỗi chỉ ghi log, không làm hỏng bước tuyển dụng.
- **Vì sao**: ứng viên cần một thông báo chính thức, đủ thông tin để đến đúng giờ, đúng chỗ.
- **Người dùng được gì**: Admin điền một form, ứng viên nhận email ngay; lời mời cũng hiện ở trang **Hồ sơ** của gia sư (thẻ **Tuyển dụng**: bước hiện tại, lịch, địa điểm, kết quả từng vòng, không có ghi chú nội bộ).

### 12.4 Menu "Nội quy & Quy định" và "Vi phạm của tôi"

- **Là gì**: gia sư đã được nhận (có mã hoặc tuyển dụng `HIRED`) có thêm nhóm menu **Nội quy**: trang `/tutor/rules` (cấp độ và tiền công theo giờ, vi phạm nhẹ tự phát hiện, vi phạm nặng ghi tay, bảng mức phạt, nghỉ có xin phép tối đa 3 lần / tháng, trừ lương tháng đó, cho thôi việc không tự động, điều kiện lên cấp) và `/tutor/violations` (trang chờ, S4 sẽ có danh sách và giải trình). Ứng viên không thấy hai mục này.
- **Vì sao**: gia sư phải biết luật trước buổi dạy đầu tiên; email nhận nhắc đọc trang này.
- **Người dùng được gì**: một trang duy nhất ghi đủ quy định và con số, khớp với cách hệ thống sẽ tính.

### 12.5 Đánh giá chỉ chấm sao

- **Là gì**: đánh giá gia sư khi xác nhận buổi học đã cho phép bỏ trống nhận xét (`comment` không bắt buộc ở schedule-service, `TutorRatingApproved.comment?`); ô nhận xét nay ghi rõ "Không bắt buộc: chỉ chấm sao cũng được". Vẫn qua Giáo vụ duyệt như trước.
- **Vì sao**: nhiều phụ huynh chỉ muốn chấm sao.
- **Người dùng được gì**: chấm 5 sao một chạm, không bị ép viết.

### 12.6 Giáo vụ không xem đơn giá cấp độ; e2e chờ class-service

- **Là gì**: `GET /billing/payroll/rank-rates` chỉ Admin (Giáo vụ 403), vì đơn giá là dữ liệu tiền công. Helper e2e `verify()` đi đủ các bước tuyển dụng rồi chờ (`eventually`) tới khi class-service đã nhận `TutorStatusChanged` (hook e2e `GET /internal/test/tutor-standing/{id}` của class-service, chỉ có khi `E2E_HOOKS=true`), nên test ghi danh ngay sau khi nhận không còn chập chờn.
- **Vì sao**: rà soát S2 chỉ ra hai điểm này.
- **Người dùng được gì**: Giáo vụ không bao giờ thấy tiền công; bộ test e2e ổn định.

### 12.7 Dữ liệu mẫu

- **Là gì**: `scripts/seed-demo.mjs` nộp CV cho mọi gia sư, đi đủ vòng CV → mời → hai kết quả Đạt → nhận cho các gia sư đã dạy; cô Ngọc dừng ở bước **đã mời phỏng vấn và dạy thử** (Admin ghi kết quả và nhận / từ chối khi demo, docs/09 mục 4.5).
- **Vì sao**: buổi demo cần thấy một ứng viên đang giữa quy trình.
- **Người dùng được gì**: làm theo docs/09 là thấy đủ các tính năng S3, kể cả email trong Mailpit.

## 13. S4: các tính năng đã làm

### 13.1 Vi phạm: dữ liệu và cách đếm

- **Là gì**: bảng `tutor_violations` của tutor-service: loại (10 loại, `ViolationType` trong `@tms/contracts`), mức độ (`LIGHT` nhẹ, `LEAVE` nghỉ có phép, `HEAVY` nặng), lần, hình thức (`NONE`, `WARNING` cảnh cáo, `FINE` phạt tiền, `DISMISSAL` cho thôi việc, `ADMIN_DECIDES` nặng: Admin quyết định), tiền phạt, trạng thái (Chờ giải trình / Chờ duyệt / Đã chấp nhận / Không chấp nhận / Tự động trừ), tháng của vi phạm, nội dung, giải trình, quyết định. "Lần" được tính lúc ghi nhận, dưới khóa theo gia sư: số vi phạm cùng loại trước đó **không** được chấp nhận giải trình + 1 (nghỉ có phép: trong tháng đó; lần nghỉ thứ 4 trong tháng tự thành "Tự ý nghỉ dạy"). Bảng mức phạt là một hàm thuần `violationRule` có test đơn vị; database có ràng buộc CHECK (chỉ `FINE` mới có tiền phạt > 0, tiền phạt chỉ áp dụng khi `REJECTED` / `AUTO_PENALIZED`). Chỉ gia sư đã được nhận mới bị ghi vi phạm.
- **Vì sao**: nội quy của trung tâm cần được áp dụng giống nhau cho mọi gia sư, không tính tay.
- **Người dùng được gì**: Admin, Giáo vụ và gia sư thấy cùng một con số: lần thứ mấy, phạt bao nhiêu, vì sao.

### 13.2 Tự phát hiện

- **Là gì**: schedule-service gửi thêm trong `SessionChanged` lúc hủy và ai hủy (`cancelledAt`, `cancelledByRole`) và lúc nội dung buổi đến (`notesAt`, phát lại khi `SessionNotesRecorded` tới). tutor-service (đã nhận `SessionChanged` cho danh bạ) ghi: **bắt đầu muộn** khi bấm Bắt đầu từ 15 phút sau giờ học; **kết thúc sớm** khi bấm Kết thúc trước giờ kết thúc theo lịch (từ 1 phút); gia sư **hủy buổi** từ 3 giờ trước = **nghỉ có xin phép**, dưới 3 giờ = **hủy muộn**. Job mỗi giờ của tutor-service: buổi `COMPLETED` quá 24 giờ chưa có nội dung buổi (hoặc nội dung đến muộn hơn 24 giờ) = **không ghi nội dung buổi**. Job mỗi giờ của academic-service: bài tập còn bài nộp chưa chấm 7 ngày sau hạn phát `HomeworkGradingOverdue` một lần → **chưa chấm bài tập**. Mỗi nguồn chỉ ghi một lần (`source_key` UNIQUE); chỉ xét buổi / bài tập trong 7 ngày gần nhất, nên event phát lại của dữ liệu cũ không sinh vi phạm.
- **Vì sao**: các nút Vào lớp / Bắt đầu / Kết thúc (PR #109) và nội dung buổi đã có sẵn dữ liệu; không ai phải đi soát từng buổi.
- **Người dùng được gì**: vi phạm hiện ngay trong "Vi phạm của tôi" kèm mô tả ("Bắt đầu muộn 22 phút (buổi 03/12/2026)").

### 13.3 Ghi tay

- **Là gì**: Giáo vụ hoặc Admin ghi vi phạm (`POST /tutors/{id}/violations`) ở trang "Quản lý vi phạm" (chọn gia sư) hoặc ở "Xem thông tin" của gia sư: loại (thái độ / đạo đức, bỏ lớp, nghỉ việc, tự ý nghỉ dạy, hoặc một loại tự phát hiện khi gia sư không bấm nút), ngày, mô tả. Lần và mức phạt do hệ thống tính.
- **Vì sao**: các vi phạm nặng chỉ con người thấy được.
- **Người dùng được gì**: một form, không phải nhớ bảng mức phạt.

### 13.4 Giải trình và quyết định của Admin

- **Là gì**: gia sư gửi giải trình một lần trong 3 ngày (`POST /tutors/me/violations/{id}/explanation`) → Chờ duyệt. Chỉ **Admin** xét (`POST /tutors/violations/{id}/decision`): chấp nhận → không phạt, không tính lần; không chấp nhận (bắt buộc ghi chú) → phạt. Job mỗi giờ: quá 3 ngày không giải trình → **Tự động trừ**. Giáo vụ thử xét → 403.
- **Vì sao**: gia sư có quyền trình bày; trung tâm cần một người quyết định cuối cùng.
- **Người dùng được gì**: gia sư thấy hạn giải trình và ý kiến của Admin; Admin có nút "Xét giải trình" ngay trên bảng.

### 13.5 Trừ tiền phạt vào công tháng đó

- **Là gì**: khi một vi phạm có tiền phạt bị không chấp nhận hoặc tự động trừ, tutor-service phát `TutorPenaltyApplied`; billing-service ghi một dòng `PENALTY` âm (mỗi vi phạm một lần) vào công của **tháng xảy ra vi phạm**. Dòng phạt không chờ gia đình xác nhận; kỳ chi trả tiếp theo trừ nó; hủy kỳ thì dòng phạt quay lại như công. Tiền phạt nhiều hơn tiền công thì gia sư bị giữ lại "không có gì để trả" tới kỳ sau. Trang "Công dạy" của gia sư hiện "Tiền phạt vi phạm: <loại>, lần <n>"; trang Trả công theo lớp không tính tiền phạt vào chi phí lớp mà ghi dòng tổng riêng.
- **Vì sao**: tiền phạt phải đi đúng tháng, không bao giờ trừ hai lần.
- **Người dùng được gì**: gia sư và Admin thấy rõ tiền công trước và sau khi trừ.

### 13.6 Cảnh báo cho thôi việc, chuyển lớp

- **Là gì**: vi phạm nhẹ lần 4, nghỉ không phép lần 3 hoặc một vi phạm nặng khác hiện **Cảnh báo cho thôi việc** ở đầu trang "Quản lý vi phạm" (và nhắc ở "Xem thông tin"). Admin bấm **Xem xét**: danh sách lớp đang mở của gia sư, mỗi lớp chọn gia sư mới và **Chuyển lớp** (`POST /classes/{id}/transfer`, chỉ Admin, gia sư mới phải `VERIFIED`; `ClassTutorChanged` chuyển lịch tuần còn mở, các buổi chưa dạy và lớp học trực tuyến); khi hết lớp mở: **Vô hiệu hóa và cho thôi việc** (vô hiệu hóa tài khoản như BR-CL-08, rồi hồ sơ `SUSPENDED` và mọi cảnh báo của gia sư đóng) hoặc **Giữ lại** kèm ghi chú.
- **Vì sao**: cho thôi việc là quyết định của con người; học sinh không được bỏ dở.
- **Người dùng được gì**: một hộp thoại làm trọn quy trình, không bỏ sót lớp nào.

### 13.7 Đơn giá riêng chỉ cho đúng gia sư (sửa sau rà soát S2)

- **Là gì**: billing-service giữ gia sư của từng buổi (`session_times.tutor_id`, từ `SessionChanged`) và trả công cho đúng gia sư dạy buổi đó. Đơn giá riêng của lớp (`class_pay_overrides`, có `tutorId`) chỉ áp dụng khi buổi do chính gia sư được đặt giá dạy; sau khi lớp chuyển sang gia sư khác, gia sư mới nhận đơn giá cấp độ của mình. Có test billing.
- **Vì sao**: đơn giá thương lượng với một gia sư không được tự chuyển sang người khác.
- **Người dùng được gì**: tiền công đúng người, đúng giá sau khi chuyển lớp.

### 13.8 Trang "Vi phạm của tôi" và "Quản lý vi phạm"

- **Là gì**: `/tutor/violations`: từng vi phạm (loại, lần, mức độ, trạng thái, mô tả, mức phạt / hình thức), tổng tiền phạt đã trừ, form giải trình khi còn hạn. `/admin/violations` (Admin và Giáo vụ): cảnh báo ở trên; bộ lọc Mức độ, Trạng thái bên trái và ô tìm kiếm ở server (300 ms) bên phải, ngoài bảng; cột Mã GS, Họ và tên, SĐT, Email, Loại, Mức độ, Lần, Mức phạt / hình thức, Lý do gia sư trình bày, Trạng thái.
- **Vì sao**: owner brief 2026-12-01.
- **Người dùng được gì**: mọi việc về vi phạm ở hai trang.

### 13.9 Dữ liệu mẫu

- **Là gì**: `scripts/seed-demo.mjs` cho Giáo vụ ghi "Bắt đầu muộn" của cô Hạnh (cô đã giải trình, chờ Admin) và "Tự ý nghỉ dạy" của thầy Dũng (chờ giải trình); docs/09 mục 4.3–4.5 có kịch bản demo.
- **Vì sao**: buổi demo cần thấy cả hai trạng thái.
- **Người dùng được gì**: làm theo docs/09 là thấy đủ tính năng S4.

## 14. S5: các tính năng đã làm

### 14.1 Hàng chờ lên cấp tự xét điều kiện

- **Là gì**: `upRankEligibility` (hàm thuần trong `@tms/contracts`, có test đơn vị) tính bốn điều kiện của mục 6 cho từng gia sư đã nhận, đang `VERIFIED`, cấp `C` / `TC`, trong khoảng từ lần đổi cấp gần nhất (`rank_changed_at`, hoặc ngày nhận): **thâm niên** (số tháng tròn theo lịch Việt Nam / 3 hoặc 4), **đánh giá** (trung bình và số đánh giá đã duyệt, cần ≥ 4,5 và ≥ 5), **vi phạm** (`blocksUpRank`: mọi vi phạm trừ được chấp nhận giải trình và lần nghỉ có phép miễn phí), **trách nhiệm** (buổi đã kết thúc quá 24 giờ, không hủy / dời: chưa `COMPLETED` = chưa điểm danh, chưa có `notesAt` = chưa ghi nội dung; vi phạm "chưa chấm bài tập" = bài tập chấm trễ). tutor-service gom dữ liệu từ các bản sao nó đã có (`tutor_sessions`, `session_checks`, `tutor_ratings`, `tutor_violations`), không gọi service khác. API: `GET /tutors/up-rank` (người đủ điều kiện trước, tìm ở server), `GET /tutors/{id}/up-rank`, chỉ Admin.
- **Vì sao**: owner brief 2026-12-01: lên cấp tự xét, Admin duyệt; con số phải giống nhau với mọi gia sư.
- **Người dùng được gì**: Admin không phải tự đếm tháng, sao hay vi phạm; thấy ngay ai đủ điều kiện và người chưa đủ còn thiếu gì.

### 14.2 Trang "Duyệt Up Rank"

- **Là gì**: `/admin/uprank` (menu Trung tâm, chỉ Admin; Giáo vụ không có vì đây là tiền công). Bộ lọc "Đủ điều kiện / Chưa đủ điều kiện / Tất cả" bên trái, ô tìm kiếm (mã GS, tên, SĐT, email; 300 ms, ở server) bên phải ngoài danh sách. Mỗi gia sư một thẻ: Mã GS, Họ và tên, Cấp độ hiện tại → đề xuất và mã mới, SĐT, Email, bốn điều kiện (Đạt / Chưa đạt kèm số: "Số tháng dạy 4/3", "Vi phạm 0", điểm trung bình, buổi còn thiếu), danh sách nhận xét của phụ huynh / học sinh (sao, tháng, nhận xét hoặc "Chỉ chấm sao"); nút **Xem thông tin** và **Duyệt Up Rank** (chỉ bật khi đủ điều kiện). Duyệt = `POST /tutors/{id}/up-rank`: xét lại điều kiện ngay lúc đó (409 `NOT_ELIGIBLE`), lên một cấp như "Lên rank" (chỉ đổi tiền tố mã, lịch sử mã ghi lý do "Duyệt Up Rank", `TutorRankChanged` → billing trả đơn giá mới từ tháng sau, lớp có đơn giá riêng giữ nguyên). Cấp đã đổi trong lúc đó → 409 `RANK_CHANGED`, nên hai lần duyệt cùng lúc chỉ lên một cấp. Trang "Xem thông tin" của gia sư có thêm mục **Điều kiện lên cấp** (Admin).
- **Vì sao**: owner brief 2026-12-01 (các cột và hai nút).
- **Người dùng được gì**: một màn duyệt lên cấp, đủ dữ liệu để quyết định, không lên nhầm hai cấp.

### 14.3 Đánh giá chỉ chấm sao (hoàn tất)

- **Là gì**: S3 đã cho bỏ trống nhận xét (mục 12.5); S5 thêm: màn "Duyệt đánh giá" ghi "Chỉ chấm sao, không có nhận xét." thay vì để trống, danh sách nhận xét ở "Duyệt Up Rank" ghi "Chỉ chấm sao". Đánh giá chỉ chấm sao vẫn tính vào điểm trung bình và số đánh giá của điều kiện lên cấp.
- **Vì sao**: nhiều phụ huynh chỉ chấm sao; người duyệt cần biết đó là cố ý, không phải lỗi.
- **Người dùng được gì**: chấm 5 sao một chạm vẫn giúp gia sư lên cấp.

### 14.4 Sửa sau rà soát S4

- **Là gì**: (a) billing-service nhận `ClassTutorChanged`: dòng `fee_policies` đang áp dụng và các dòng sau ghi gia sư mới, nên dòng học phí lập từ nay mang gia sư mới (tháng trước giữ gia sư cũ); (b) `SessionChanged` tới sau khi buổi đã có dòng công `WORK` chưa chi: dòng công chuyển sang gia sư của buổi và tính lại theo đơn giá của người đó (đơn giá riêng của lớp chỉ cho đúng gia sư được đặt giá); (c) `GET /tutors/violations` có cả `q` và `tutorId` thì chỉ trả vi phạm của gia sư đó **khi** tìm kiếm khớp với họ (trước đây bỏ qua `q`). Có test billing và tutor-service.
- **Vì sao**: rà soát S4 chỉ ra ba chỗ này.
- **Người dùng được gì**: hóa đơn và tiền công đúng gia sư sau khi chuyển lớp; ô tìm kiếm ở "Xem thông tin" lọc đúng.

### 14.5 Dữ liệu mẫu

- **Là gì**: bước cuối của `scripts/seed-demo.mjs` cho cô Lan (`gv.lan@tms.demo`) đủ điều kiện `C → TC`: lùi ngày nhận 4 tháng và thêm 5 đánh giá 5 sao đã duyệt (một đánh giá chỉ chấm sao). API không cho lùi ngày nhận hay tạo đánh giá của nhiều tháng trước, nên bước này ghi thẳng vào database tutor-service bằng `docker exec <container> psql` (`DEMO_PG_CONTAINER`, mặc định `tms-local-postgres-1`; `DEMO_TUTOR_DB`, mặc định `tutor_db`); không có Docker thì bỏ qua và in ghi chú. Chạy lại an toàn. Kịch bản demo ở docs/09 mục 4.5.
- **Vì sao**: buổi demo cần một gia sư đủ điều kiện ngay sau khi seed.
- **Người dùng được gì**: mở "Duyệt Up Rank" là có người để duyệt.

## 15. S6: nghiệp vụ học sinh ↔ phụ huynh

Chi tiết nghiệp vụ, quyết định A1–A3, Q1–Q11 và test case ở [docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md).

### 15.1 Gia sư không sửa học sinh và phụ huynh (A1)

- **Là gì**: `PATCH /students/{id}`, `POST` / `DELETE /students/{id}/parents`, `POST /parents`, `PATCH /parents/{id}` chỉ còn ADMIN, STAFF (gia sư → 403). Trang học sinh của gia sư không còn nút "Sửa thông tin". Gia sư vẫn thêm học sinh và đổi trạng thái học sinh theo BR-ST-09.
- **Vì sao**: liên lạc và người thanh toán của gia đình là của trung tâm (mục 8, S1); sửa ngày sinh hay phụ huynh chính đổi luôn ai trả tiền.
- **Người dùng được gì**: gia đình chỉ có một đầu mối sửa thông tin (Giáo vụ); không gia sư nào đổi nhầm người thanh toán.

### 15.2 Duyệt phụ huynh (Q1a)

- **Là gì**: bảng `parents` có `verification` (`PENDING` / `VERIFIED` / `REJECTED`), `reviewed_by`, `reviewed_at`, `rejection_reason` (migration `20261203000000_parent_verification`, mọi phụ huynh đang có thành `VERIFIED`). Phụ huynh tự khai ở `PUT /parents/me` bắt đầu `PENDING`; phụ huynh do trung tâm hoặc gia sư nhập là `VERIFIED`. Trang mới **"Duyệt phụ huynh"** (`/admin/parents`, menu Trung tâm của Admin và Giáo vụ): bộ lọc trạng thái bên trái, ô tìm kiếm (tên, SĐT, email, tên hoặc mã HS của con; 300 ms, ở server) bên phải; mỗi phụ huynh một thẻ có các con liên kết, nút **Xem thông tin**, **Duyệt**, **Từ chối** (lý do bắt buộc, phụ huynh thấy). API `GET /parents/verifications`, `POST /parents/{id}/review`. Khi phụ huynh chính là người thanh toán mà chưa `VERIFIED`, ghi danh lớp có thu phí → 422 `PARENT_NOT_VERIFIED` (BR-ST-12). Trang Gia đình của phụ huynh báo đang chờ duyệt / lý do từ chối; sửa thông tin sau khi bị từ chối thì quay lại hàng chờ.
- **Vì sao**: G1, học sinh dưới 18 có thể tự tạo tài khoản thứ hai làm "phụ huynh giả" để được ghi danh lớp có phí.
- **Người dùng được gì**: trung tâm biết chắc ai trả tiền trước khi phát hành hóa đơn ghi danh; dữ liệu cũ không bị chặn.

### 15.3 "Tôi tự thanh toán" (Q2b)

- **Là gì**: student-service tính `paidEnrollmentBlock` (`GUARDIAN_REQUIRED` / `PARENT_NOT_VERIFIED` / `PAYER_REQUIRED` / null) và gửi cho class-service trong `InternalStudentResponse` (trường mới, mặc định null nên service cũ không bị chặn). Học sinh từ 18 tuổi, người thanh toán còn là `PRIMARY_PARENT` mà chưa có phụ huynh → 422 `PAYER_REQUIRED`; trang Gia đình của em có thẻ "Người thanh toán học phí" với nút **Tôi tự thanh toán** (`POST /students/me/self-pay`, Change record `student.self-pay`, phát `StudentUpdated`). Đã có phụ huynh chính → 422 `ASK_THE_CENTRE`.
- **Vì sao**: G2, em tự đăng ký lúc 17 tuổi, sang 18 tuổi chưa liên kết phụ huynh thì hóa đơn không ai xem, không ai trả.
- **Người dùng được gì**: người học đã trưởng thành tự quyết định trả học phí, không có hóa đơn "mồ côi".

### 15.4 Đăng ký học sinh hỏi mã của phụ huynh trước (Q3)

- **Là gì**: `/register` → "Tôi là học sinh" → câu hỏi **"Bạn có mã mời từ phụ huynh?"**. "Có" → tạo tài khoản học sinh không kèm hồ sơ, vào trang Gia đình để nhập mã; "Chưa có" → khai họ tên, ngày sinh như cũ.
- **Vì sao**: G3, con tự đăng ký trước rồi mới nhập mã thì có hai hồ sơ cho cùng một em.
- **Người dùng được gì**: con nhận đúng hồ sơ phụ huynh đã tạo, giữ lịch sử học và học phí.

### 15.5 Phụ huynh chính mời phụ huynh thứ hai (Q4)

- **Là gì**: `POST /family/codes` nhận `direction: STUDENT_INVITES_GUARDIAN` từ **phụ huynh chính**; người nhập mã luôn thành phụ huynh phụ (`inspect` trả `asSecondary: true`); phụ huynh phụ tạo loại mã này → 403 `PRIMARY_PARENT_ONLY`. Trang Gia đình của phụ huynh chính có mục "Mời phụ huynh thứ hai" dưới mỗi con.
- **Vì sao**: G4, con nhỏ chưa có tài khoản thì trước đây chỉ Giáo vụ thêm được bố / mẹ còn lại.
- **Người dùng được gì**: cả bố và mẹ cùng theo dõi lịch, điểm của con mà không phải nhờ trung tâm.

### 15.6 Đồng ý đề xuất khi lớp đã rời catalog (Q10a)

- **Là gì**: `POST /proposals/{id}/approve` kiểm tra lại lớp còn trong catalog (422 `CLASS_NOT_LISTED`) và gia sư còn `VERIFIED` (422 `TUTOR_NOT_LISTED`); đề xuất vẫn chờ để phụ huynh từ chối.
- **Vì sao**: G6, trước đây đồng ý vẫn sinh yêu cầu học cho lớp đã đóng.
- **Người dùng được gì**: phụ huynh được báo ngay "lớp không còn nhận học sinh mới"; Giáo vụ không nhận yêu cầu vô nghĩa.

### 15.7 Dữ liệu mẫu

- **Là gì**: `scripts/seed-demo.mjs` cho tài khoản Giáo vụ của seed duyệt từng phụ huynh tự đăng ký (`POST /parents/{id}/review`) ngay sau khi phụ huynh khai thông tin, trước khi ghi danh lớp có phí. Chạy lại an toàn (đã duyệt thì bỏ qua).
- **Vì sao**: ghi danh có phí của seed cần phụ huynh đã duyệt.
- **Người dùng được gì**: seed vẫn chạy như cũ; hàng chờ "Duyệt phụ huynh" của demo trống cho tới khi có phụ huynh mới đăng ký.

## 16. S7: tài liệu và sơ đồ của hệ thống mới

### 16.1 Vẽ lại toàn bộ sơ đồ PlantUML

- **Là gì**: mọi sơ đồ trong `docs/diagrams` được viết lại theo code trên `main` sau S1–S6, nhãn tiếng Việt, gọi người dạy là "gia sư": use-case tách ba sơ đồ (khách và gia đình; gia sư; Giáo vụ, Admin và job định kỳ), kiến trúc 8 business service sau gateway kèm hạ tầng dùng chung, ERD gồm một sơ đồ tổng quan mọi database và sáu sơ đồ cột chính theo service (có `tutor_violations`, `recruitments`, `tutor_code_history`, `rank_rates`, `class_pay_overrides`, `session_times`, `parents.verification`...), activity một buổi học (Vào lớp / Bắt đầu / Kết thúc, điểm danh, nội dung buổi, xác nhận, học phí và tiền công theo giờ), lịch và hủy buổi (nghỉ có xin phép / hủy muộn), sequence đăng nhập, ghi danh (Saga, chặn người thanh toán, đơn giá riêng), Outbox (billing và tutor-service tự phát hiện vi phạm), và mười sơ đồ state (thêm Duyệt phụ huynh, hồ sơ gia sư + tuyển dụng, vi phạm, yêu cầu học, kỳ chi trả).
- **Vì sao**: các sơ đồ cũ vẽ mô hình một gia sư độc lập trước khi có trung tâm, chưa có tutor-service, academic-service, audit-service, cấp độ, vi phạm.
- **Người dùng được gì**: người đọc (giảng viên, thành viên nhóm, người tiếp quản) thấy đúng hệ thống đang chạy, mỗi luồng một ảnh trong `docs/diagrams/out`.

### 16.2 Năm sơ đồ luồng mới

- **Là gì**: `10-activity-tuyen-dung` (CV → email mời phỏng vấn + dạy thử → hai kết quả → nhận với mã `GS.C` hoặc từ chối), `11-activity-vi-pham` (tự phát hiện, ghi tay, giải trình, trừ lương tháng đó, cho thôi việc và chuyển lớp), `12-activity-len-rank` (bốn điều kiện, Duyệt Up Rank, đơn giá mới từ tháng sau), `13-activity-tra-cong` (đơn giá giờ, trang trả công theo lớp, kỳ chi trả), `14-activity-gia-dinh` (đăng ký học sinh, mã gia đình, Duyệt phụ huynh, `GUARDIAN_REQUIRED` / `PARENT_NOT_VERIFIED` / `PAYER_REQUIRED`, "Tôi tự thanh toán").
- **Vì sao**: đây là các luồng mới của S1–S6, trước chỉ có chữ trong tài liệu này.
- **Người dùng được gì**: mỗi quy tắc trong mục 1–8 có một hình đi từng bước, có làn (swimlane) cho từng người và từng service.

### 16.3 Mũi tên thẳng

- **Là gì**: activity và sequence luôn vẽ mũi tên thẳng. Use-case, kiến trúc, ERD và state dùng bố cục `smetana` (máy không có Graphviz), mọi file đặt `skinparam linetype polyline` vì smetana không vẽ được `ortho`; bố cục được sắp để ít đường nối: mỗi tác nhân tối đa 5 use case, kiến trúc nối theo nhóm (gateway → nhóm service → hạ tầng), ERD tách theo service.
- **Vì sao**: chủ dự án yêu cầu mũi tên thẳng, luồng rõ từ trên xuống hoặc trái sang phải.
- **Người dùng được gì**: sơ đồ đọc được khi in và khi chiếu.

### 16.4 Tài liệu khớp hệ thống mới

- **Là gì**: [docs/README](README.md) có mục lục đủ 01–11 và danh sách mọi sơ đồ kèm tên ảnh; docs/01 có bối cảnh trung tâm, ma trận quyền mới (tuyển dụng, vi phạm, Up Rank, Duyệt phụ huynh; gia sư không sửa học sinh, không xem doanh thu), mục 3.6b về gia sư và luồng chính cập nhật; docs/07 §6 và docs/08 C3, C10 ghi rõ tiền công theo giờ đã thay mức công theo buổi; docs/10 §5 có các trang mới theo vai trò.
- **Vì sao**: các chỗ đó còn mô tả hệ thống trước S1–S6.
- **Người dùng được gì**: tài liệu và sơ đồ nói cùng một điều với app.
