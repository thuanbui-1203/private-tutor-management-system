# 01. Nghiệp vụ hệ thống

> Hệ thống quản lý trung tâm gia sư TimGiaSu (Tutor Management System – TMS).
> Sơ đồ liên quan: [use-case](diagrams/01-usecase.puml), [activity](diagrams/04-activity-attendance-billing.puml), [state](diagrams/09-state-lifecycle.puml), tuyển dụng / vi phạm / lên cấp / trả công / gia đình ([10](diagrams/10-activity-tuyen-dung.puml)–[14](diagrams/14-activity-gia-dinh.puml)); danh sách ở [docs/README](README.md).

## 1. Bối cảnh

| Mục | Mô tả |
|---|---|
| Đối tượng dùng | Một trung tâm gia sư ([ADR-0001](adr/0001-single-tenant-deployment.md), [docs/08](08-trung-tam-spec.md)): Admin (chủ trung tâm), Giáo vụ, gia sư được trung tâm tuyển, học sinh và phụ huynh là khách hàng của trung tâm |
| Quy mô | Vài chục gia sư, mỗi gia sư khoảng 10–100 học sinh; lớp 1-1 hoặc lớp nhóm 2–8 em |
| Vấn đề | Lịch chồng chéo, quên buổi dạy bù, tính học phí theo buổi dễ sai, khó báo tiến độ cho phụ huynh |
| Mục tiêu | Một nơi duy nhất quản lý học sinh, lịch, điểm danh, điểm số, học phí; tự động nhắc lịch và nhắc phí |

## 2. Tác nhân và phân quyền

| Vai trò | Mô tả | Phạm vi dữ liệu được xem |
|---|---|---|
| `ADMIN` | Chủ trung tâm | Toàn bộ dữ liệu, báo cáo doanh thu, quản lý gia sư |
| `STAFF` | Giáo vụ ([docs/08 C2](08-trung-tam-spec.md)) | Vận hành trung tâm trên dữ liệu của mọi gia sư: duyệt hồ sơ gia sư, học sinh, lớp, lịch, điểm danh, hóa đơn, ghi nhận thanh toán. **Không** chi lương, không xem số tài khoản ngân hàng đầy đủ, không xem nhật ký, không xem doanh thu, không phân quyền. Chỉ Admin cấp / thu hồi (BR-AU-03) |
| `TUTOR` | Gia sư | Lớp, lịch do mình dạy (`tutor_id = mình`); học sinh mình dạy hoặc đã dạy (suy ra từ ghi danh vào lớp của mình) hoặc mình vừa thêm (chỉ đổi trạng thái và ghi danh khi không có gia sư khác đang dạy em và mình đang dạy hoặc đã thêm em; **không** sửa thông tin học sinh, phụ huynh hay liên hệ phụ huynh, BR-ST-09); tiền công của mình (`/tutor/pay`); **không** xem hóa đơn, thanh toán, công nợ hay doanh thu học phí của gia đình (học phí là của trung tâm, [docs/08 C10](08-trung-tam-spec.md), BR-BI-10); lý do xin nghỉ / phản ánh của học sinh trong buổi của lớp mình. Học sinh thuộc trung tâm, không thuộc riêng gia sư nào ([docs/08 C9](08-trung-tam-spec.md)) |
| `PARENT` | Phụ huynh | Chỉ dữ liệu của con mình (bảng `student_parents`); chỉ phụ huynh chính xem học phí |
| `STUDENT` | Học sinh | Chỉ dữ liệu của bản thân; xem học phí khi là người thanh toán (Payer) của chính mình, hoặc **dưới 18 tuổi** (chỉ đọc hóa đơn của mình, phụ huynh chính vẫn là Payer, [docs/10](10-giao-dien.md)) |
| `SYSTEM` | Tác vụ định kỳ (cron) | Chốt hóa đơn, nhắc lịch, đánh dấu quá hạn, tự phát hiện vi phạm và tự động trừ khi quá hạn giải trình, tự xác nhận buổi sau 48 giờ |

**Ma trận quyền (rút gọn):**

| Chức năng | ADMIN | STAFF | TUTOR | PARENT | STUDENT |
|---|:-:|:-:|:-:|:-:|:-:|
| Quản lý gia sư (vô hiệu hóa), phân quyền | ✔ | | | | |
| Duyệt hồ sơ gia sư (minh chứng, môn) | ✔ | ✔ | | | |
| Tuyển dụng: vòng CV, email mời, kết quả, nhận / từ chối ([docs/11 §4](11-rank-vi-pham-spec.md)) | ✔ | | | | |
| Ghi vi phạm bằng tay / xét giải trình, cho thôi việc ([docs/11 §5](11-rank-vi-pham-spec.md)) | ✔ / ✔ | ✔ / | | | |
| Giải trình vi phạm của mình | | | ✔ | | |
| Lên rank, Duyệt Up Rank, đơn giá riêng của lớp ([docs/11 §1, §6](11-rank-vi-pham-spec.md)) | ✔ | | | | |
| Duyệt phụ huynh ([docs/11 §15.2](11-rank-vi-pham-spec.md)) | ✔ | ✔ | | | |
| Thêm học sinh | ✔ | ✔ | ✔ | ✔ (con) | |
| Sửa học sinh, phụ huynh, liên kết phụ huynh (S6) | ✔ | ✔ | | | |
| Tạo lớp, ghi danh | ✔ | ✔ | ✔ | | |
| Thiết lập lịch, hủy / dạy bù | ✔ | ✔ | ✔ | | |
| Điểm danh, nhập điểm, nhận xét | | ✔ (xem, sửa) | ✔ | | |
| Xem lịch, điểm, nhận xét | ✔ | ✔ | ✔ | ✔ (con) | ✔ (bản thân) |
| Xem hóa đơn, thanh toán | ✔ | ✔ | | ✔ (con, phụ huynh chính) | ✔ (Payer; dưới 18 chỉ đọc) |
| Gửi hóa đơn qua email | ✔ | ✔ | | ✔ (phụ huynh chính) | ✔ (Payer) |
| Bảng học phí niêm yết: xem / sửa | ✔ / ✔ | ✔ / | ✔ / | ✔ / | ✔ / |
| Ghi nhận thanh toán | ✔ | ✔ | | | |
| Báo cáo doanh thu | ✔ | | | | |
| Chi trả công gia sư (trả công theo lớp, kỳ chi trả), số tài khoản ngân hàng, nhật ký | ✔ | | | | |
| Xem tiền công (theo giờ, tiền phạt) của mình | | | ✔ | | |

Ma trận đầy đủ theo endpoint: [docs/02 §2b](02-cac-service.md).

## 3. Các module nghiệp vụ

### 3.1. Tài khoản (Identity)

- Gia sư tự đăng ký hoặc được Admin mời qua email.
- Giáo vụ (`STAFF`) không tự đăng ký được: người đó đăng nhập như mọi người, rồi Admin đổi vai trò sang `STAFF` ở màn "Người dùng" (BR-AU-03).
- Giáo vụ và Admin vào app là thấy **bảng điều khiển trung tâm** ([docs/08 P7](08-trung-tam-spec.md)): yêu cầu học chờ ghép gia sư, buổi học thử sắp tới, phản ánh đang mở, hóa đơn quá hạn, hồ sơ gia sư và đánh giá chờ duyệt, mỗi mục có số lượng và đường dẫn tới màn xử lý (BR-AU-04).
- Tài khoản phụ huynh và học sinh do gia sư **mời**: hệ thống gửi link kích hoạt, người nhận tự đặt mật khẩu.
- Học sinh và phụ huynh cũng **tự tạo tài khoản** được ([docs/08 §3.1](08-trung-tam-spec.md)). Học sinh khai họ tên và ngày sinh khi đăng ký thì có ngay hồ sơ học sinh của trung tâm; gia đình liên kết với nhau bằng mã liên kết gia đình (BR-ST-10), không bao giờ tự gắn theo email.
- Đăng nhập bằng email + mật khẩu qua **Firebase Authentication** (giai đoạn sau có thể thêm Google) ([ADR-0004](adr/0004-firebase-authentication.md)).
- Firebase lưu mật khẩu, cấp ID token (hiệu lực 1 giờ, SDK tự làm mới), xử lý quên mật khẩu và chặn đăng nhập sai liên tục (thay cho quy tắc tự khóa 15 phút trước đây).
- Identity Service vẫn quản lý vai trò (lưu thành custom claim trên tài khoản Firebase), lời mời và việc vô hiệu hóa gia sư. Mỗi lần đổi vai trò hoặc vô hiệu hóa, Identity thu hồi phiên đăng nhập để thay đổi có hiệu lực ngay.

