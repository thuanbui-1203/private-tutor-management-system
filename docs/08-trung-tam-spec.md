# 08. Spec mô hình trung tâm: Admin / Giáo vụ, Học sinh, Phụ huynh

> Trạng thái: đã duyệt 2026-11-29, đang cài đặt theo phase ở mục 6. **P0 xong** (2026-11-29): vai trò `STAFF` (Giáo vụ) ở identity, các service và frontend (`/staff`, màn "Người dùng" để Admin cấp / thu hồi), ma trận quyền ở [docs/02 §2b](02-cac-service.md), thuật ngữ trong GLOSSARY, [ADR-0010](adr/0010-centre-model.md). **P1 xong** (2026-11-29): bỏ `Student.tutorId`; học sinh thuộc trung tâm; bảng `tutor_students` ở student-service suy ra giáo viên nào dạy học sinh nào từ `StudentEnrolled` (nay có `tutorId` của lớp), dữ liệu cũ chép từ cột đã bỏ trong migration; giáo viên chỉ ghi danh học sinh mình đang dạy hoặc đã thêm và không có giáo viên khác đang dạy em (giáo viên cũ không ghi danh lại được), Admin và Giáo vụ ghi danh bất kỳ ai; giáo viên chỉ **sửa** học sinh (thông tin, phụ huynh, trạng thái) khi không có giáo viên khác đang dạy em và mình đang dạy hoặc đã thêm em (hỏi class-service `GET /internal/students/{id}/tutors`, BR-ST-09), giáo viên cũ chỉ xem; hóa đơn không còn `tutorId`, giáo viên thấy hóa đơn có dòng của lớp mình, hóa đơn nhiều giáo viên thì mỗi giáo viên chỉ thấy dòng và tổng của mình, không thấy thanh toán, chỉ Giáo vụ / Admin thu tiền, VietQR về tài khoản trung tâm (hóa đơn một giáo viên đã đồng ý vẫn về tài khoản giáo viên đó như ADR-0006, chuyển hẳn về trung tâm theo C10 để ở phase sau); test phân quyền 5 vai trò ở student, class, schedule, billing và e2e `centre.e2e.spec.ts`. **P2 xong** (2026-11-29): học sinh tự đăng ký (chọn học sinh ở `/register`, khai họ tên + ngày sinh; `UserRegistered` mang `fullName`, `dob`, student-service tạo hồ sơ `Student` `self_registered` gắn với đúng tài khoản, không gắn theo email; thiếu thì hoàn tất bằng `POST /students/me`); liên kết gia đình hai chiều bằng mã (`family_links`: 6 chữ số, 72 giờ, một lần, lưu HMAC, mở link email thì sai 5 lần khóa mã, chỉ nhập mã thì mỗi tài khoản sai tối đa 5 lần mỗi giờ (đếm nguyên tử), mã mới thu hồi mã cũ (khóa dòng học sinh khi sinh mã); gửi kèm email qua identity `POST /internal/family-invitations`, Mailpit khi chạy local, link `/family/link`); phụ huynh tự khai thông tin (`/parents/me`), thêm hồ sơ con, phụ huynh đầu tiên thành phụ huynh chính; dưới 18 tuổi chưa có phụ huynh chính ghi danh lớp có thu phí → 422 `GUARDIAN_REQUIRED` (BR-ST-11, chừa `needsGuardian` cho lớp học thử P4), từ 18 tuổi tự thanh toán; "Xem như con" (con chưa có tài khoản; hồ sơ người học, khảo sát ghi `actedBy`); `LearningProfile`, `PlacementSurvey` (chưa gắn yêu cầu học, để P4); trang frontend Gia đình, Hồ sơ học tập, Khảo sát đầu vào cho học sinh và phụ huynh; e2e `family.e2e.spec.ts`. **P3 xong** (2026-11-29): catalog lớp `GET /classes/catalog` (lớp `OPEN`, gia sư `VERIFIED`, còn chỗ; lớp có thêm khối, hình thức `OFFLINE` / `ONLINE`, tỉnh / phường, giới thiệu; lọc môn, khối, khu vực, hình thức, thứ và giờ, học phí niêm yết); event mới `SessionChanged` (schedule → class, tutor) mang trạng thái đầy đủ của buổi, migration phát lại cho các buổi đã có (dòng outbox hẹn 10 phút để consumer mới kịp khai báo queue; relay bỏ qua dòng ở tương lai); danh bạ gia sư `GET /tutors/directory[/{id}]` chỉ trường công khai (chứng chỉ đã duyệt có thêm `score`), lịch trống thực tế (khung giờ dạy 28 ngày tới trừ buổi `SCHEDULED` / `IN_PROGRESS` từ bản sao `tutor_sessions`), thống kê (buổi `COMPLETED`, số học sinh có mặt; điểm đánh giá để P6), test JSON không có email, SĐT, file, số hiệu (BR-TU-07); yêu thích lớp / gia sư; "Gửi đề xuất cho phụ huynh" (`parent_proposals`, học sinh dưới 18 có phụ huynh chính, BR-CL-09), phụ huynh chính đồng ý → `LearningRequest` `SUBMITTED` (bảng tối thiểu, P4 mở rộng) hoặc từ chối kèm lý do; frontend Tìm lớp, Gia sư, hồ sơ công khai, Yêu thích, Đề xuất cho học sinh và phụ huynh, thông tin tuyển sinh trên trang lớp; e2e `discovery.e2e.spec.ts`. **P4 xong** (2026-11-29): `LearningRequest` mở rộng (phiếu: môn, khối, mục tiêu, hình thức, phường/xã, lịch mong muốn, yêu cầu về gia sư, ngân sách; khảo sát đầu vào gửi kèm qua `learningRequestId`), gửi bởi phụ huynh chính, học sinh từ 18 tuổi hoặc Giáo vụ thay gia đình; Giáo vụ nhận xử lý, đề xuất 1–3 gia sư `VERIFIED` (`learning_matches`, mỗi đề xuất một đơn giá công do **Admin** đặt, chỉ gia sư đó và trung tâm thấy; chưa có đơn giá thì chưa xếp được học thử); gia đình (phụ huynh chính / học sinh từ 18, hoặc Giáo vụ ghi nhận thay) chọn một; học thử là lớp `Class.kind = TRIAL` (1-1, `PER_SESSION` 0 đồng, ngoài catalog) với tối đa 2 buổi `Session.kind = TRIAL` (schedule-service chặn buổi thứ 3 và lịch lặp; `Session.kind` thêm `REGULAR` / `MAKEUP`, migration điền cho buổi cũ); không cần phụ huynh chính, không có hóa đơn; `ClassCreated.trialPay` thành `PayRate` của lớp học thử nên gia sư được trả đủ đơn giá (luật công cũ: không ai có mặt thì không có công); gia sư học thử không thành người "đang dạy" (không xem hồ sơ, liên lạc gia đình); gia sư chỉ thấy yêu cầu mình được đề xuất (phường/xã, không liên lạc, không ngân sách); sau buổi đã điểm danh gia sư nộp đánh giá đầu vào + lộ trình, học sinh / phụ huynh chấm phù hợp 1–5; Giáo vụ ghi danh chính thức (luồng ghi danh thường, lớp của gia sư đã chọn) hoặc đổi gia sư (`TRIAL_DONE → MATCHING`, cùng phiếu, lớp học thử đóng); mỗi bước ghi người làm và thời điểm (`learning_request_steps`, yêu cầu P3 được điền bước đầu và môn trong migration). Đơn giá công giữ đúng P0 (Giáo vụ không đụng tới lương): Admin đặt khi đề xuất hoặc sau đó (`PUT /learning-requests/{id}/matches/{matchId}/pay-rate`), Giáo vụ gửi đơn giá → 403; `trialPay.setBy` là Admin đã đặt; đề xuất cũ chưa học thử được xóa đơn giá trong migration để Admin đặt lại. Gia sư chỉ đọc yêu cầu khi đề xuất của mình còn hiệu lực; gia đình không thấy lý do nội bộ khi đổi gia sư; ghi danh chính thức và đổi trạng thái yêu cầu trong cùng transaction (hai lần ghi danh cùng lúc không tạo hai ghi danh), từ `PROPOSED` phải đã chọn gia sư; lớp học thử không đóng riêng được. Frontend: phiếu và theo dõi yêu cầu học (học sinh, phụ huynh), hàng đợi ghép gia sư (`/admin/requests`, Giáo vụ và Admin), yêu cầu được đề xuất và đánh giá đầu vào của gia sư (`/tutor/requests`); e2e `matching.e2e.spec.ts` (kịch bản 2, một lần đổi gia sư, học thử không có hóa đơn và công đủ đơn giá). **P5 xong** (2026-11-29): academic-service mới (`academic_db`, cổng 3005, gateway `/academic/**`, đủ compose dev / prod / e2e, `infra/postgres/add-academic-db.sql` cho volume cũ, audit đọc Change record, `scripts/e2e-host.mjs`, `scripts/dev-host.mjs`, `scripts/vps/migrate.sh`, `maintenance.sh`); `FileStorage` (RTDB, mã hóa AES-256-GCM, phần 512 KB, `location` từng file) chuyển vào package `@tms/files` cho tutor-service và academic-service, mỗi service giữ bảng `stored_files` riêng (hạn mức 200 MB + 500 MB); nội dung buổi (chủ đề, tóm tắt, dặn dò, link Meet / Zoom của lớp hoặc từng buổi, BR-AC-02: gia đình nhận link từ 15 phút trước giờ học), tài liệu (tệp ≤ 5 MB hoặc link https, gắn lớp hoặc buổi), bài tập (đề, tệp, `dueAt`, `allowLate`, thang điểm), bài nộp (văn bản và / hoặc tối đa 5 tệp ≤ 5 MB: ảnh, PDF, Office, âm thanh theo byte đầu; `NOT_SUBMITTED` / `SUBMITTED` / `LATE` / `RETURNED` / `GRADED`, quá hạn không nhận muộn → 422, phụ huynh nộp thay ghi `actedBy`), chấm điểm kèm nhận xét và tệp chữa (`GradeRecorded`, điểm quy về thang 10), tiến trình và báo cáo tháng (chuyên cần từ event điểm danh, tỷ lệ nộp đúng hạn, điểm và xu hướng so với tháng trước, nội dung buổi); quyền BR-AC-03 (gia sư của lớp, Giáo vụ, Admin thấy cả lớp, chỉ gia sư và Admin ghi; học sinh / phụ huynh chỉ phần của em; người ngoài 404, có test; trang lớp không trả link cho gia đình, học sinh đã rút không nhận link và không thấy buổi, tài liệu, bài tập đăng sau lúc rút). academic-service giữ bản sao lớp, roster, buổi, điểm danh từ event (`ClassCreated`, `ClassUpdated`, `ClassClosed`, `StudentEnrolled`, `StudentWithdrawn`, `SessionChanged`, `AttendanceRecorded`, `AttendanceCorrected`); lớp có từ trước được chép đầy đủ lần đầu truy cập qua `GET /internal/classes/{id}/roster`, `/internal/students/{id}/classes` (class-service) và `/internal/classes/{id}/sessions` (schedule-service), nên dữ liệu đang chạy không cần chép tay. Frontend: lớp học trực tuyến của gia sư (`/tutor/classes/{id}/learning`: link phòng học, nội dung buổi, tài liệu, giao bài, chấm bài), Bài tập (việc cần làm theo hạn nộp, nộp bài, điểm và nhận xét, buổi và tài liệu của lớp) và Tiến trình (báo cáo tháng, in được) cho học sinh và phụ huynh; e2e `academic.e2e.spec.ts`, test trình duyệt `academic.spec.ts`. **P6 xong** (2026-11-29): đơn xin nghỉ `LeaveRequest` (schedule-service; học sinh, phụ huynh chính hoặc phụ, Giáo vụ ghi nhận thay; trước giờ học, mỗi buổi một đơn còn hiệu lực; `late` khi gửi dưới 24 giờ, tính từ lúc gửi) quyết định điểm danh lúc gia sư lưu phiếu: đúng hạn → `EXCUSED` (C5), muộn → `ABSENT` (C4), học sinh dưới 18 tự gửi chờ phụ huynh chính đồng ý (`PENDING_PARENT`), tới giờ học chưa đồng ý → `ABSENT`; em vẫn đến thì gia sư chọn có mặt. Xác nhận buổi `SessionConfirmation`: academic-service phát `SessionNotesRecorded` lần đầu buổi có tóm tắt; có cả điểm danh và tóm tắt thì mỗi học sinh có một xác nhận, hạn 48 giờ (`SESSION_CONFIRM_WINDOW_HOURS`); học sinh từ 18 tuổi hoặc phụ huynh chính xác nhận hoặc phản ánh, quá hạn tự xác nhận (job mỗi giờ); Giáo vụ / Admin xử lý phản ánh: đúng (có thể sửa điểm danh của em qua luồng `AttendanceCorrected`, kể cả sau hạn sửa 48 giờ) hoặc bác bỏ. Gia sư đổi trạng thái điểm danh sau khi đã mở xác nhận → xác nhận của em về chờ, hạn 48 giờ mới, công chờ lại; em đã bị phản ánh → chỉ Giáo vụ / Admin sửa điểm danh của em (409 `ATTENDANCE_UNDER_REVIEW`); lý do xin nghỉ, lý do phản ánh không trả cho gia sư; phụ huynh phụ, học sinh chỉ rút đơn mình gửi. Trạng thái cả buổi (`AWAITING` / `DISPUTED` / `CLEARED`) đi sang billing bằng `SessionReviewChanged`; công chỉ được chi khi `CLEARED` (trạng thái công mới `AWAITING_CONFIRMATION`, `DISPUTED`; dòng điều chỉnh của buổi bị phản ánh cũng chờ; xem trước kỳ lương có `unsettled`); buổi học thử vẫn đủ đơn giá (C3), không ai có mặt vẫn không có công (BR-PY-01); test ca biên C3–C6 ở `pay-rules.int.spec.ts`. Dữ liệu cũ: buổi đã điểm danh trước P6 được ghi `CLEARED` ở cả schedule (kèm `SessionReviewChanged` hẹn 10 phút) và billing (mọi buổi đã có công), không hỏi gia đình lại. Đánh giá gia sư 1–5 kèm nhận xét gửi cùng xác nhận, chỉ khi em có mặt, mỗi học sinh – gia sư – tháng một lần; Giáo vụ duyệt → `TutorRatingApproved` (không có học sinh) → tutor-service tính điểm trung bình và 10 nhận xét mới nhất trên danh bạ. Frontend: Xin nghỉ, Xác nhận buổi học (học sinh, phụ huynh; phụ huynh chính đồng ý đơn của con), Phản ánh và Duyệt đánh giá (Giáo vụ, Admin), phiếu điểm danh hiện đơn xin nghỉ và xác nhận của gia đình, hồ sơ công khai hiện đánh giá; e2e `attendance-pay.e2e.spec.ts` (báo nghỉ sát giờ → thu phí, không công; phản ánh giữ công đến khi Giáo vụ xử lý), test trình duyệt `session-feedback.spec.ts`. Tiếp theo: P7. Nguồn: đề xuất "Chuyển đổi sang mô hình Trung tâm Gia sư & Đào tạo" của chủ dự án. Trọng tâm là **trung tâm (Admin, Giáo vụ)** và **học sinh / phụ huynh**. Phần gia sư chỉ được ghi lại và so sánh với những gì đã có ([docs/07](07-gia-su-spec.md)), không làm lại.
> Thuật ngữ chuẩn nằm trong [GLOSSARY.md](../GLOSSARY.md). "Gia sư" trong tài liệu này là `Tutor`.