### 3.2. Học sinh (Student)

- Hồ sơ gồm họ tên, ngày sinh, trường, khối lớp, ghi chú (điểm yếu, mục tiêu), phụ huynh liên kết.
- Một phụ huynh có thể có nhiều con; mỗi học sinh có tối đa 1 phụ huynh chính.
- Phụ huynh tự thêm hồ sơ con được; con chưa có tài khoản thì phụ huynh dùng chế độ **"Xem như con"** để làm thay ở các màn học tập, mọi thao tác ghi `actedBy` là phụ huynh.
- **Hồ sơ người học** (trường, khối, chương trình, học lực theo môn, mục tiêu, khu vực, hình thức, khung giờ rảnh) và **khảo sát đầu vào** theo môn (tự đánh giá, không chấm tự động): học sinh và phụ huynh sửa; gia sư đang dạy em chỉ xem; Giáo vụ, Admin xem và sửa ([docs/08 §3.2](08-trung-tam-spec.md)).
- Vòng đời học sinh: `ACTIVE → PAUSED → ACTIVE`, `ACTIVE → GRADUATED`, `ACTIVE/PAUSED → DROPPED`.
- **Quy tắc:**
  - BR-ST-01: không được xóa hẳn học sinh còn hóa đơn `ISSUED` hoặc `OVERDUE`.
  - BR-ST-02: học sinh `PAUSED` quá 60 ngày thì hệ thống tự chuyển sang `DROPPED`.
  - BR-ST-03: khi học sinh chuyển `PAUSED`, mọi ghi danh của em cũng chuyển `PAUSED` và không sinh phí.

### 3.3. Lớp học và ghi danh (Class)

- Lớp có các thuộc tính: tên, môn, loại (`ONE_ON_ONE` / `GROUP`), sĩ số tối đa, chính sách học phí.
- Hai chính sách học phí:
  - `PER_SESSION` – tính theo buổi thực học (ví dụ 200.000đ/buổi).
  - `MONTHLY` – trọn gói tháng (ví dụ 1.500.000đ/tháng), không phụ thuộc số buổi.
- **Quy tắc:**
  - BR-CL-01: lớp `ONE_ON_ONE` chỉ có đúng 1 học sinh `ACTIVE`.
  - BR-CL-02: lớp `GROUP` không vượt `max_students`.
  - BR-CL-03: một học sinh không được ghi danh 2 lần vào cùng một lớp (`UNIQUE(class_id, student_id)`).
  - BR-CL-04: đổi học phí chỉ áp dụng từ kỳ hóa đơn **tiếp theo**, không sửa hóa đơn đã phát hành.
  - BR-CL-05: đóng lớp thì toàn bộ ghi danh chuyển `WITHDRAWN` và các buổi tương lai bị hủy.
- **Tìm kiếm công khai và bảng học phí** ([docs/10](10-giao-dien.md)): catalog lớp, danh bạ gia sư và bảng học phí niêm yết xem được cả khi **chưa đăng nhập** (khách, chỉ trường công khai, giới hạn theo IP); danh bạ gia sư hiện "Học phí dự kiến" từ bảng giá niêm yết do Admin đặt (BR-CL-12) và lọc theo khoảng giá, phường/xã; catalog và danh bạ so khung giờ rảnh của học sinh để hiện "Khớp x/y khung giờ" và sắp xếp theo mức khớp.
- **Tìm kiếm** ([docs/08 §4.1](08-trung-tam-spec.md)): học sinh, phụ huynh (và mọi người đã đăng nhập) xem **catalog lớp đang tuyển sinh** (lớp mở, gia sư đã xác minh, còn chỗ; lọc theo môn, khối, khu vực, online / trực tiếp, thứ và giờ, học phí niêm yết) và **danh bạ gia sư** đã xác minh (hồ sơ công khai, lịch trống thực tế, thống kê; BR-TU-07). Cả hai chia trang, mỗi trang 20 (tối đa 50), có tổng số kết quả; bộ lọc áp dụng trên toàn bộ dữ liệu trước khi chia trang (P8). Học sinh, phụ huynh lưu **yêu thích** (lớp, gia sư). Học sinh dưới 18 tuổi **gửi đề xuất cho phụ huynh**; phụ huynh chính đồng ý thì tạo **yêu cầu học** (`LearningRequest`, `SUBMITTED`) cho trung tâm, không đồng ý thì ghi lý do (BR-CL-09).
- **Yêu cầu học, ghép gia sư, học thử** ([docs/08 §4.2](08-trung-tam-spec.md)): phụ huynh chính (hoặc học sinh từ 18 tuổi, hoặc Giáo vụ thay gia đình) gửi phiếu yêu cầu học kèm khảo sát đầu vào; Giáo vụ nhận xử lý, gửi 1–3 gia sư (Admin có thể đặt đơn giá công riêng theo giờ, mặc định theo cấp độ của gia sư, docs/11 §1); gia đình chọn một; Giáo vụ xếp **học thử miễn phí** (lớp `TRIAL`, tối đa 2 buổi); gia sư nộp đánh giá đầu vào và lộ trình, gia đình chấm mức phù hợp; rồi Giáo vụ **ghi danh chính thức** theo luồng ghi danh thường hoặc **đổi gia sư** trên cùng yêu cầu (BR-CL-10, BR-CL-11).

### 3.4. Lịch học và điểm danh (Schedule & Attendance)

- Gia sư khai báo lịch lặp (ví dụ thứ 2 và thứ 5, 19:00–20:30, từ 01/09 đến 31/12). Hệ thống sinh sẵn các buổi học, mỗi lần tối đa 3 tháng.
- Vòng đời buổi học: `SCHEDULED → IN_PROGRESS → COMPLETED`, hoặc `CANCELLED`, `RESCHEDULED`, `MISSED`.
- Bốn trạng thái điểm danh:

| Trạng thái | Ý nghĩa | Tính phí (PER_SESSION) |
|---|---|:-:|
| `PRESENT` | Có mặt | ✔ |
| `LATE` | Đi trễ | ✔ |
| `EXCUSED` | Vắng có phép (báo trước ≥ 24h) | ✘ |
| `ABSENT` | Vắng không phép, hoặc báo nghỉ dưới 24h (docs/08 C4) | ✔ (cấu hình được) |

- **Xin nghỉ và xác nhận buổi** (docs/08 §5.2, P6): học sinh / phụ huynh gửi **đơn xin nghỉ** trước giờ học; điểm danh của em đi theo đơn (BR-SC-11). Sau buổi, khi gia sư đã điểm danh và ghi nội dung buổi, học sinh từ 18 tuổi hoặc phụ huynh chính **xác nhận** hoặc **phản ánh** trong 48 giờ, kèm đánh giá gia sư nếu muốn; Giáo vụ xử lý phản ánh (BR-SC-12). Công của gia sư chỉ được chi khi buổi đã xác nhận xong (docs/02 §8).
- **Quy tắc:**
  - BR-SC-01: một gia sư không được có 2 buổi học trùng giờ (kiểm tra khi tạo lịch, dời buổi, dạy bù).
  - BR-SC-02: chỉ được điểm danh khi buổi đã bắt đầu và chưa đóng.
  - BR-SC-03: chỉ được sửa điểm danh trong vòng 48 giờ sau buổi học. Khi sửa, hệ thống phát `AttendanceCorrected` để Billing điều chỉnh phí.
  - BR-SC-04: gia sư hủy buổi thì không tính phí cho học sinh nào và gợi ý tạo buổi bù.
  - BR-SC-05: buổi bù liên kết với buổi gốc qua `makeup_of`, tính phí như một buổi bình thường (chỉ với lớp `PER_SESSION`; lớp `MONTHLY` không tính thêm).
  - BR-SC-06: quá 24h sau giờ kết thúc mà chưa điểm danh thì buổi chuyển `MISSED` và gia sư nhận nhắc nhở.

### 3.5. Học tập (Academic)

Đã cài đặt ở academic-service ([docs/08 §5.1](08-trung-tam-spec.md), P5; API ở [docs/02 §7](02-cac-service.md)):

- **Nội dung buổi:** gia sư ghi chủ đề, tóm tắt sau buổi, dặn dò cho từng buổi; link phòng học của lớp, có thể ghi đè từng buổi.
- **Tài liệu:** tệp (tối đa 5 MB) hoặc link https (Drive, YouTube...), gắn với lớp hoặc một buổi.
- **Bài tập:** tiêu đề, hướng dẫn, tệp đề, hạn nộp (`dueAt`), có nhận bài muộn hay không (`allowLate`), thang điểm (mặc định 10). Học sinh nộp văn bản và / hoặc tối đa 5 tệp (ảnh, PDF, Word / Excel / PowerPoint, âm thanh; mỗi tệp tối đa 5 MB). Phụ huynh nộp thay con được ("Xem như con"), bài ghi `actedBy`.
- **Trạng thái bài nộp:** `NOT_SUBMITTED` (chưa nộp), `SUBMITTED` (đúng hạn), `LATE` (sau hạn, chỉ khi bài nhận nộp muộn; không thì bị từ chối), `RETURNED` (gia sư trả lại để làm lại; nộp lại được kể cả sau hạn), `GRADED` (đã chấm, không nộp lại nữa). Gia sư chấm điểm, nhận xét, đính kèm tệp chữa; điểm quy về thang 10 trong event `GradeRecorded` và báo cáo.
- **Dòng thời gian, lịch, bảng điểm, trang chủ gia sư** ([docs/10](10-giao-dien.md)): học sinh và phụ huynh có một dòng thời gian gộp mọi hoạt động của các lớp của em (buổi đã học kèm điểm danh, nội dung buổi, tài liệu, bài tập, bài đã chấm, đơn xin nghỉ, xác nhận buổi), lọc theo lớp, đã xem / chưa xem theo từng tài khoản, có số chưa xem trên huy hiệu; lịch tháng (buổi học + hạn nộp); bảng điểm theo lớp kèm điểm trung bình. Gia sư có trang chủ một lần gọi: buổi hôm nay, bài chờ chấm, đơn xin nghỉ và phản ánh mới, thẻ lớp, công tháng này. Không có chat hay diễn đàn (BR-AC-04).
- **Tiến trình và báo cáo tháng:** tỷ lệ chuyên cần (có mặt + đi muộn trên số buổi đã điểm danh, lấy từ event điểm danh), tỷ lệ nộp đúng hạn (bài đã đến hạn trong tháng, tính theo lần nộp đầu), điểm thang 10 và xu hướng so với tháng trước, nội dung các buổi. Học sinh và phụ huynh xem trên trang, có thể in; chưa gửi email.
- BR-AC-01: chỉ được nhận xét buổi `COMPLETED` cho học sinh có mặt (`PRESENT` / `LATE`). (Đánh giá gia sư sau buổi: BR-TU-05. Tóm tắt sau buổi đầu tiên phát `SessionNotesRecorded`, mở khung xác nhận buổi BR-SC-12.)
- BR-AC-02: link phòng học chỉ nhận `https` trên `meet.google.com`, `zoom.us`, `*.zoom.us`. Chỉ người trong lớp và gia sư thấy link; học sinh / phụ huynh nhận link theo từng buổi, từ 15 phút trước giờ học đến hết buổi (trang lớp không trả link cho gia đình), và không nhận nữa khi em đã rút khỏi lớp. Bấm link **không** phải điểm danh.
- BR-AC-03: gia sư của lớp, Giáo vụ và Admin thấy cả lớp; chỉ gia sư của lớp và Admin ghi nội dung, giao bài, chấm. Học sinh và phụ huynh chỉ thấy phần của em (bài nộp, điểm của em; không thấy bài của bạn cùng lớp). Người ngoài lớp nhận 404. Học sinh đã rút khỏi lớp vẫn xem bài cũ của mình, không nộp bài mới, và không thấy gì đăng sau lúc rút (buổi học, nội dung buổi, tài liệu, bài tập, tệp; tiến trình cũng chỉ tính phần lúc còn trong lớp).

### 3.6. Học phí (Billing)

- Mỗi học sinh có **một hóa đơn cho mỗi tháng** (`UNIQUE(student_id, period)`). Hóa đơn gộp tất cả các lớp em học.
- Hóa đơn ở trạng thái `DRAFT` trong tháng, được cập nhật dần theo từng lần điểm danh.
- 00:00 ngày 1 hàng tháng: chốt hóa đơn tháng trước (`DRAFT → ISSUED`), hạn thanh toán là ngày 10.
- Cho phép thanh toán nhiều lần (`PARTIALLY_PAID`), bằng tiền mặt, chuyển khoản hoặc ví điện tử.
- **Quy tắc:**
  - BR-BI-01: mỗi cặp (buổi học, học sinh) chỉ sinh tối đa 1 khoản phí, tức là chống tính trùng.
  - BR-BI-02: hóa đơn có tổng bằng 0 sẽ tự `VOID` khi chốt.
  - BR-BI-03: quá hạn thì chuyển `OVERDUE` vào ngày hôm sau hạn thanh toán và gửi nhắc vào các ngày hạn + 1, + 5, + 10 (áp dụng cho cả hóa đơn tháng và hóa đơn ghi danh).
  - BR-BI-04: không sửa hóa đơn đã `ISSUED`; nếu sai thì `VOID` rồi phát hành hóa đơn thay thế. Hóa đơn tháng chỉ có tối đa 1 bản không `VOID` cho mỗi (học sinh, kỳ). Sửa điểm danh sau khi chốt hóa đơn tạo **dòng điều chỉnh (Adjustment)** trên hóa đơn kế tiếp, không sửa hóa đơn cũ ([ADR-0002](adr/0002-immutable-invoices-with-adjustments.md)).
  - BR-BI-05: lớp `MONTHLY` tạo 1 dòng phí cố định cho tháng, không đổi khi gia sư hủy buổi hay có buổi bù; học sinh vào hoặc rời giữa tháng thì tính theo tỉ lệ số buổi trong khoảng thời gian học. Nếu đã thu thừa thì chênh lệch được điều chỉnh ở hóa đơn kế tiếp, hệ thống không hoàn tiền.
  - BR-BI-06: lớp `MONTHLY` khi ghi danh sẽ phát hành ngay **hóa đơn ghi danh** (phí tháng đầu theo tỉ lệ, hạn 7 ngày). Hóa đơn tháng sau đó không lặp lại dòng phí này. Lớp `PER_SESSION` không có hóa đơn ghi danh.
  - BR-BI-07: khoản thanh toán không được vượt số còn nợ của hóa đơn; thanh toán không sửa / xóa, ghi sai thì tạo bút toán đảo (Reversal). Trạng thái hóa đơn luôn được suy ra từ các khoản thanh toán.
  - BR-BI-08: phí `ABSENT` cấu hình theo từng lớp (mặc định có tính phí), thay cho biến môi trường toàn cục.
  - BR-BI-09: học sinh `DROPPED` vẫn bị tính các buổi đã học; hóa đơn nháp vẫn được chốt bình thường.
  - BR-BI-10 (docs/08 C10, P8): học phí **luôn** về tài khoản trung tâm. Mã VietQR của mọi hóa đơn dùng `BILLING_BANK_*` dù `PAYOUT_MODE` bật hay không; chưa cấu hình → 503. Tài khoản ngân hàng của gia sư chỉ dùng để trung tâm trả công (payout), không bao giờ nhận học phí. Hóa đơn, thanh toán, công nợ chỉ Giáo vụ / Admin và người thanh toán của học sinh xem; doanh thu chỉ Admin; gia sư → 403.

### 3.6b. Gia sư: tuyển dụng, cấp độ, tiền công, vi phạm (tutor-service, billing-service)

Chi tiết và lý do ở [docs/11](11-rank-vi-pham-spec.md); sơ đồ [10](diagrams/10-activity-tuyen-dung.puml)–[13](diagrams/13-activity-tra-cong.puml).