## 1. Quyết định đã chốt

| # | Quyết định | Nguồn |
|---|---|---|
| C1 | Đăng nhập **Google hoặc email + mật khẩu đã xác minh** (ADR-0004 bản 2026-11-27). **Không** làm theo câu "chỉ Google" của bản đề xuất | Chủ dự án, 2026-11-29 |
| C2 | Thêm vai trò **`STAFF` (Giáo vụ)**: duyệt hồ sơ gia sư, tiếp nhận yêu cầu học, ghép gia sư, xếp học thử, quản lý lớp, học sinh, hóa đơn, khiếu nại. **Không** xem số tài khoản ngân hàng đầy đủ, không chi lương, không xem nhật ký audit, không phân quyền. Chỉ ADMIN cấp hoặc thu hồi vai trò STAFF. Không ai tự chọn STAFF hay ADMIN khi đăng ký | Chủ dự án |
| C3 | **Học thử** (1–2 buổi mỗi yêu cầu): miễn phí cho gia đình; trung tâm trả gia sư **đủ** đơn giá buổi của phân công đó | Chủ dự án |
| C4 | **Vắng không phép, hoặc báo nghỉ dưới 24 giờ trước giờ học**: thu phí gia đình (theo `chargeAbsent` của lớp, BR-BI-08); gia sư **không** được công cho học sinh đó. Quy tắc cũ "cả lớp không ai đến thì không có công" (BR-PY-01) giữ nguyên | Chủ dự án |
| C5 | Báo nghỉ **từ 24 giờ trở lên** trước giờ bắt đầu thì là nghỉ có phép (`EXCUSED`): không thu phí, không tính công | Mặc định, theo khung 24h ở C4 |
| C6 | Sau buổi học, học sinh hoặc phụ huynh **xác nhận hoàn thành** hoặc **gửi phản ánh trong 48 giờ**. Quá 48 giờ thì tự xác nhận. Buổi đang bị phản ánh thì công **chưa** đủ điều kiện chi trả cho đến khi Giáo vụ xử lý xong | Đề xuất + trùng khung 48 giờ sửa điểm danh đang có |
| C7 | Chu kỳ chốt lương: **theo tháng**, giữ luồng sandbox một QR tự chia ([docs/07 §6](07-gia-su-spec.md)) | Đã có |
| C8 | Lưu file: **giữ RTDB qua port `FileStorage`** (docs/07 §5), không thêm MinIO. Nếu cần S3 thì thêm `S3FileStorage` mà không phải sửa nghiệp vụ | Quyết định trước của chủ dự án; đĩa VPS đã dùng 81% |
| C9 | Một trung tâm (ADR-0001). Học sinh và phụ huynh là **khách hàng của trung tâm**. Một học sinh học nhiều lớp với nhiều gia sư; bỏ `Student.tutorId` | Đề xuất |
| C10 | Hóa đơn học phí thu về **tài khoản trung tâm**. Gia đình chỉ thấy học phí niêm yết; gia sư chỉ thấy đơn giá công của mình (`PayRate`), không thấy học phí hay biên lợi nhuận | Đề xuất + docs/07 C1 |