- **Tuyển dụng:** ứng viên gửi hồ sơ + CV + minh chứng → Admin duyệt vòng CV → **một** email mời phỏng vấn và dạy thử → Admin ghi hai kết quả (Đạt / Không đạt) → nhận (cấp `C`, mã `GS.C.<YY><XXX>`) hoặc từ chối (email lý do). Gia sư đã nhận có menu "Nội quy & Quy định" và "Vi phạm của tôi".
- **Cấp độ và tiền công:** `C` 50.000, `TC` 70.000, `TT` 85.000 VND/giờ; tiền công một buổi = đơn giá × số giờ **theo lịch**. Đơn giá mới áp dụng từ tháng sau; đơn giá riêng Admin đặt ở "Đề xuất gia sư" chỉ cho lớp đó và đúng gia sư đó. Buổi học thử trả cấp độ × giờ, ghi "Phí học thử". Cấp độ không bao giờ giảm.
- **Mã định danh:** gia sư `GS.<C|TC|TT>.<YY><XXX>` (lên cấp chỉ đổi tiền tố), học sinh `HS.<YY><XXX>`; UNIQUE trong database, có lịch sử mã.
- **Vi phạm:** tự phát hiện (bắt đầu muộn từ 15 phút, kết thúc sớm, thiếu nội dung buổi sau 24 giờ, bài tập chưa chấm 7 ngày sau hạn, hủy dưới 3 giờ) hoặc ghi tay (thái độ, bỏ lớp, nghỉ việc, tự ý nghỉ dạy); đếm cộng dồn theo loại; giải trình trong 3 ngày, chỉ Admin xét; tiền phạt trừ vào công tháng đó; chạm mức cho thôi việc thì Admin quyết định và chuyển lớp (BR-CL-08), không tự động.
- **Duyệt Up Rank:** hệ thống tự xét thâm niên (3 / 4 tháng), đánh giá (≥ 4,5 với ≥ 5 đánh giá), 0 vi phạm, trách nhiệm; Admin duyệt → lên một cấp, đơn giá mới từ tháng sau.
- **Trang trả công theo lớp:** tiền công, học phí phát sinh, thực thu và phần của trung tâm (= thực thu − tiền công) cho từng lớp, mỗi tháng.

### 3.7. Thông báo (Notification)

| Sự kiện | Người nhận | Kênh | Thời điểm |
|---|---|---|---|
| Nhắc lịch học | Học sinh, phụ huynh | Email / Zalo / Push | Trước buổi 1 giờ |
| Buổi học bị hủy / dời | Học sinh, phụ huynh | Email / Zalo | Ngay lập tức |
| Học sinh vắng không phép | Phụ huynh | SMS / Zalo | Ngay sau điểm danh |
| Hóa đơn tháng | Phụ huynh | Email | Ngày 1 |
| Nhắc học phí quá hạn | Phụ huynh | Email / Zalo | Ngày 11, 15, 20 |
| Biên nhận thanh toán | Phụ huynh | Email | Ngay khi ghi nhận |
| Báo cáo tiến độ tháng | Phụ huynh | Email (PDF) | Ngày 1 |
| Có điểm mới | Phụ huynh | Push | Ngay khi nhập |

- Mỗi người dùng tự chọn kênh nhận thông báo và có thể tắt từng loại.
- Gửi lỗi thì thử lại tối đa 3 lần với khoảng chờ tăng dần, vẫn lỗi thì chuyển vào Dead Letter Queue.

## 4. Các luồng nghiệp vụ chính

### 4.1. Bắt đầu với một học sinh mới
1. Gia đình tự đăng ký và liên kết bằng mã gia đình, hoặc Giáo vụ tạo hồ sơ học sinh và phụ huynh (sơ đồ [14](diagrams/14-activity-gia-dinh.puml)); phụ huynh tự khai thì chờ "Duyệt phụ huynh".
2. Gia đình tìm lớp / gia sư hoặc gửi phiếu yêu cầu học; Giáo vụ đề xuất gia sư, xếp học thử, rồi ghi danh chính thức (docs/08 §4.2).
3. Ghi danh lớp có phí cần người thanh toán hợp lệ (BR-ST-11, BR-ST-12, `PAYER_REQUIRED`); lớp `MONTHLY` có hóa đơn ghi danh (sơ đồ [07](diagrams/07-sequence-enrollment-saga.puml)).
4. Hệ thống thêm học sinh vào các buổi sắp tới và roster lớp học trực tuyến.

### 4.2. Một buổi học
1. Gia sư bấm Vào lớp / Bắt đầu, điểm danh, bấm Kết thúc, ghi nội dung buổi (sơ đồ [04](diagrams/04-activity-attendance-billing.puml)); bắt đầu muộn, kết thúc sớm, thiếu nội dung buổi sau 24 giờ thành vi phạm.
2. Billing tự cộng khoản phí theo điểm danh (lớp `PER_SESSION`).
3. Gia đình xác nhận buổi hoặc phản ánh trong 48 giờ, kèm đánh giá sao; buổi `CLEARED` mới có tiền công (đơn giá giờ × giờ theo lịch).
4. Gia sư giao và chấm bài tập; chưa chấm 7 ngày sau hạn thành vi phạm.

### 4.3. Cuối tháng
1. Ngày 1: Billing chốt hóa đơn, phụ huynh nhận email hóa đơn kèm mã VietQR của tài khoản trung tâm.
2. Học sinh và phụ huynh xem báo cáo tiến độ tháng trên trang Tiến trình (academic-service, chưa gửi email).
3. Khi gia đình chuyển khoản, Giáo vụ / Admin ghi nhận thanh toán (gia sư không thu học phí, BR-BI-10).
4. Từ ngày 11, hóa đơn chưa thanh toán chuyển `OVERDUE` và hệ thống gửi nhắc.
5. Admin xem trang trả công theo lớp, tạo và duyệt kỳ chi trả tiền công tháng trước (tiền phạt vi phạm đã trừ), chuyển một QR tổng, hệ thống chia cho từng gia sư (sơ đồ [13](diagrams/13-activity-tra-cong.puml)).

### 4.4. Hủy buổi và dạy bù
1. Gia sư hoặc Giáo vụ hủy buổi và nhập lý do. Hệ thống phát `SessionCancelled`. Gia sư tự hủy từ 3 giờ trước = nghỉ có xin phép (tối đa 3 lần / tháng), dưới 3 giờ = vi phạm "hủy muộn" (docs/11 §5).
2. Chọn "Tạo buổi bù" và chọn giờ mới; hệ thống kiểm tra trùng lịch.
3. Buổi bù được tạo với `makeup_of` trỏ về buổi gốc, kèm `SessionScheduled` để nhắc lịch (sơ đồ [05](diagrams/05-activity-schedule.puml)).

## 5. Danh mục event nghiệp vụ

| Event | Routing key | Service phát | Payload chính | Service nhận |
|---|---|---|---|---|
| `UserRegistered` | `user.registered` | Identity | userId, email, role, selfRegistered?, fullName?, dob? | Student (học sinh tự đăng ký có họ tên + ngày sinh → tạo hồ sơ `Student` gắn với tài khoản, docs/08 §3.1), Notification |
| `InvitationCreated` | `invitation.created` | Identity | invitationId, userId, email, expiresAt | Notification |
| `StudentCreated` / `StudentUpdated` | `student.created` / `student.updated` | Student | studentId, fullName, payerContact | Billing, Notification |
| `StudentStatusChanged` | `student.status-changed` | Student | studentId, from, to | Class, Billing |
| `ClassCreated` | `class.created` | Class | classId, tutorId, feeType, feeAmount, chargeAbsent, effectiveFrom, kind? | Billing (bản sao học phí; lớp `TRIAL`: buổi học thử trả công theo cấp độ × giờ, ghi "Phí học thử", docs/11 §1), Schedule (`kind`: buổi của lớp `TRIAL` là buổi học thử), Academic (bản sao lớp: gia sư của lớp, docs/08 §5.1) |
| `ClassUpdated` | `class.updated` | Class | classId, tutorId, feeType, feeAmount, chargeAbsent, effectiveFrom, kind? | Billing, Schedule, Academic |
| `ClassClosed` | `class.closed` | Class | classId | Schedule, Academic (lớp đóng: chỉ còn xem, không giao bài, không nộp bài mới) |
| `StudentEnrolled` | `enrollment.enrolled` | Class | enrollmentId, classId, tutorId?, studentId, studentName, feeType, status, joinedAt, classKind? | Schedule, Billing (lớp `MONTHLY` → hóa đơn ghi danh), Student (gia sư của lớp được xem học sinh, docs/08 P1; lớp học thử `TRIAL` thì không), Academic (roster: ai được xem tài liệu, bài tập của lớp, BR-AC-03) |
| `EnrollmentConfirmed` | `enrollment.confirmed` | Schedule | enrollmentId, classId, studentId | Class, Notification (gửi email chào mừng, BR-NO-01) |
| `EnrollmentSyncFailed` | `enrollment.sync-failed` | Schedule | enrollmentId, classId, studentId, error | Class (bù trừ → `REJECTED`) |
| `StudentWithdrawn` | `enrollment.withdrawn` | Class | enrollmentId, classId, studentId, reason (`REQUESTED`, `UNPAID`, `CLASS_CLOSED`, `STUDENT_STATUS`, `SYNC_FAILED`) | Schedule, Billing, Academic (rời roster: không nộp bài mới, vẫn xem bài cũ của mình) |
| `SessionScheduled` | `session.scheduled` | Schedule | sessionId, classId, startAt, studentIds | Billing (bản sao `session_calendar` để tính tỉ lệ phí), Notification |
| `SessionCancelled` | `session.cancelled` | Schedule | sessionId, reason, cancelledBy | Billing, Notification |
| `SessionRescheduled` | `session.rescheduled` | Schedule | oldSessionId, newSessionId, classId, newStartAt, studentIds | Billing (cập nhật `session_calendar`), Notification (1 thông báo "dời buổi") |
| `SessionChanged` | `session.changed` | Schedule | sessionId, classId, tutorId, startAt, endAt, status, presentStudentIds, startedAt?, endedAt? (nút Bắt đầu / Kết thúc của gia sư, docs/11 §4.2), cancelledAt?, cancelledByRole? (ai hủy và lúc nào), notesAt? (lúc nội dung buổi đến) | Class (bản sao buổi sắp tới để lọc catalog theo thứ và giờ, docs/08 §4.1), Tutor (lịch trống thực tế và thống kê của danh bạ gia sư; tự phát hiện vi phạm: bắt đầu muộn, kết thúc sớm, thiếu nội dung buổi, gia sư hủy buổi là nghỉ có xin phép hoặc hủy muộn, docs/11 §5), Academic (danh sách buổi để ghi nội dung buổi, docs/08 §5.1), Billing (giờ bắt đầu / kết thúc theo lịch: tiền công = đơn giá giờ × số giờ, docs/11 §1) |
| `AttendanceRecorded` | `attendance.recorded` | Schedule | sessionId, studentId, classId, status, date | Billing, Academic (tỷ lệ chuyên cần trong tiến trình, docs/08 §5.1), Notification |
| `AttendanceCorrected` | `attendance.corrected` | Schedule | sessionId, studentId, classId, date, oldStatus, newStatus | Billing, Academic |
| `GradeRecorded` | `grade.recorded` | Academic | studentId, classId, type, score | Notification (gia sư chấm bài tập: `HOMEWORK`, điểm quy về thang 10) |
| `SessionNotesRecorded` | `session.notes-recorded` | Academic | sessionId, classId | Schedule (lần đầu buổi có tóm tắt sau buổi: cùng với điểm danh mở khung 48 giờ xác nhận buổi, docs/08 §5.2) |
| `SessionReviewChanged` | `session.review-changed` | Schedule | sessionId, classId, status (`AWAITING`, `DISPUTED`, `CLEARED`) | Billing (công của buổi chỉ được chi khi `CLEARED`: đã xác nhận, tự xác nhận sau 48 giờ, hoặc Giáo vụ đã xử lý phản ánh, C6) |
| `TutorRatingApproved` | `tutor.rating-approved` | Schedule | ratingId, tutorId, score, comment?, month | Tutor (đánh giá đã duyệt: điểm trung bình và nhận xét công khai trong danh bạ, không có tên học sinh, BR-TU-05) |
| `LeaveRequestChanged` | `leave.changed` | Schedule | leaveRequestId, sessionId, classId, studentId, status, late, sessionStartAt, changedAt | Academic (dòng thời gian hoạt động của học sinh và trang chủ gia sư, docs/10; không mang lý do xin nghỉ) |
| `SessionConfirmationChanged` | `session.confirmation-changed` | Schedule | confirmationId, sessionId, classId, studentId, status, dueAt, changedAt | Academic (dòng thời gian: buổi chờ xác nhận, đã xác nhận, phản ánh; trang chủ gia sư; không mang lý do phản ánh) |
| `PriceListChanged` | `prices.changed` | Class | prices | Tutor (bản sao bảng học phí niêm yết: "Học phí dự kiến" và lọc theo khoảng giá trong danh bạ gia sư, docs/10) |
| `InvoiceIssued` | `invoice.issued` | Billing | invoiceId, kind, studentId, enrollmentId?, period, total, dueDate | Notification |
| `PaymentReceived` | `payment.received` | Billing | invoiceId, invoiceKind, enrollmentId?, amount, method, invoiceStatus | Class (kích hoạt ghi danh `AWAITING_PAYMENT`), Notification |
| `InvoiceOverdue` | `invoice.overdue` | Billing | invoiceId, daysOverdue | Notification |
| `TutorStatusChanged` | `tutor.status-changed` | Tutor | tutorId, from, to | Class (BR-TU-01: chỉ gia sư `VERIFIED` nhận học sinh) |
| `TutorContactChanged` | `tutor.contact-changed` | Tutor | tutorId, fullName, phone, provinceCode, code? | Identity (bản sao họ tên, số điện thoại, tỉnh / thành và mã `GS` trên tài khoản cho danh sách và ô tìm kiếm của Admin, docs/11 S1–S2) |
| `FamilyContactChanged` | `family.contact-changed` | Student | userId, role (`PARENT` / `STUDENT`), fullName, phone, provinceCode, code? (mã `HS` của học sinh) | Identity (như trên, cho phụ huynh và học sinh có tài khoản; phát khi sửa hồ sơ hoặc khi hồ sơ vừa gắn với tài khoản) |
| `TutorRankChanged` | `tutor.rank-changed` | Tutor | tutorId, from, to, code, effectiveFrom | Billing (đơn giá giờ của cấp độ mới áp dụng từ tháng `effectiveFrom`, không tính lại tháng trước, docs/11 §1) |
| `ClassPayRateSet` | `class.pay-rate-set` | Class | classId, tutorId, ratePerHour, setBy, effectiveFrom | Billing (đơn giá giờ Admin gõ ở "Đề xuất gia sư" thay đơn giá cấp độ cho các buổi của lớp đó từ ngày `effectiveFrom`; giữ nguyên khi đổi cấp độ, docs/11 §1) |
| `TutorRecruitmentChanged` | `tutor.recruitment-changed` | Tutor | tutorId, stage (`APPLIED`, `CV_PASSED`, `INVITED`, `HIRED`, `REJECTED`), fullName, invitation, reason, code | Identity (biết email của tài khoản nên gửi email mời phỏng vấn và dạy thử khi `INVITED`, email báo nhận kèm mã `GS` khi `HIRED`, email từ chối kèm lý do khi `REJECTED`, docs/11 §4) |
| `HomeworkGradingOverdue` | `homework.grading-overdue` | Academic | homeworkId, classId, tutorId, title, dueAt, ungraded | Tutor (vi phạm nhẹ `HOMEWORK_UNGRADED`: bài tập còn bài nộp chưa chấm 7 ngày sau hạn, mỗi bài tập một lần, docs/11 §5) |
| `TutorPenaltyApplied` | `tutor.penalty-applied` | Tutor | violationId, tutorId, type, occurrence, amount, period, date, classId | Billing (một dòng trừ tiền phạt `PENALTY` vào tiền công của tháng `period` khi Admin bác giải trình hoặc quá 3 ngày không giải trình, mỗi vi phạm một lần, docs/11 §5) |
| `ClassTutorChanged` | `class.tutor-changed` | Class | classId, fromTutorId, toTutorId, changedBy | Schedule (lịch tuần còn mở và các buổi sắp tới sang gia sư mới), Academic (lớp học trực tuyến sang gia sư mới, BR-CL-08 khi cho gia sư thôi việc), Billing (dòng học phí lập từ nay mang gia sư mới) |