## 2. So sánh phần gia sư với những gì đã có (chỉ ghi lại)

| Đề xuất | Hiện có | Ghi chú |
|---|---|---|
| Trạng thái `DRAFT → PENDING_REVIEW → APPROVED / NEED_UPDATE / REJECTED / SUSPENDED` | `DRAFT → SUBMITTED → VERIFIED / NEEDS_CHANGES / REJECTED`, `SUSPENDED` | Giống về nghĩa, khác tên. Giữ tên trong code; giao diện ghi "Đã xác minh bởi Trung tâm" |
| Ảnh chân dung, **CCCD / hộ chiếu** | Không thu (BR-TU-02) | Cố ý không làm: giảm dữ liệu nhạy cảm (Nghị định 13/2023). Xác minh bằng thẻ SV, bằng cấp |
| Sinh viên / Giáo viên – cử nhân | `STUDENT`, `TEACHER`, `GRADUATE` | Có |
| Trường, ngành, năm, thẻ SV, bằng, chứng chỉ sư phạm | `credentials` + file mã hóa trên RTDB | Có. Chưa có trường "ngành" và "năm tốt nghiệp" riêng |
| GPA, bảng điểm từng môn | GPA trên hồ sơ, file bảng điểm | **Chưa** có bảng điểm từng môn (`transcript_entries`) |
| Chứng chỉ có ngày hết hạn, cảnh báo khi hết hạn | Trường `expiresAt` | **Chưa** tự bỏ dấu xác minh (BR-TU-06) |
| Môn × khối × **chương trình** (Bộ GD, Chuyên, Quốc tế) | Môn × khoảng khối | **Chưa** có chương trình |
| Hình thức OFFLINE / ONLINE / HYBRID | Suy ra từ khu vực (`LOCAL`, `ONLINE`, `ABROAD`) | Đủ dùng |
| Khu vực VN theo tỉnh → phường/xã; nước ngoài + múi giờ IANA | Có (34 tỉnh, 3.321 phường/xã) | Có |
| Khung giờ dạy theo thứ | `availabilities` | Có. **Lịch trống thực tế** (trừ buổi đã xếp) làm ở P3 vì trung tâm dùng nó để ghép |
| Hồ sơ công khai không lộ CCCD, SĐT, email | Chưa có trang công khai | Làm ở P3 (phía phụ huynh / học sinh xem) |
| Minh chứng học viên, đánh giá, thống kê tự động | Chưa có (BR-TU-05) | Đánh giá sau buổi do trung tâm duyệt làm ở P6; thống kê tự động ở P3 |
| `TutorSessionRate` theo phân công | `PayRate` theo lớp | Có |
| Số tài khoản **hoặc số thẻ NAPAS 9704…** | Chỉ số tài khoản, **không lưu số thẻ** | Cố ý không lưu số thẻ (quyết định đã chốt) |
| Mỗi gia sư một VietQR, phiếu lương (payslip) | Một QR sandbox cho cả kỳ, tự chia; gia sư xem công từng buổi ở `/tutor/pay` | Đã chọn cách tự chia; chưa có payslip tải về |
| `PayoutAdjustment` cho kỳ sau | Dòng `ADJUSTMENT` của công | Có |

## 3. Học sinh, phụ huynh và gia đình

### 3.1 Tài khoản và liên kết gia đình

- Học sinh **tự tạo tài khoản** (Google hoặc email đã xác minh), chọn vai trò STUDENT, khai họ tên và ngày sinh. Hệ thống tạo hồ sơ `Student` của trung tâm, không thuộc gia sư nào.
- **Dưới 18 tuổi** (tính theo ngày sinh, giờ Việt Nam): phải có **phụ huynh chính** đã liên kết (hai bên xác nhận) thì mới được ghi danh vào lớp có thu phí. Học thử miễn phí (C3) không cần.
- **Từ 18 tuổi**: được tự là Payer (`SELF`), không bắt buộc có phụ huynh.
- Liên kết hai chiều, cùng một cơ chế **mã liên kết gia đình** (`FamilyLink`):
  - Phụ huynh tạo hồ sơ con, rồi mời bằng email của con, hoặc sinh **mã 6 chữ số, hiệu lực 72 giờ, dùng một lần**. Con đăng nhập rồi nhập mã, hoặc mở link, thì được gắn vào đúng hồ sơ đó.
  - Học sinh đã có tài khoản thì nhập email phụ huynh, hoặc sinh mã hoặc link mời giám hộ. Phụ huynh đăng nhập và **xác nhận** thì thành phụ huynh của em; phụ huynh đầu tiên được liên kết thành phụ huynh chính.
  - Mã được băm khi lưu. Sinh mã mới thì mã cũ mất hiệu lực (kể cả khi sinh nhiều mã cùng lúc, chỉ còn một mã dùng được). Mỗi lần liên kết hoặc gỡ liên kết đều ghi Change record.
  - Chống dò mã, theo cách nhập:
    - **Mở link trong email** (link mang `linkId`, biết đúng mã nào): nhập sai 5 lần thì **khóa mã đó**, kể cả nhập đúng sau đó cũng không dùng được.
    - **Chỉ nhập 6 chữ số** (không có link): mã sai không chỉ ra được mã nào để khóa, nên giới hạn tính theo **tài khoản**: mỗi tài khoản sai tối đa 5 lần trong 1 giờ, lần sau trả 429 (đếm và ghi lần sai là một bước nguyên tử, gửi dồn nhiều yêu cầu cùng lúc cũng chỉ 5 lần được xét). Mã dành cho loại tài khoản kia (phụ huynh nhập mã mời con, học sinh nhập mã mời giám hộ) cũng tính là sai, để không lộ là mã đó đang dùng được.