Nguồn chuẩn của bảng này là package `@tms/contracts` (`packages/contracts`): mỗi event có kiểu dữ liệu, routing key và bộ kiểm tra (zod). Một test đọc bảng này và báo lỗi nếu hai bên lệch nhau, nên khi đổi event phải sửa cả hai trong cùng một PR.

- **Id:** mọi id là UUID. Id người dùng (`userId`, `tutorId`, `cancelledBy`...) là `users.id` của Identity, nằm trong custom claim `userId` của Firebase ID token; `uid` của Firebase không đi ra ngoài Identity ([ADR-0004](adr/0004-firebase-authentication.md)).
- **Kiểu dữ liệu:** tiền là số nguyên VND; ngày dạng `YYYY-MM-DD`, kỳ dạng `YYYY-MM`, thời điểm dạng ISO 8601 theo UTC (`...Z`).
- `payerContact`: tên và email / số điện thoại của người thanh toán (phụ huynh chính, hoặc chính học sinh đã trưởng thành, BR-ST-05).
- `PaymentReceived` chỉ phát cho khoản thanh toán, không phát cho bút toán đảo; `invoiceStatus` là `PARTIALLY_PAID` hoặc `PAID` sau khoản đó.

Mọi event đều có phần chung (envelope):

```json
{
  "eventId": "uuid",
  "eventType": "AttendanceRecorded",
  "occurredAt": "2026-11-08T12:30:00Z",
  "correlationId": "uuid",
  "version": 1,
  "data": { }
}
```

## 6. Yêu cầu phi chức năng

| Nhóm | Yêu cầu |
|---|---|
| Hiệu năng | API đọc p95 < 300ms; điểm danh 1 lớp < 1s |
| Sẵn sàng | Một service phụ lỗi (Notification, Academic) không làm gián đoạn điểm danh và học phí |
| Nhất quán | Nhất quán cuối cùng (eventual consistency) giữa các service, trễ < 5s; không mất event (Outbox); không xử lý trùng (idempotent consumer) |
| Bảo mật | HTTPS, đăng nhập qua Firebase Authentication, gateway xác thực Firebase ID token, phân quyền ở từng service, không log thông tin cá nhân |
| Quyền riêng tư | Dữ liệu trẻ vị thành niên: chỉ phụ huynh và gia sư phụ trách được xem; hỗ trợ xóa / ẩn danh khi nghỉ học |
| Nhật ký kiểm toán | Mọi request (kể cả `GET` và request bị gateway từ chối) có Access record; mọi thay đổi nghiệp vụ có Change record ghi cùng transaction, không sửa/xóa được; không ghi nội dung request, token hay giá trị dữ liệu cá nhân ([ADR-0005](adr/0005-audit-log.md)) |
| Dữ liệu nhạy cảm | Thông tin ngân hàng chỉ lưu khi người dùng đồng ý, số tài khoản mã hóa; rút đồng ý thì xóa số đầy đủ, chỉ giữ bản đã che ([ADR-0006](adr/0006-bank-details-with-consent.md)) |
| Khả năng quan sát | Log có `correlationId`, endpoint `/health/live` và `/health/ready`, metrics Prometheus |
| Triển khai | Toàn bộ chạy bằng `docker compose up` |

## 7. Quy tắc bổ sung (chốt sau phiên rà soát nghiệp vụ)

Thuật ngữ chuẩn nằm ở [GLOSSARY.md](../GLOSSARY.md); quyết định kiến trúc nằm ở [docs/adr/](adr/).

| Mã | Quy tắc |
|---|---|
| BR-AU-01 | Mỗi người dùng giữ đúng 1 vai trò. Admin có thể sở hữu lớp như một gia sư. |
| BR-AU-02 | Lời mời kích hoạt dùng 1 lần, hiệu lực 7 ngày; gửi lại sẽ thu hồi link cũ. |
| BR-AU-03 | Vai trò `STAFF` (Giáo vụ) chỉ do Admin cấp hoặc thu hồi; không ai tự chọn `STAFF` hay `ADMIN` khi đăng ký, và `ADMIN` chỉ đến từ `ADMIN_EMAILS`, không cấp qua màn "Người dùng". Giáo vụ không dạy: lớp Giáo vụ tạo phải ghi gia sư phụ trách (`tutorId`); học sinh thì thuộc trung tâm, không ghi gia sư (docs/08 C9). Giáo vụ không chi lương, không xem số tài khoản ngân hàng đầy đủ (kể cả mã VietQR của hóa đơn), nhật ký, doanh thu, không phân quyền và không ẩn danh học sinh ([docs/08 C2](08-trung-tam-spec.md)). |
| BR-AU-04 | Bảng điều khiển trung tâm (docs/08 P7) chỉ Giáo vụ và Admin xem (gia sư, gia đình → 403). Mỗi service tự đếm phần dữ liệu của mình (`GET /learning-requests/dashboard`, `/sessions/dashboard`, `/billing/invoices/dashboard`, `/tutors/dashboard`), không gom qua service khác; một service ngừng thì chỉ các ô của nó trống. Số tiền còn nợ trên hóa đơn quá hạn là tổng hóa đơn trừ thanh toán (bút toán đảo cộng lại). Bảng chỉ đếm và dẫn đường; việc xử lý vẫn ở màn riêng với quyền của màn đó. |
| BR-ST-04 | Mọi học sinh có tài khoản theo mặc định (tạo lời mời khi thêm học sinh). Dưới 18 tuổi bắt buộc có thông tin phụ huynh; lời mời gửi cho học sinh nếu em có email, và cho cả phụ huynh chính (nếu có email và chưa có tài khoản); em chưa có email thì chỉ mời phụ huynh chính. Lời mời được gửi qua email. |
| BR-ST-05 | Mỗi học sinh có 1 người thanh toán (Payer) duy nhất: phụ huynh chính, hoặc chính học sinh nếu đã đủ 18 tuổi. Đủ 18 tuổi không tự đổi Payer. |
| BR-ST-06 | Một học sinh có thể có nhiều phụ huynh, đúng 1 phụ huynh chính. Phụ huynh phụ xem lịch, điểm, nhận xét nhưng không xem học phí. |
| BR-ST-07 | Ghi chú trong hồ sơ học sinh chỉ Admin và Giáo vụ xem. Gia sư cũng không nhận liên hệ của gia đình (email học sinh, số điện thoại / email phụ huynh, liên hệ người thanh toán) từ API ([docs/11 S1](11-rank-vi-pham-spec.md)). |
| BR-ST-08 | Ẩn danh học sinh chỉ thực hiện theo yêu cầu, khi học sinh đã `DROPPED` / `GRADUATED` và mọi hóa đơn đã `PAID` hoặc `VOID`; dữ liệu cá nhân bị xóa, số liệu tiền được giữ với mã giả danh. |
| BR-ST-09 | Học sinh thuộc trung tâm (docs/08 C9). Thông tin học sinh (kể cả ngày sinh), danh sách phụ huynh, phụ huynh chính và liên hệ phụ huynh **chỉ Giáo vụ / Admin sửa** (từ S6, [docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) A1; gia sư → 403); gia đình muốn sửa thì nhờ trung tâm. Gia sư **xem** học sinh mình dạy, đã dạy hoặc vừa thêm, nhưng chỉ **đổi trạng thái** và **ghi danh** vào lớp mình khi không có gia sư nào khác đang dạy em (ghi danh còn hiệu lực ở lớp của người khác) và chính mình đang dạy em hoặc là người đã thêm em; ngược lại → 403 khi sửa, 422 khi ghi danh (như học sinh không tồn tại), do Giáo vụ / Admin làm. Lý do: đổi trạng thái tạm dừng / rút em khỏi mọi lớp (BR-ST-03) và liên hệ người thanh toán dùng chung cho mọi hóa đơn. Hóa đơn có dòng của nhiều gia sư: mỗi gia sư chỉ thấy dòng và tổng của lớp mình, không thấy thanh toán; chỉ Giáo vụ / Admin ghi nhận, đảo, hủy và lấy VietQR (docs/08 C10). |
| BR-ST-10 | Liên kết gia đình chỉ bằng **mã liên kết gia đình** (docs/08 §3.1): 6 chữ số, hiệu lực 72 giờ, dùng một lần, chỉ lưu bản băm; mở link email (có `linkId`) mà nhập sai 5 lần thì khóa mã đó; chỉ nhập 6 chữ số thì mỗi tài khoản sai tối đa 5 lần mỗi giờ (429), mã dành cho loại tài khoản kia cũng tính là sai; sinh mã mới thì mã cũ mất hiệu lực. Hai chiều: phụ huynh tạo hồ sơ con rồi mời con (con nhập mã thì nhận hồ sơ đó), hoặc học sinh mời giám hộ (phụ huynh nhập mã là xác nhận). Phụ huynh đầu tiên được liên kết thành phụ huynh chính. Mã có thể gửi qua email; tự đăng ký không bao giờ tự liên kết theo email. Mỗi lần liên kết ghi Change record. |
| BR-ST-11 | Học sinh **dưới 18 tuổi** (theo ngày ở Việt Nam) chỉ được ghi danh vào lớp có thu phí khi đã có phụ huynh chính liên kết; không thì 422 `GUARDIAN_REQUIRED`. Từ 18 tuổi tự là người thanh toán (`SELF`) được. Học thử miễn phí (docs/08 C3, P4) không cần. |
| BR-ST-12 | **Duyệt phụ huynh** ([docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) G1, Q1a): phụ huynh tự đăng ký (`PUT /parents/me`) ở trạng thái chờ duyệt. Khi phụ huynh chính là người thanh toán mà chưa được Giáo vụ / Admin duyệt (trang "Duyệt phụ huynh"), học sinh chưa được ghi danh lớp có thu phí: 422 `PARENT_NOT_VERIFIED`. Từ chối phải ghi lý do, phụ huynh thấy lý do và sửa thông tin để được duyệt lại. Phụ huynh do trung tâm / gia sư nhập và mọi phụ huynh có trước S6 được coi là đã duyệt. Phụ huynh chính có thể mời phụ huynh thứ hai bằng mã; người nhận luôn là phụ huynh phụ. |
| BR-ST-13 | **Người thanh toán khi tròn 18** (G2, Q2b): học sinh tự đăng ký lúc dưới 18, sang 18 tuổi mà vẫn chưa có phụ huynh liên kết thì người thanh toán vẫn là `PRIMARY_PARENT` (không tự đổi, BR-ST-05) và ghi danh lớp có thu phí bị chặn bằng 422 `PAYER_REQUIRED`. Chính học sinh bấm "Tôi tự thanh toán" để chuyển sang `SELF` (ghi Change record); đã có phụ huynh chính thì phải nhờ Giáo vụ. |
| BR-CL-06 | Ghi danh `PENDING` (chờ Student Service), `AWAITING_PAYMENT` và `ACTIVE` đều giữ chỗ. |
| BR-CL-07 | Lớp `MONTHLY`: ghi danh ở trạng thái `AWAITING_PAYMENT` cho đến khi thanh toán hóa đơn ghi danh; sau 7 ngày chưa thanh toán thì chuyển `WITHDRAWN` (lý do `UNPAID`), nhả chỗ và phát `StudentWithdrawn`. Trong 7 ngày vẫn được học; khoản đã phát sinh không bị xóa. |
| BR-CL-08 | Gia sư chỉ bị vô hiệu hóa (không xóa) và chỉ khi không còn lớp đang mở; Admin chuyển lớp sang gia sư khác trước. |
| BR-CL-09 | Đề xuất cho phụ huynh (docs/08 §4.1): chỉ học sinh **dưới 18 tuổi** đã có phụ huynh chính gửi (từ 18 tuổi → 422 `NOT_A_MINOR`, tự gửi yêu cầu học; chưa có phụ huynh chính → 422 `GUARDIAN_REQUIRED`), cho đúng một lớp đang trong catalog hoặc một gia sư đã xác minh; mỗi đề xuất giống hệt chỉ một bản đang chờ. Cả phụ huynh chính và phụ thấy đề xuất, chỉ **phụ huynh chính** đồng ý (tạo `LearningRequest` `SUBMITTED` trong cùng giao dịch) hoặc từ chối kèm lý do bắt buộc. Mỗi bước ghi Change record. |
| BR-CL-10 | Yêu cầu học (docs/08 §4.2): phụ huynh chính, học sinh **từ 18 tuổi** (dưới 18 → 422 `ASK_A_PARENT`, gửi đề xuất cho phụ huynh), hoặc Giáo vụ / Admin gửi; phụ huynh phụ → 403; mỗi học sinh chỉ một yêu cầu đang mở cho mỗi môn (409). Trạng thái `SUBMITTED → MATCHING` (Giáo vụ nhận) `→ PROPOSED` (1–3 gia sư `VERIFIED`, mỗi người một đơn giá công do **Admin** đặt, Giáo vụ gửi đơn giá → 403 `PAY_RATE_ADMIN_ONLY`; trước khi gia đình chọn có thể gửi danh sách mới) `→ TRIAL_SCHEDULED → TRIAL_DONE → ENROLLED`, hoặc `CANCELLED` từ mọi trạng thái còn mở (gia đình hoặc Giáo vụ, kèm lý do); `TRIAL_DONE → MATCHING` khi Giáo vụ đổi gia sư (kèm lý do; gia sư đã học thử cho yêu cầu này không được đề xuất lại). Gia đình chọn gia sư: phụ huynh chính hoặc học sinh từ 18 tuổi (Giáo vụ ghi nhận thay khi gia đình báo). Gia sư chỉ thấy yêu cầu mình được đề xuất, khi đề xuất còn hiệu lực (`PROPOSED`, `CHOSEN`, `ENROLLED`; không được chọn hoặc đã kết thúc → 404), gồm tên học sinh, khối, môn, mục tiêu, lịch mong muốn, khu vực đến phường/xã và đơn giá công của mình; **không** thấy liên lạc, ngân sách, yêu cầu về gia sư hay ghi chú của gia đình. Gia đình không thấy đơn giá công (C10), cũng không thấy lý do nội bộ trung tâm kết thúc đề xuất (lý do đổi gia sư, danh sách mới). Mỗi bước ghi người làm, thời điểm (`learning_request_steps`) và Change record. Ghi danh chính thức: từ `SUBMITTED` / `MATCHING` (lớp gia đình đã chọn), `PROPOSED` (đã chọn gia sư; chưa chọn → 409 `NOT_CHOSEN_YET`) hoặc `TRIAL_DONE`, vào một lớp `REGULAR` (của gia sư đã chọn, nếu có) theo luồng ghi danh thường (hóa đơn ghi danh, `AWAITING_PAYMENT`, `GUARDIAN_REQUIRED`...); ghi danh và đổi trạng thái yêu cầu trong cùng một transaction, hai lần ghi danh cùng lúc thì một lần 409 và không để lại ghi danh, event hay hóa đơn nào. |
| BR-CL-11 | Học thử (docs/08 C3): Giáo vụ xếp học thử khi gia đình đã chọn gia sư; hệ thống tạo lớp `TRIAL` (1-1, `PER_SESSION` 0 đồng, không thu vắng, không vào catalog, không ghi danh tay, không sửa được), ghi danh học sinh ngay (`ACTIVE`, **không** cần phụ huynh chính, không làm gia sư thành người "đang dạy" em nên gia sư không xem được hồ sơ và liên lạc gia đình). Mỗi lớp học thử tối đa **2** buổi (`Session.kind = TRIAL`, chỉ buổi lẻ, không lịch lặp; buổi đã hủy không tính). Không có hóa đơn cho gia đình; gia sư được trả **"Phí học thử"** = đơn giá giờ theo cấp độ × số giờ theo lịch (docs/11 §1; không cần Admin đặt đơn giá; đơn giá riêng của đề xuất chỉ dùng cho lớp chính thức), công tính theo BR-PY-01: không ai có mặt thì không có công. Gia sư nộp đánh giá đầu vào và lộ trình, học sinh / phụ huynh gửi mức phù hợp 1–5, chỉ sau khi có ít nhất một buổi học thử đã điểm danh (409 `TRIAL_NOT_HELD`). Ghi danh chính thức, đổi gia sư hay hủy yêu cầu thì lớp học thử đóng (các buổi tương lai bị hủy); lớp học thử không đóng riêng được (`POST /classes/{id}/close` → 422 `TRIAL_CLASS`). |
| BR-CL-12 | Bảng học phí niêm yết ([docs/10](10-giao-dien.md) 2.1): chỉ Admin thêm / sửa / xóa; Giáo vụ xem mọi dòng; mọi người, kể cả khách, xem các dòng đang áp dụng. Mỗi khóa (môn không phân biệt hoa thường × khối từ – đến × hình thức × loại phí) có một số tiền cho mỗi ngày áp dụng; dòng áp dụng hôm nay là dòng có ngày gần nhất không sau hôm nay. Là giá của trung tâm cho gia đình, không phải đơn giá công của gia sư (C10); học phí niêm yết của từng lớp vẫn là của lớp đó. |
| BR-BI-11 | Gửi hóa đơn qua email ([docs/10](10-giao-dien.md) 2.12): chỉ hóa đơn đã phát hành (kể cả đã trả), chỉ tới email của người thanh toán, do người thanh toán, Giáo vụ hoặc Admin gửi; kèm VietQR tài khoản trung tâm khi còn nợ; tối đa 3 lần mỗi hóa đơn mỗi giờ; mỗi lần một Change record. Học sinh dưới 18 xem hóa đơn của mình (chỉ đọc: không ghi nhận, đảo, hủy, gửi). |
| BR-AC-04 | Dòng thời gian và huy hiệu ([docs/10](10-giao-dien.md) 2.6, 2.7): chỉ những gì người xem được xem (BR-AC-03: gia đình của em, gia sư của lớp, trung tâm), mục của cả lớp chỉ trong thời gian em ở lớp; không bao giờ có lý do xin nghỉ, lý do phản ánh hay dữ liệu bạn cùng lớp. Đã xem / chưa xem tính theo tài khoản đang xem. Không có chat, diễn đàn hay nhắn tin trực tiếp với gia sư. |
| BR-TU-07 | Danh bạ gia sư chỉ có gia sư `VERIFIED` và chỉ các trường công khai: tên hiển thị, loại, trường, môn × khối đã duyệt, bằng cấp / chứng chỉ đã duyệt còn hạn (tên, nơi cấp, điểm, nhãn "Đã xác minh bởi Trung tâm"), khu vực, lịch trống thực tế (khung giờ dạy 4 tuần tới trừ các buổi đã xếp), thống kê (số buổi đã dạy, số học sinh, điểm đánh giá trung bình đã duyệt). **Không bao giờ** có email, số điện thoại, file, số hiệu văn bằng, GPA, giới thiệu hay học phí đề xuất (docs/08 §4.1). Khách chưa đăng nhập nhận đúng các trường này (docs/10); "Học phí dự kiến" là giá niêm yết của trung tâm, không phải học phí đề xuất của gia sư. |
| BR-SC-07 | Lịch lặp (Schedule) bất biến: muốn đổi thì kết thúc lịch cũ và tạo lịch mới; người nhận chỉ thấy 1 thông báo "đổi lịch". |
| BR-SC-08 | Học sinh **không có** đơn xin nghỉ: `EXCUSED` do gia sư chọn (gia đình báo trực tiếp). Học sinh có đơn: trạng thái vắng theo đơn (BR-SC-11). |
| BR-SC-11 | Đơn xin nghỉ (docs/08 §5.2): học sinh, phụ huynh (chính hoặc phụ), hoặc Giáo vụ ghi nhận thay, gửi trước giờ bắt đầu buổi `SCHEDULED` cho em có trong danh sách lớp ngày đó; mỗi buổi một đơn còn hiệu lực. Gửi **từ 24 giờ trở lên** trước giờ học → vắng có phép `EXCUSED` (không thu phí, không tính công, C5); **dưới 24 giờ** → vẫn nhận đơn nhưng ghi vắng không phép `ABSENT` (thu phí theo `chargeAbsent`, gia sư không được công cho em, C4). Học sinh **dưới 18 tuổi** tự gửi thì đơn chờ **phụ huynh chính** đồng ý; tới giờ học mà chưa đồng ý thì tính như báo dưới 24 giờ (C4), từ chối thì coi như không có đơn. Mốc 24 giờ tính từ lúc gửi đơn. Rút đơn trước giờ học: người gửi đơn, hoặc phụ huynh chính (đơn của bất kỳ ai trong gia đình); phụ huynh phụ và học sinh chỉ rút đơn mình gửi. Khi gia sư điểm danh, học sinh có đơn mà gia sư chọn vắng thì hệ thống ghi theo đơn; chọn có mặt / đi trễ (em vẫn đến) thì giữ nguyên. Giáo vụ / Admin không bị ép theo đơn (sửa khi xử lý phản ánh). |
| BR-SC-12 | Xác nhận buổi (docs/08 §5.2, C6): buổi có điểm danh **và** tóm tắt sau buổi của gia sư thì mỗi học sinh trong phiếu có một xác nhận, hạn 48 giờ từ lúc đủ hai thứ đó. Chỉ học sinh **từ 18 tuổi** hoặc **phụ huynh chính** xác nhận hoặc phản ánh (kèm lý do); quá hạn thì tự xác nhận. Phản ánh mở thì công của buổi chờ; Giáo vụ / Admin xử lý: **đúng** (có thể sửa điểm danh của em theo luồng có sẵn, kể cả sau hạn 48 giờ sửa điểm danh; billing điều chỉnh phí và công) hoặc **bác bỏ**, kèm ghi chú gia đình thấy. Gia sư **đổi trạng thái** điểm danh của em sau khi khung xác nhận đã mở (trong hạn sửa 48 giờ) thì xác nhận của em quay lại chờ (kể cả đã xác nhận hoặc tự xác nhận), hạn 48 giờ mới tính từ lúc sửa, công của buổi chờ lại; chỉ sửa ghi chú thì không. Khi gia đình đã phản ánh (đang mở hoặc đã xử lý) thì gia sư không sửa điểm danh của em nữa (409 `ATTENDANCE_UNDER_REVIEW`), chỉ Giáo vụ / Admin. Lý do xin nghỉ và lý do phản ánh: trung tâm và **gia sư của chính lớp đó** xem được (trên phiếu điểm danh buổi của lớp mình, P8); gia sư khác không mở được phiếu (404). Buổi đã điểm danh trước P6 coi như đã xác nhận. |
| BR-TU-05 | Đánh giá gia sư (1–5 sao, nhận xét) gửi kèm lúc xác nhận buổi, mỗi cặp học sinh – gia sư tối đa một lần mỗi tháng (tháng của buổi; 409 `RATING_LIMIT`). Giáo vụ / Admin duyệt trước khi công khai trên danh bạ gia sư; công khai không có tên hay id học sinh. |
| BR-SC-09 | Buổi `MISSED` vẫn điểm danh được đến 48h sau khi kết thúc; quá hạn thì khóa và không tính phí. |
| BR-SC-10 | Dữ liệu buổi học nhóm chỉ hiển thị phần của chính học sinh / phụ huynh đó, không lộ tên hay dữ liệu bạn khác. |
| BR-NO-01 | Email chào mừng chỉ gửi sau khi Schedule xác nhận học sinh đã vào roster (event `EnrollmentConfirmed`). |
| BR-SYS-01 | Một triển khai phục vụ đúng một trung tâm ([ADR-0001](adr/0001-single-tenant-deployment.md)). |
| BR-SYS-02 | Toàn hệ thống dùng một múi giờ (Asia/Ho_Chi_Minh); thời điểm lưu theo UTC. |
| BR-SYS-03 | Phạm vi dự án: gateway + Identity, Student, Class, Schedule & Attendance, Billing, Tutor, Audit, và Academic (docs/08 P5). Notification được mô tả nhưng chỉ làm nếu còn thời gian. |