- **Con nhỏ chưa có email**: phụ huynh quản lý hồ sơ con và có chế độ **"Xem như con"** (xem tài liệu, nộp bài hộ). Mọi thao tác ghi `actedBy = <phụ huynh>`. Về sau gắn email của con thì tách thành tài khoản STUDENT riêng, giữ nguyên lịch sử (vì lịch sử gắn với `Student.id`, không gắn với tài khoản).
- Quy tắc riêng tư cũ vẫn giữ: chỉ phụ huynh chính xem học phí; tự đăng ký không tự liên kết theo email (ADR-0004), chỉ mã hoặc lời mời đã được xác nhận mới liên kết.

### 3.2 Hồ sơ người học (`LearningProfile`, student-service)

Trường, khối, chương trình (`MOET`, `SPECIALIZED`, `INTERNATIONAL`, `BILINGUAL`), học lực hiện tại theo môn, mục tiêu, khu vực (phường/xã hoặc quốc gia + múi giờ), hình thức mong muốn, **khung giờ rảnh** theo thứ. Học sinh hoặc phụ huynh (chính hoặc phụ) đều sửa được. Gia sư của các lớp em đang học xem được; Giáo vụ xem được hết.

**Khảo sát đầu vào** (`PlacementSurvey`): một bảng hỏi ngắn theo môn (tự đánh giá mức độ, điểm gần nhất, phần còn yếu, mục tiêu), gắn với yêu cầu học. Đây không phải bài kiểm tra có chấm tự động.

## 4. Tìm kiếm, yêu cầu học, ghép gia sư, học thử

### 4.1 Tìm kiếm (P3)

- **Lớp đang tuyển sinh** (`GET /classes/catalog`): lớp `OPEN`, gia sư `VERIFIED`, còn chỗ. Lọc theo môn, khối, khu vực, online/offline, thứ và giờ, học phí niêm yết.
- **Danh bạ gia sư đã xác minh** (`GET /tutors/directory`, cần đăng nhập): tên hiển thị, loại gia sư, trường, môn × khối đã duyệt, chứng chỉ đã duyệt (tên, điểm, nhãn "Đã xác minh bởi Trung tâm"), khu vực, **lịch trống thực tế**, thống kê (số buổi đã dạy, số học sinh, điểm đánh giá trung bình). **Không** có email, số điện thoại, file, số hiệu văn bằng.
- Lịch trống thực tế = khung giờ dạy của gia sư trừ các buổi `SCHEDULED` trong 4 tuần tới. Tutor-service giữ bản sao buổi theo event, không gọi đồng bộ sang schedule-service.
- Học sinh có **danh sách yêu thích** (lớp, gia sư) và nút **"Gửi đề xuất cho phụ huynh"**. Phụ huynh duyệt thì hệ thống tạo yêu cầu học (4.2); từ chối thì ghi lý do.

### 4.2 Yêu cầu học (`LearningRequest`) và điều phối (P4)

Hai kịch bản đều tạo `LearningRequest`:

1. **Chọn lớp có sẵn hoặc chỉ định gia sư**: Giáo vụ kiểm tra lịch rồi xác nhận phân công.
2. **Phiếu yêu cầu**: môn, khối, mục tiêu, khu vực / online, lịch mong muốn, yêu cầu về gia sư, ngân sách, khảo sát đầu vào. Giáo vụ lọc kho gia sư và gửi **1–3 đề xuất**; phụ huynh hoặc học sinh ≥ 18 tuổi chọn một.

Trạng thái: `SUBMITTED → MATCHING → PROPOSED → TRIAL_SCHEDULED → TRIAL_DONE → ENROLLED`. Nhánh phụ: `→ CANCELLED`, và `TRIAL_DONE → MATCHING` khi **đổi gia sư** (giữ nguyên phiếu, không phải nhập lại). Mỗi bước ghi người làm và thời điểm.

**Học thử**: tối đa 2 buổi mỗi lần ghép. Buổi học thử là `Session.kind = TRIAL` của một lớp tạm (`Class.kind = TRIAL`, không thu phí, C3). Sau học thử:

- Gia sư nộp **đánh giá đầu vào và lộ trình đề xuất**.
- Học sinh và phụ huynh gửi **mức độ phù hợp** (1–5 kèm nhận xét).
- Phù hợp thì Giáo vụ chuyển sang **ghi danh chính thức** vào lớp thật, theo luồng ghi danh hiện có (hóa đơn, `AWAITING_PAYMENT`). Không phù hợp thì đổi gia sư.

**Gia sư đang bị yêu cầu** chỉ thấy yêu cầu sau khi Giáo vụ đề xuất họ: tên học sinh, khối, mục tiêu, lịch, khu vực ở mức phường/xã. Không thấy liên lạc của gia đình.

## 5. Lớp học trực tuyến và tiến trình (P5, P6)

### 5.1 academic-service (mới, `academic_db`, cổng 3005)

Đã thiết kế trong docs/07 §4. Ở đây xác nhận phạm vi:

- **Nội dung buổi**: chủ đề, tóm tắt sau buổi, dặn dò, link phòng học (BR-AC-02).
- **Tài liệu**: file (≤ 5 MB, qua `FileStorage` trên RTDB) hoặc link; gắn với lớp hoặc với buổi.
- **Bài tập**: tiêu đề, hướng dẫn, file đề, `dueAt`, `allowLate`, thang điểm (mặc định 10). Học sinh nộp ảnh, PDF, file, audio (≤ 5 MB mỗi file, tối đa 5 file) hoặc văn bản. Trạng thái bài nộp của học sinh: `NOT_SUBMITTED`, `SUBMITTED`, `LATE`, `RETURNED` (cần làm lại), `GRADED`. Gia sư chấm điểm, nhận xét, đính kèm file chữa.
- **Tiến trình**: tỷ lệ chuyên cần (từ event điểm danh), tỷ lệ nộp đúng hạn, điểm theo thời gian, nhận xét sau buổi. **Báo cáo tháng** cho học sinh và phụ huynh (trang xem, chưa gửi email).
- Quyền (BR-AC-03): gia sư của lớp, STAFF, ADMIN thấy cả lớp. Học sinh, phụ huynh (và chế độ "xem như con") chỉ thấy phần của em. Người ngoài roster nhận 404.
- `FileStorage` chuyển vào package dùng chung để tutor-service và academic-service cùng dùng. Dữ liệu và metadata file vẫn thuộc service sở hữu.

### 5.2 Xin nghỉ và xác nhận buổi (P6)

- **Xin nghỉ** (`LeaveRequest`, schedule-service): học sinh hoặc phụ huynh gửi trước giờ học. Từ 24 giờ trở lên thì điểm danh tự ghi `EXCUSED` (C5); dưới 24 giờ thì vẫn nhận đơn nhưng ghi là vắng không phép (`ABSENT`, C4). Học sinh dưới 18 tự gửi thì **phụ huynh chính phải xác nhận**; tới giờ học mà chưa xác nhận thì tính theo C4. Đổi buổi là việc của Giáo vụ (dời buổi, đã có).
- **Xác nhận buổi** (`SessionConfirmation`): sau khi gia sư điểm danh **và** ghi nội dung buổi, học sinh (từ 18 tuổi) hoặc phụ huynh chính bấm xác nhận, hoặc gửi phản ánh kèm lý do. Hết 48 giờ không có gì thì tự xác nhận (C6). Phản ánh mở thì Giáo vụ xử lý: đúng (sửa điểm danh theo luồng có sẵn, tạo dòng điều chỉnh) hoặc bác bỏ. Gia sư đổi trạng thái điểm danh của em sau khi đã mở xác nhận thì gia đình xác nhận lại (hạn 48 giờ mới, công chờ lại), nên sửa sau khi gia đình đã xác nhận không tới được tiền công khi gia đình chưa xem; em đã bị phản ánh thì chỉ Giáo vụ sửa điểm danh của em. Lý do xin nghỉ, lý do phản ánh chỉ trung tâm xem, gia sư chỉ thấy trạng thái. Rút đơn xin nghỉ: người gửi hoặc phụ huynh chính.
- **Đủ điều kiện tính công** (BR-PY-01, mở rộng): buổi đã điểm danh, **đã có nội dung buổi**, đã qua 48 giờ, **không còn phản ánh mở**; buổi `TRIAL` theo C3; học sinh vắng theo C4. Một công mỗi buổi.
- **Đánh giá gia sư** (1–5 và nhận xét) gửi kèm lúc xác nhận buổi, tối đa một lần mỗi tháng cho mỗi cặp học sinh – gia sư. Giáo vụ duyệt trước khi công khai, ẩn tên học sinh (BR-TU-05).
- Cách cài đặt (P6): quy tắc chi tiết ở [docs/01](01-nghiep-vu.md) BR-SC-11, BR-SC-12, BR-TU-05; API ở [docs/02 §6](02-cac-service.md); điều kiện công ở docs/02 §8. Mốc 24 giờ tính từ lúc gửi đơn (đơn của con được phụ huynh chính đồng ý trước giờ học vẫn tính theo lúc con gửi). "Đã có nội dung buổi" là tóm tắt sau buổi (`summary`), không phải chủ đề ghi trước buổi. "Một công mỗi buổi": học sinh vắng (có phép hay không) không làm buổi có công, buổi nhóm có ít nhất một em có mặt thì vẫn một công.

## 6. Kiến trúc và các phase

**Ranh giới dữ liệu** (ADR-0003, mỗi service một database):

| Service | Thêm gì |
|---|---|
| identity | vai trò `STAFF`; ADMIN cấp hoặc thu hồi |
| student | bỏ `tutorId`; `FamilyLink`; `LearningProfile`; `PlacementSurvey`; quan hệ quyền gia sư ↔ học sinh **suy ra từ ghi danh** (bản sao roster nhận qua event) |
| class | `Class.kind` (`REGULAR`, `TRIAL`); catalog; `LearningRequest`, đề xuất, kết quả học thử, yêu thích, đề xuất cho phụ huynh |
| schedule | `Session.kind` (`REGULAR`, `TRIAL`, `MAKEUP`); `LeaveRequest`; `SessionConfirmation` (48 giờ) |
| academic (mới) | nội dung buổi, tài liệu, bài tập, bài nộp, điểm, tiến trình |
| tutor | danh bạ công khai, lịch trống thực tế, thống kê, đánh giá đã duyệt |
| billing | buổi học thử không thu phí và trả đủ công; vắng sát giờ thu phí, không công; công chờ khi buổi đang bị phản ánh |

| Phase | Nội dung | Xong khi |
|---|---|---|
| **P0** | Vai trò STAFF (identity, gateway, frontend), GLOSSARY, ADR-0004 (STAFF), ADR mới 0010 mô hình trung tâm, spec này | STAFF làm được việc của Giáo vụ, bị 403 ở chi lương, số tài khoản, audit, phân quyền; e2e và test trình duyệt xanh |
| **P1** | Bỏ `Student.tutorId` theo bước: thêm bảng quyền suy ra từ ghi danh → ghi song song → chuyển đọc → xóa cột. Học sinh thuộc trung tâm; STAFF/ADMIN quản lý tất cả; gia sư chỉ thấy học sinh trong lớp mình | Test phân quyền cho cả 5 vai trò ở student, class, schedule, billing; migration dữ liệu cũ đúng; e2e xanh |
| **P2** | Tài khoản học sinh tự tạo, liên kết gia đình (mã 6 số, email, link), quy tắc dưới / từ 18 tuổi khi ghi danh có phí, "xem như con", hồ sơ người học, khảo sát đầu vào | Kịch bản e2e: học sinh tự đăng ký → liên kết phụ huynh bằng mã → ghi danh lớp có phí; học sinh 17 tuổi chưa có phụ huynh bị chặn (422) |
| **P3** | Catalog lớp, danh bạ gia sư công khai (không có liên lạc), lịch trống thực tế, thống kê, yêu thích, đề xuất cho phụ huynh | Danh bạ không bao giờ trả email, SĐT, file (test); lọc đúng; đề xuất → phụ huynh duyệt → tạo yêu cầu học |
| **P4** | `LearningRequest`, Giáo vụ ghép (1–3 đề xuất), học thử miễn phí 1–2 buổi, phản hồi, đổi gia sư, chuyển sang ghi danh | e2e trọn luồng kịch bản 2, có một lần đổi gia sư; buổi học thử không sinh hóa đơn, có công đủ |
| **P5** | academic-service: nội dung buổi, tài liệu, bài tập, nộp bài, chấm, tiến trình, báo cáo tháng | Học sinh lớp khác nhận 404; nộp muộn đúng trạng thái; file ≤ 5 MB |
| **P6** | Xin nghỉ (24 giờ), phụ huynh xác nhận đơn của con, xác nhận buổi và phản ánh 48 giờ, công chờ khi có phản ánh, đánh giá gia sư được duyệt | Test các ca biên C3–C6 trong billing; e2e xin nghỉ sát giờ → thu phí, không công |
| **P7** | Bảng điều khiển Giáo vụ (yêu cầu chờ ghép, học thử, phản ánh, hóa đơn quá hạn), dữ liệu mẫu, deploy VPS (backup database trước) | Tất cả test xanh, deploy và kiểm tra trên app.timgiasu.date |

**Không làm gãy luồng cũ:** mỗi phase một PR, chỉ merge khi `pnpm build`, `pnpm lint`, `pnpm format:check`, unit + integration của service bị đổi, `pnpm test:e2e:host` và test trình duyệt đều xanh. Event mới phải có trong bảng docs/01 §5 cùng fixture hợp lệ và không hợp lệ (contract test).
