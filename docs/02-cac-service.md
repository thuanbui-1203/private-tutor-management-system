# 02. Danh mục service

> Sơ đồ liên quan: [architecture](diagrams/02-architecture.puml), [ERD](diagrams/03-erd.puml) (tổng quan và từng service), [sequence](diagrams/08-sequence-attendance-billing.puml), [tuyển dụng](diagrams/10-activity-tuyen-dung.puml), [vi phạm](diagrams/11-activity-vi-pham.puml), [lên cấp](diagrams/12-activity-len-rank.puml), [trả công](diagrams/13-activity-tra-cong.puml); danh sách đủ ở [docs/README](README.md).

## 1. Tổng quan

| # | Service | Port | DB | Vai trò | Bắt buộc cho MVP |
|---|---|---|---|---|:-:|
| 0 | `api-gateway` | 8080 | Redis | Cổng vào duy nhất, định tuyến, xác thực Firebase ID token, rate limit | ✔ |
| 1 | `identity-service` | 3001 | PostgreSQL `identity_db` + Firebase Auth | Vai trò, lời mời, quản lý gia sư (đăng nhập do Firebase Auth) | ✔ |
| 2 | `student-service` | 3002 | PostgreSQL `student_db` | Hồ sơ học sinh, phụ huynh | ✔ |
| 3 | `class-service` | 3003 | PostgreSQL `class_db` | Lớp học, học phí, ghi danh | ✔ |
| 4 | `schedule-service` | 3004 | PostgreSQL `schedule_db` | Lịch, buổi học, điểm danh | ✔ |
| 5 | `academic-service` | 3005 | PostgreSQL `academic_db` + Firebase Realtime Database (file) | Lớp học trực tuyến: nội dung buổi, tài liệu, bài tập, bài nộp, chấm điểm, tiến trình (§7, docs/08 §5.1) | ✔ |
| 6 | `billing-service` | 3006 | PostgreSQL `billing_db` | Hóa đơn, thanh toán, công nợ | ✔ |
| 7 | `notification-service` | 3007 | PostgreSQL `notification_db` + Redis | Gửi email, SMS, Zalo, push | Tùy chọn (BR-SYS-03) |
| 8 | `audit-service` | 3008 | PostgreSQL `audit_db` | Nhật ký kiểm toán: Access record, tra Change record ([ADR-0005](adr/0005-audit-log.md)) | ✔ |
| 9 | `tutor-service` | 3009 | PostgreSQL `tutor_db` + Firebase Realtime Database (file) | Hồ sơ gia sư, minh chứng, Admin xác minh (§9c) | ✔ |

**Hạ tầng dùng chung:**

| Thành phần | Port | Mục đích |
|---|---|---|
| PostgreSQL 18 (container) | 5432 | Một container, mỗi service một database và một login role riêng ([ADR-0003](adr/0003-postgresql-database-per-service.md)) |
| Firebase Authentication (dịch vụ ngoài) | – | Lưu mật khẩu, đăng nhập, cấp ID token ([ADR-0004](adr/0004-firebase-authentication.md)); gói Spark miễn phí |
| RabbitMQ 4.2 | 5672 / 15672 (UI) | Message broker, exchange `tms.events`, `tms.audit` và `tms.dlx` loại topic; user `tms` |
| Redis 7.4 | 6379 | Rate limit, cache, delayed job (BullMQ) |
| Mailpit | 1025 (SMTP) / 8025 (UI) | Hộp thư giả để test email ở môi trường dev |
| Prometheus 3.5 + Grafana 12.3 | 9090 / 3000 (chỉ 127.0.0.1) | Metrics; dashboard **TMS – Luồng API** theo dõi mọi endpoint ([docs/03 §8](03-cach-chay.md)) |
| Loki (tùy chọn, chưa có trong compose) | 3100 | Log tập trung |

**Nguyên tắc chung:**
- Mỗi service sở hữu riêng DB của mình. **Không** service nào truy cập DB của service khác.
- Giao tiếp đồng bộ qua REST (chỉ khi cần câu trả lời ngay), có timeout 2s, retry 2 lần và circuit breaker.
- Giao tiếp bất đồng bộ qua RabbitMQ. Event được ghi vào **Outbox table** trong cùng transaction với dữ liệu nghiệp vụ, sau đó mới publish.
- Bên nhận event phải **idempotent**: lưu `eventId` đã xử lý vào `processed_events`.
- Gateway chuyển xuống các header `X-User-Id`, `X-User-Role`, `X-Correlation-Id`.
- Mọi service đều có `GET /health/live`, `GET /health/ready`, `GET /metrics` và tài liệu Swagger tại `/docs`.
- Các nguyên tắc trên đã có sẵn trong package dùng chung [`@tms/common`](../packages/README.md): outbox + relay, consumer idempotent có retry và DLQ, `AuthGuard` đọc `X-User-*`, health / metrics, logger JSON mang `correlationId`, HTTP client nội bộ có timeout, retry và circuit breaker. Service không tự viết lại các phần này.

---

## 2. API Gateway

**Trách nhiệm:** định tuyến, xác thực Firebase ID token bằng Firebase Admin SDK (kiểm tra cả token đã bị thu hồi) rồi lấy hai custom claim `userId` (là `users.id` của Identity, UUID) và `role`, chuyển xuống thành `X-User-Id` và `X-User-Role`, rate limit theo IP và user (Redis), CORS, gán `X-Correlation-Id`.

| Đường dẫn (sau `/api`) | Chuyển tới | Xác thực |
|---|---|---|
| `POST /auth/invitations/{token}/accept` | identity-service | Không (public) |
| `POST /auth/register` | identity-service | ID token hợp lệ, chưa cần vai trò; gateway chuyển nguyên header `Authorization` để Identity tự xác thực |
| `/auth/**`, `/users/**` | identity-service | ID token có claim `userId` + `role` |
| `/students/{id}/classes` | class-service | Như trên |
| `/students/{id}/attendance` | schedule-service | Như trên |
| `/students/**`, `/parents/**`, `/family/**` | student-service | Như trên |
| `GET /classes/catalog`, `GET /tutors/directory`, `GET /tutors/directory/{id}`, `GET /price-list`, `GET /tutors/locations/provinces[/{code}/wards]` | class-service / tutor-service | **Khách** ([docs/10](10-giao-dien.md) 2.5): không token thì chuyển như khách (không `X-User-*`, giới hạn riêng theo IP `RATE_LIMIT_GUEST_PER_MINUTE`, mặc định 60); có token thì xác thực như dòng dưới |
| `/classes/**` (kể cả catalog `/classes/catalog`), `/favourites/**`, `/proposals/**`, `/learning-requests/**`, `/price-list/**` | class-service | Như trên |
| `/schedules/**`, `/sessions/**`, `/leave-requests/**`, `/session-confirmations/**`, `/tutor-ratings/**` | schedule-service | Như trên |
| `GET /calendar/{token}.ics` | schedule-service | Không (token riêng trong đường dẫn) |
| `/billing/**` | billing-service | ID token có claim `userId` + `role` |
| `/audit/**` | audit-service | Như trên (chỉ ADMIN, service tự kiểm tra) |
| `/tutors/**` (kể cả danh bạ `/tutors/directory`) | tutor-service | Như trên |
| `/academic/**` | academic-service | Như trên (quyền theo lớp, BR-AC-03, service tự kiểm tra) |
| `/notifications/**`, `/webhooks/**` | – | Trả 501 (ngoài phạm vi MVP, BR-SYS-03) |
| Mọi đường dẫn có đoạn `internal` | – | Trả 404: API nội bộ không bao giờ đi qua gateway |

**Cách gateway xử lý một request** (`backend/api-gateway/src/gateway`):

1. Giới hạn theo IP (Redis, cửa sổ 1 phút, `RATE_LIMIT_IP_PER_MINUTE`, mặc định 600) → quá thì 429 kèm `Retry-After`.
2. Xóa mọi header `X-User-*` và `Authorization` do client gửi.
3. Xác thực ID token (`verifyIdToken(token, checkRevoked = true)`): thiếu, sai, hết hạn, bị thu hồi → 401; hợp lệ nhưng chưa có claim → 403 (trừ `/auth/register`). Đường dẫn **khách** (tìm kiếm công khai, docs/10) không có token thì bỏ qua bước này và bước 4, chỉ tính thêm giới hạn khách theo IP; service nhận request không có `X-User-*` và chỉ cho qua ở route `@GuestAllowed()` (`@tms/common`), chỉ trả trường công khai.
4. Giới hạn theo người dùng (`RATE_LIMIT_USER_PER_MINUTE`, mặc định 300).
5. Gắn `X-User-Id` (claim `userId`, không bao giờ là `uid` của Firebase), `X-User-Role`, `X-Correlation-Id` rồi chuyển tiếp nguyên luồng (body không bị đọc ở gateway). Service không phản hồi → 502, quá 30 giây → 504.

6. Khi response xong (kể cả các trường hợp 401 / 403 / 404 / 429 / 501 ở trên), ghi một **Access record** lên exchange `tms.audit` cho audit-service: người dùng (nếu biết), IP, method, đường dẫn (token trong đường dẫn thay bằng `:token`), tên tham số query, mã trạng thái, thời gian, service đích ([ADR-0005](adr/0005-audit-log.md)). Không ghi body, header, giá trị query. RabbitMQ không có mặt thì bản ghi nằm trong file spool (`AUDIT_SPOOL_DIR`, volume `gateway-audit-spool`) và được gửi lại mỗi 5 giây khi broker trở lại; metric `tms_audit_access_records_total{outcome}` đếm published / spooled / replayed / dropped.

Redis không hoạt động thì gateway bỏ qua giới hạn (ghi log) thay vì chặn toàn bộ API. CORS cho các origin trong `CORS_ORIGINS` (mặc định `http://localhost:5173`).

### 2b. Ma trận quyền: Admin và Giáo vụ (`STAFF`)

Gateway chỉ chuyển claim `role` xuống (`X-User-Role`); **mỗi service tự kiểm tra** bằng `@Roles(...)` và phạm vi dữ liệu (`isCentreRole` trong `@tms/contracts`: ADMIN và STAFF không bị giới hạn theo gia sư). Giáo vụ làm việc vận hành trung tâm thay Admin, trừ tiền lương, số tài khoản ngân hàng, nhật ký và phân quyền ([docs/08 C2](08-trung-tam-spec.md)). Cột "Giáo vụ" là kết quả khi gọi qua gateway; `tests/e2e/src/staff.e2e.spec.ts` kiểm tra cả hai chiều.

| Nhóm việc | Đường dẫn | ADMIN | STAFF |
|---|---|---|---|
| Duyệt hồ sơ gia sư, xem file minh chứng, "Xem thông tin" gia sư (docs/11 §8) | `/tutors`, `/tutors/{id}`, `/tutors/{id}/review`, `/tutors/{id}/credentials/{cid}/file` | ✔ | ✔ |
| "Lên rank" gia sư bằng tay (docs/11 §1) | `POST /tutors/{id}/rank-up` | ✔ | 403 |
| "Duyệt Up Rank": hàng chờ lên cấp và duyệt (docs/11 §6) | `GET /tutors/up-rank`, `GET /tutors/{id}/up-rank`, `POST /tutors/{id}/up-rank` | ✔ | 403 |
| "Quản lý vi phạm": xem danh sách, ghi vi phạm bằng tay (docs/11 §5) | `GET /tutors/violations`, `POST /tutors/{id}/violations` | ✔ | ✔ |
| Chấp nhận / không chấp nhận giải trình, quyết định cho thôi việc (docs/11 §5) | `POST /tutors/violations/{id}/decision`, `POST /tutors/violations/{id}/dismissal` | ✔ | 403 |
| Chuyển lớp sang gia sư khác (BR-CL-08) | `POST /classes/{id}/transfer` | ✔ | 403 |
| Tuyển dụng gia sư: vòng CV, email mời, kết quả, nhận / từ chối ứng viên (docs/11 §4) | `/tutors/{id}/recruitment/**`, `GET /tutors/recruitment/defaults`, `VERIFY` / `REJECT` ứng viên ở `/tutors/{id}/review` | ✔ | 403 |
| "Xem thông tin" tài khoản học sinh / phụ huynh (docs/11 §8) | `GET /students/accounts/{userId}` | ✔ | ✔ |
| "Duyệt phụ huynh": hàng chờ, duyệt / từ chối kèm lý do ([docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) Q1a) | `GET /parents/verifications`, `POST /parents/{id}/review` | ✔ | ✔ |
| Tài khoản ngân hàng của gia sư, che số (docs/11 §8) | `GET /billing/bank-accounts/tutors/{id}` | ✔ | 403 |
| Xem danh sách người dùng | `GET /users`, `GET /users/{id}` | ✔ | ✔ |
| Mời phụ huynh / học sinh | `POST /auth/invitations` | ✔ | ✔ |
| Học sinh, phụ huynh, đổi trạng thái học sinh | `/students/**`, `/parents/**` | ✔ | ✔ (học sinh thuộc trung tâm, không ghi gia sư, docs/08 C9) |
| Lớp, ghi danh | `/classes/**`, `/students/{id}/classes` | ✔ | ✔ (tạo lớp phải ghi `tutorId`: Giáo vụ không dạy) |
| Lịch lặp, buổi học, hủy / dời / bù buổi | `/schedules/**`, `/sessions/**` | ✔ | ✔ |
| Điểm danh: xem, ghi, sửa trong 48 giờ | `/sessions/{id}/attendance`, `/students/{id}/attendance` | ✔ | ✔ |
| Hóa đơn: xem, hủy và phát hành thay thế, công nợ | `/billing/invoices/**` (trừ `/qr`), `/billing/enrollments/{id}/invoice`, `/billing/students/{id}/**` | ✔ | ✔ |
| Ghi nhận thanh toán, bút toán đảo | `POST /billing/invoices/{id}/payments`, `POST /billing/payments/{id}/reversal` | ✔ | ✔ |
| Ẩn danh học sinh | `DELETE /students/{id}` | ✔ | 403 |
| Báo cáo doanh thu | `/billing/reports/revenue` | ✔ | 403 |
| Chi trả công gia sư (tiền công theo lớp, công dạy, chốt kỳ, QR chi) | `/billing/payroll/**` (trừ webhook của nhà cung cấp) | ✔ | 403 |
| Số tài khoản ngân hàng đầy đủ của người thanh toán | `GET /billing/bank-accounts` | ✔ | 403 |
| Mã VietQR của hóa đơn (luôn là tài khoản trung tâm `BILLING_BANK_*`, docs/08 C10) | `GET /billing/invoices/{id}/qr` | ✔ | ✔ (P8: không còn là tài khoản riêng của gia sư) |
| Tài khoản ngân hàng của chính mình | `/billing/bank-account`, `/billing/bank-account/consent` | ✔ | 403 (Giáo vụ không nhận hay trả tiền qua hệ thống) |
| Nhật ký kiểm toán | `/audit/**` | ✔ | 403 |
| Đổi vai trò, cấp / thu hồi `STAFF`, vô hiệu hóa người dùng | `PATCH /users/{id}` | ✔ | 403 |
| Hồ sơ gia sư của chính mình | `/tutors/me/**` | ✔ (Admin có dạy) | 403 |
| Catalog lớp, danh bạ gia sư (mọi vai trò đã đăng nhập), yêu cầu học | `GET /classes/catalog`, `/tutors/directory/**`, `GET /learning-requests` | ✔ | ✔ |
| Ghép gia sư: nhận yêu cầu, đề xuất 1–3 gia sư, xếp học thử, đổi gia sư, ghi danh chính thức, hủy | `/learning-requests/{id}/take`, `/matches` (không kèm `payRate`), `/choose`, `/trial`, `/switch-tutor`, `/enroll`, `/cancel` | ✔ | ✔ |
| Đơn giá công riêng (VND/giờ) của đề xuất, thành đơn giá của lớp chính thức (docs/11 §1): Giáo vụ gửi `payRate` → 403 `PAY_RATE_ADMIN_ONLY` | `PUT /learning-requests/{id}/matches/{matchId}/pay-rate`, `payRate` trong `/matches` | ✔ | 403 |
| Lớp học trực tuyến: xem nội dung buổi, tài liệu, bài tập, bài nộp, tiến trình của mọi lớp | `GET /academic/**` | ✔ | ✔ |
| Ghi nội dung buổi, link phòng học, tài liệu, giao bài, chấm bài (gia sư của lớp và Admin, BR-AC-03) | `PUT /academic/classes/{id}/meeting`, `PUT /academic/sessions/{id}/note`, `POST /academic/classes/{id}/materials`, `/assignments`, `POST /academic/submissions/{id}/grade` | ✔ | 403 (Giáo vụ không dạy) |
| Đơn xin nghỉ: xem mọi đơn, ghi nhận thay gia đình (docs/08 §5.2) | `GET /leave-requests`, `POST /leave-requests` | ✔ | ✔ |
| Phản ánh sau buổi học: hàng đợi, xử lý (đúng: sửa điểm danh qua luồng có sẵn; bác bỏ) | `GET /session-confirmations?status=DISPUTED`, `POST /session-confirmations/{id}/resolve` | ✔ | ✔ |
| Duyệt đánh giá gia sư trước khi công khai (BR-TU-05) | `GET /tutor-ratings`, `POST /tutor-ratings/{id}/approve`, `/reject` | ✔ | ✔ |
| Bảng điều khiển trung tâm (docs/08 P7): số yêu cầu chờ ghép, học thử sắp tới, phản ánh đang mở, hóa đơn quá hạn, hồ sơ gia sư và đánh giá chờ duyệt | `GET /learning-requests/dashboard`, `GET /sessions/dashboard`, `GET /billing/invoices/dashboard`, `GET /tutors/dashboard` | ✔ | ✔ |
| Bảng học phí niêm yết (docs/10 2.1): xem mọi dòng kể cả cũ / sắp áp dụng | `GET /price-list?all=true` | ✔ | ✔ |
| Bảng học phí niêm yết: thêm, sửa, xóa | `POST /price-list`, `PATCH`, `DELETE /price-list/{id}` | ✔ | 403 |
| Gửi hóa đơn qua email tới người thanh toán (docs/10 2.12) | `POST /billing/invoices/{id}/email` | ✔ | ✔ |

Không ai tự chọn `STAFF` hay `ADMIN` ở `POST /auth/register` (400). Frontend ẩn các mục bị cấm khỏi menu của Giáo vụ và chặn mở thẳng đường dẫn (`staffMayOpen` trong `frontend/src/lib/nav.ts`), nhưng đó chỉ là trải nghiệm; quyền thật do service quyết định.
---

## 3. Identity Service

**Dữ liệu:** `users` (`id` UUID dùng làm id người dùng trong toàn hệ thống, `firebase_uid`, email, vai trò, trạng thái), `invitations`, `outbox_events`. Mật khẩu và phiên đăng nhập nằm ở Firebase Authentication, không lưu trong `identity_db` ([ADR-0004](adr/0004-firebase-authentication.md)).

Đăng nhập, làm mới token, đăng xuất và quên mật khẩu do **Firebase client SDK** ở frontend gọi thẳng tới Firebase, không qua Identity Service.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| POST | `/auth/register` | Lần đăng nhập đầu: tạo tài khoản Firebase ở frontend, rồi gọi endpoint này để tạo bản ghi `users` và gán vai trò tự chọn `TUTOR`, `PARENT` hoặc `STUDENT`. Chọn `ADMIN` hay `STAFF` → 400. Học sinh gửi thêm `profile` (`fullName`, `dob`, ngày sinh hợp lý: 3–100 tuổi) thì `UserRegistered` mang theo để student-service tạo hồ sơ `Student` của chính em ([docs/08 §3.1](08-trung-tam-spec.md)); vai trò khác gửi `profile` → 400 | ID token hợp lệ, chưa có vai trò |
| POST | `/auth/invitations` | Mời phụ huynh hoặc học sinh (body `email`, `fullName`, `role` = `PARENT` / `STUDENT`): tạo tài khoản Firebase chưa có mật khẩu, bản ghi `users` `PENDING` và lời mời riêng (1 lần, 7 ngày, chỉ lưu SHA-256 của token, BR-AU-02); phát `InvitationCreated`. Gửi lại cho người còn `PENDING` sẽ thu hồi link cũ. Identity gửi email kích hoạt (link `<FRONTEND_URL>/invite/<token>`) qua SMTP (`SMTP_*`; Mailpit khi phát triển); gửi lỗi chỉ ghi log, lời mời vẫn còn và gửi lại được. Ngoài production, response kèm `acceptUrl` để test | TUTOR, ADMIN, STAFF |
| POST | `/internal/invitations` | Như trên, cho student-service khi tạo học sinh (BR-ST-04); body thêm `invitedBy`. Gateway chặn `/internal/**` | Nội bộ |
| POST | `/internal/family-invitations` | Email mã liên kết gia đình (`InternalFamilyInvitationRequest`: `to`, `direction`, `inviterName`, `studentName`, `linkId`, `code`, `expiresAt`) cho student-service, cùng đường SMTP với email kích hoạt (Mailpit khi phát triển). Link trong email là `<FRONTEND_URL>/family/link?id=<linkId>`. Không tạo tài khoản; trả `{ sent }` | Nội bộ |
| GET | `/internal/users/{id}` | `InternalUserResponse` (email, vai trò, trạng thái) cho student-service (email của học sinh tự đăng ký, của phụ huynh tự khai) | Nội bộ |
| POST | `/auth/invitations/{token}/accept` | Kích hoạt tài khoản từ lời mời (body `password`, tối thiểu 8 ký tự): đặt mật khẩu qua Firebase Admin SDK, gán claim `userId` + `role`, chuyển `ACTIVE`, phát `UserRegistered`. Token không tồn tại → 404; đã dùng, đã thu hồi hoặc hết hạn → 410 | Public |
| GET | `/users/me` | Thông tin người đang đăng nhập, kèm thẻ liên hệ (`fullName`, `phone`, `provinceCode`, docs/11 S1) | Đã đăng nhập |
| PATCH | `/users/me` | Giáo vụ / Admin tự sửa thẻ liên hệ (`fullName`, `phone` = số di động Việt Nam 10 chữ số, `provinceCode`), đều không bắt buộc. Gia sư, phụ huynh, học sinh sửa ở service của mình, identity giữ bản sao từ `TutorContactChanged` / `FamilyContactChanged` | ADMIN, STAFF |
| GET | `/users?role=&status=&q=&ids=`, `/users/{id}` | Danh sách người dùng (mới nhất trước), một người dùng. `q` tìm theo họ tên, email, mã định danh (`GS.C.26123`, `HS.26007` hoặc một phần), số điện thoại (từ 3 chữ số), tỉnh / thành (không dấu cũng được); `ids` (cách nhau bằng dấu phẩy, tối đa 200) chỉ lấy các tài khoản đó, docs/11 S1. Mỗi tài khoản có `code`: mã `GS` của gia sư, `HS` của học sinh (bản sao từ `TutorContactChanged` / `FamilyContactChanged`, docs/11 S2), null với vai trò khác | ADMIN, STAFF |
| PATCH | `/users/{id}` | Quản lý người dùng; body `role` và / hoặc `status` (`ACTIVE` / `DISABLED`). Đổi vai trò cập nhật claim; đây là cách **duy nhất** cấp hoặc thu hồi vai trò `STAFF` (Giáo vụ, [docs/08 C2](08-trung-tam-spec.md)). Không cấp được `ADMIN` ở đây (400): `ADMIN` chỉ đến từ `ADMIN_EMAILS` ([ADR-0004](adr/0004-firebase-authentication.md)). Vô hiệu hóa khóa tài khoản Firebase (gia sư chỉ khi không còn lớp mở, BR-CL-08, gọi class-service `GET /internal/tutors/{id}/open-classes`); mọi thay đổi đều thu hồi phiên đăng nhập và ghi Change record. Admin không tự sửa tài khoản của mình | ADMIN |

**Phát event:** `UserRegistered`, `InvitationCreated`

**Nhận event:** `TutorContactChanged`, `FamilyContactChanged` (bản sao thẻ liên hệ trên tài khoản, docs/11 S1), `TutorRecruitmentChanged` (gửi email tuyển dụng qua SMTP tới email của tài khoản: mời phỏng vấn và dạy thử khi `INVITED`, báo nhận kèm mã khi `HIRED`, từ chối kèm lý do khi `REJECTED`; gửi lỗi chỉ ghi log, docs/11 §4)
**Nhận event:** không có

---

## 4. Student Service

**Dữ liệu:** `students` (học sinh của trung tâm, không có `tutor_id`, [docs/08 C9](08-trung-tam-spec.md)), `tutor_students` (gia sư nào được xem học sinh nào, suy ra từ ghi danh), `parents`, `student_parents` (nhiều phụ huynh, đúng 1 phụ huynh chính: partial unique index trong database), `family_links` (mã liên kết gia đình, chỉ lưu HMAC của mã), `family_code_failures` (mã sai nhập không kèm link), `learning_profiles`, `placement_surveys` (docs/08 §3), `outbox_events`, `processed_events`. `students.self_registered`: em tự đăng ký tài khoản.

**Gia đình** ([docs/08 §3.1](08-trung-tam-spec.md), BR-ST-10, BR-ST-11): học sinh tự đăng ký có hồ sơ `Student` riêng gắn với tài khoản (từ `UserRegistered` có `fullName` + `dob`, hoặc `POST /students/me`), **không** tự gắn vào hồ sơ người khác tạo theo email (ADR-0004). Liên kết gia đình chỉ qua mã: 6 chữ số, hiệu lực 72 giờ, dùng một lần, lưu HMAC-SHA256 (`FAMILY_CODE_SECRET`), mã mới thu hồi mã cũ cùng học sinh và cùng chiều. Hai chiều: phụ huynh tạo hồ sơ con rồi sinh mã cho con (`PARENT_INVITES_CHILD`: con đăng nhập tài khoản học sinh, nhập mã thì hồ sơ thành của con, giữ nguyên lịch sử); học sinh sinh mã mời giám hộ (`STUDENT_INVITES_GUARDIAN`: phụ huynh nhập mã là xác nhận; phụ huynh đầu tiên thành phụ huynh chính, tức người thanh toán của em dưới 18). Nhập kèm `linkId` (link trong email): sai 5 lần thì khóa mã đó; nhập không kèm link: tối đa 5 lần sai mỗi giờ cho mỗi tài khoản (429), đếm và ghi lần sai trong một transaction giữ advisory lock theo tài khoản nên gửi dồn cũng không vượt được; không kèm link thì mã dành cho loại tài khoản kia cũng trả `FAMILY_CODE_INVALID` và bị đếm (chỉ khi kèm `linkId` mới trả `FAMILY_CODE_WRONG_ROLE`). Sinh mã khóa dòng học sinh (`FOR UPDATE`) nên mỗi học sinh và mỗi chiều chỉ có một mã dùng được. Tạo, dùng, khóa mã và mỗi lần liên kết đều ghi Change record. Mã lỗi: `PARENT_PROFILE_REQUIRED`, `FAMILY_CODE_INVALID` (kèm `attemptsLeft`), `FAMILY_CODE_LOCKED`, `FAMILY_CODE_EXPIRED` (410), `FAMILY_CODE_WRONG_ROLE`, `FAMILY_CODE_TOO_MANY_TRIES` (429), `FAMILY_ALREADY_HAS_PROFILE`, `FAMILY_ALREADY_LINKED`, `FAMILY_CHILD_HAS_ACCOUNT`.

**Gia sư dạy học sinh nào** (`tutor_students`, docs/08 P1): một học sinh học nhiều lớp với nhiều gia sư. Một dòng (gia sư, học sinh) được thêm khi `StudentEnrolled` (có `tutorId` của lớp) vào lớp của gia sư đó (`ENROLLED`), hoặc khi chính gia sư thêm học sinh để ghi danh vào lớp mình (`CREATED`); dữ liệu cũ được chép từ cột `students.tutor_id` đã bỏ (`LEGACY`). Dòng không bị xóa khi học sinh rời lớp: gia sư vẫn xem được học sinh mình đã dạy. Admin và Giáo vụ xem mọi học sinh, không cần dòng nào.

**Gia sư sửa học sinh khi nào** (BR-ST-09): bảng `tutor_students` chỉ quyết định ai *xem*. Từ S6 ([docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) A1) gia sư **không** còn sửa thông tin học sinh, thêm / bỏ / đổi phụ huynh hay sửa liên hệ phụ huynh (`PATCH /students/{id}`, `POST` / `DELETE /students/{id}/parents`, `POST /parents`, `PATCH /parents/{id}` → 403): đó là việc của Giáo vụ / Admin. Gia sư chỉ còn đổi trạng thái học sinh (`POST /students/{id}/status`); trước khi đổi, student-service hỏi class-service `GET /internal/students/{id}/tutors` ai đang dạy em (ghi danh `PENDING` / `AWAITING_PAYMENT` / `ACTIVE` / `PAUSED`). Gia sư được sửa khi không có gia sư nào khác trong danh sách đó, và chính mình có trong danh sách hoặc là người đã thêm em (`CREATED`, hoặc `LEGACY`: học sinh của mình trước P1). Ngược lại → 403 (gia sư vẫn xem được em). Không hỏi được class-service → 503 cho gia sư; Admin và Giáo vụ không hỏi.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/students?status=&q=&page=&pageSize=` | Danh sách học sinh (gia sư chỉ thấy học sinh mình dạy, đã dạy hoặc vừa thêm); `q` tìm theo tên hoặc mã `HS` (docs/11 S2). Mỗi học sinh có `code` `HS.<YY><XXX>` | TUTOR, ADMIN, STAFF |
| GET | `/students/accounts/{userId}` | "Xem thông tin" của tài khoản trên trang Người dùng (docs/11 §8): `{role: STUDENT, student}` (hồ sơ đủ như Giáo vụ xem) hoặc `{role: PARENT, parent, children}` (con liên kết kèm mã `HS`); tài khoản chưa gắn hồ sơ → 404 | ADMIN, STAFF |
| POST | `/students` | Tạo học sinh của trung tâm kèm phụ huynh (`parents`: liên kết `parentId` có sẵn hoặc nhập mới, `isPrimary`); mặc định gửi lời mời (`invite`). Không có `tutorId` (client cũ gửi thì bị bỏ qua). Gia sư tạo thì được xem ngay để ghi danh vào lớp mình | TUTOR, ADMIN, STAFF |
| GET | `/students/contacts?ids=` | Số điện thoại để gọi về mỗi học sinh (tối đa 100): của em, không có thì của phụ huynh chính (`from`: `STUDENT` / `PARENT`), cho cột Số điện thoại ở Yêu cầu học (docs/11 S1) | ADMIN, STAFF |
| GET | `/students/{id}` | Chi tiết học sinh, mỗi người xem một phần (xem dưới) | TUTOR (dạy em), ADMIN, STAFF, PARENT (con), STUDENT (bản thân) |
| PATCH | `/students/{id}` | Sửa thông tin | ADMIN, STAFF (gia sư → 403 từ S6, A1) |
| POST | `/students/{id}/parents` | Thêm / liên kết phụ huynh; `isPrimary: true` đổi phụ huynh chính. Phụ huynh nhập mới ở đây được coi là **đã duyệt** | ADMIN, STAFF (gia sư → 403 từ S6, A1) |
| DELETE | `/students/{id}/parents/{parentId}` | Bỏ liên kết phụ huynh (không bỏ được phụ huynh chính) | ADMIN, STAFF (gia sư → 403 từ S6, A1) |
| POST | `/students/me/self-pay` | "Tôi tự thanh toán" (S6, Q2b): học sinh **từ 18 tuổi**, người thanh toán vẫn là `PRIMARY_PARENT` nhưng **chưa có** phụ huynh liên kết, tự chuyển sang `SELF` (cần email; ghi Change record `student.self-pay`, phát `StudentUpdated`). Dưới 18 → 422 `MINOR_CANNOT_SELF_PAY`; đã có phụ huynh chính → 422 `ASK_THE_CENTRE` (nhờ Giáo vụ, BR-ST-05); đã `SELF` → 409 `ALREADY_SELF` | STUDENT |
| POST | `/students/{id}/status` | Đổi trạng thái theo sơ đồ (ACTIVE ↔ PAUSED, ACTIVE / PAUSED → DROPPED, ACTIVE → GRADUATED, DROPPED → ACTIVE; GRADUATED là trạng thái cuối); chuyển không hợp lệ → 409; phát `StudentStatusChanged` | TUTOR (một mình đang dạy em hoặc đã thêm em, BR-ST-09), ADMIN, STAFF |
| DELETE | `/students/{id}` | Ẩn danh, không bao giờ xóa hẳn (BR-ST-08): chỉ học sinh DROPPED / GRADUATED và mọi hóa đơn đã PAID / VOID (hỏi billing-service `GET /internal/students/{id}/open-invoices`); xóa tên, liên hệ, ghi chú, ngày sinh, giữ id; phát `StudentUpdated` với tên giả để Billing thay bản sao | ADMIN |
| GET | `/parents/me/children` | Danh sách con của phụ huynh đang đăng nhập (kèm `hasAccount`, `guardianRequired`, `paidEnrollmentBlock`) | PARENT |
| GET | `/parents/verifications?status=&q=&page=&pageSize=` | "Duyệt phụ huynh" (S6, Q1a): phụ huynh có tài khoản theo trạng thái duyệt (`PENDING` mặc định, `VERIFIED`, `REJECTED`), kèm các con liên kết (mã `HS`, tên, ngày sinh, chính / phụ, con có tài khoản chưa). `q` tìm ở server theo tên, email, số điện thoại, tên hoặc mã `HS` của con | ADMIN, STAFF |
| POST | `/parents/{id}/review` | Duyệt (`{decision: VERIFY}`) hoặc từ chối (`{decision: REJECT, reason}`, lý do bắt buộc, phụ huynh thấy) phụ huynh; đã ở trạng thái đó → 409. Ghi Change record `parent.verify` / `parent.reject` | ADMIN, STAFF |
| POST | `/students/me` | Học sinh tự đăng ký chưa khai họ tên, ngày sinh thì hoàn tất hồ sơ (`fullName`, `dob`, `school?`, `grade?`); đã có hồ sơ → 409. Từ 18 tuổi người thanh toán là chính em (`SELF`), dưới 18 là phụ huynh chính sẽ liên kết sau | STUDENT |
| GET, PUT | `/parents/me` | Thông tin của chính phụ huynh (họ tên, số điện thoại di động Việt Nam 10 chữ số bắt buộc, `provinceCode` không bắt buộc; email lấy từ tài khoản), kèm `verification` và `rejectionReason`. Phụ huynh tự khai lần đầu ở `PENDING` (chờ Giáo vụ duyệt); bị từ chối mà lưu lại thông tin thì về `PENDING` để duyệt lại. Chưa có → 404 `PARENT_PROFILE_REQUIRED` | PARENT |
| POST | `/parents/me/children` | Phụ huynh thêm hồ sơ con và là phụ huynh chính (người thanh toán); con chưa có tài khoản thì phụ huynh dùng "Xem như con" | PARENT |
| POST | `/family/codes` | Sinh mã liên kết (`studentId`, `email?` để gửi kèm email, `direction?`): phụ huynh của em chưa có tài khoản → mã cho con; chính học sinh → mã mời giám hộ; **phụ huynh chính** gửi `direction: STUDENT_INVITES_GUARDIAN` → mã mời phụ huynh thứ hai (S6, Q4: người nhập luôn là phụ huynh phụ; phụ huynh phụ gửi → 403 `PRIMARY_PARENT_ONLY`). Trả `code` (chỉ một lần), `linkId`, `expiresAt`, `emailSent?` | PARENT, STUDENT |
| POST | `/family/codes/inspect` | Xem mã của ai (`code`, `linkId?`) trước khi xác nhận; mã sai vẫn bị đếm. `asSecondary: true` khi đó là lời mời của phụ huynh chính (người nhập sẽ là phụ huynh phụ) | PARENT, STUDENT |
| POST | `/family/codes/accept` | Dùng mã (`code`, `linkId?`): học sinh nhận hồ sơ phụ huynh đã tạo, hoặc phụ huynh xác nhận làm phụ huynh của em | PARENT, STUDENT |
| GET, PUT | `/students/{id}/learning-profile` | Hồ sơ người học (trường, khối, chương trình `MOET` / `SPECIALIZED` / `INTERNATIONAL` / `BILINGUAL`, học lực theo môn, mục tiêu, khu vực phường/xã hoặc quốc gia + múi giờ IANA, hình thức `OFFLINE` / `ONLINE` / `HYBRID`, khung giờ rảnh theo thứ). Phụ huynh sửa thì ghi `actedBy` ("Xem như con") | Đọc: học sinh, phụ huynh, gia sư đang dạy em (hỏi class-service), ADMIN, STAFF. Sửa: học sinh, phụ huynh, ADMIN, STAFF (gia sư → 403) |
| GET, POST | `/students/{id}/placement-surveys` | Khảo sát đầu vào theo môn (tự đánh giá 1–5, điểm gần nhất, phần còn yếu, mục tiêu), lưu nguyên, không chấm tự động; `learningRequestId` (không bắt buộc) gắn khảo sát với yêu cầu học gửi cùng phiếu ([docs/08 §4.2](08-trung-tam-spec.md)), không kiểm tra chéo với class-service vì khảo sát vẫn là của chính học sinh đó | Như hồ sơ người học |
| POST | `/parents`, PATCH `/parents/{id}` | Quản lý phụ huynh (đổi liên hệ của phụ huynh chính → phát lại `StudentUpdated`). Phụ huynh do trung tâm tạo được coi là đã duyệt | ADMIN, STAFF (gia sư → 403 từ S6, A1) |
| GET | `/internal/students/{id}` | DTO `InternalStudentResponse` cho class-service (tên, trạng thái, người thanh toán, `guardianRequired`: dưới 18 tuổi và chưa có phụ huynh chính, `minor`: dưới 18 tuổi, để gửi đề xuất cho phụ huynh, docs/08 §4.1; `paidEnrollmentBlock`: lý do chưa được ghi danh lớp có thu phí, `GUARDIAN_REQUIRED` / `PARENT_NOT_VERIFIED` / `PAYER_REQUIRED` hoặc null, S6; không có gia sư) | Nội bộ |
| GET | `/internal/students/{id}/access?userId=` | Quan hệ của người dùng với học sinh (`tutor` = có dòng trong `tutor_students`, `primary-parent`, `secondary-parent`, `self` hoặc null) và `isPayer` (người đó có phải người thanh toán không, BR-ST-05), `minor` (học sinh dưới 18 tuổi: được đọc hóa đơn của chính mình, docs/10 2.11), `addedRecord` (gia sư đó đã thêm học sinh: `CREATED` hoặc `LEGACY`; class-service dùng khi gia sư ghi danh), để class / schedule / billing áp cùng quy tắc xem | Nội bộ |
| GET | `/internal/learners/free-slots?userId=&role=&studentId=` | DTO `InternalLearnerSlotsResponse`: khung giờ rảnh hằng tuần trong hồ sơ người học, cho phần khớp lịch của catalog và danh bạ gia sư ([docs/10](10-giao-dien.md) 2.4). Không có `studentId` thì là hồ sơ của chính học sinh đang gọi (`slotsOf=mine`). Người gọi phải đọc được hồ sơ người học như `GET /students/{id}/learning-profile` (học sinh, phụ huynh, gia sư đang dạy em, Giáo vụ, Admin); người khác → 404 | Nội bộ |
| GET | `/internal/tutors/{id}/payers` | Tài khoản của những người thanh toán cho học sinh gia sư này dạy (BR-ST-05), để billing chỉ cho gia sư xem đúng tài khoản ngân hàng của họ | Nội bộ |

**Quy tắc đã cài đặt:**
- Ghi danh lớp có thu phí (S6, [docs/hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) §7): student-service tính `paidEnrollmentBlock`, class-service trả 422 với đúng mã đó. `GUARDIAN_REQUIRED`: dưới 18 và chưa có phụ huynh chính (BR-ST-11). `PAYER_REQUIRED`: từ 18 tuổi, người thanh toán vẫn là `PRIMARY_PARENT` nhưng chưa có phụ huynh liên kết (G2). `PARENT_NOT_VERIFIED`: phụ huynh chính là người thanh toán nhưng tự đăng ký và chưa được Giáo vụ / Admin duyệt (G1, BR-ST-12). Phụ huynh có từ trước migration `20261203000000_parent_verification` và phụ huynh do trung tâm / gia sư nhập đều là `VERIFIED`.
- Dưới 18 tuổi (tính theo ngày ở Việt Nam) bắt buộc có phụ huynh chính và người thanh toán là phụ huynh chính (BR-ST-04, BR-ST-05); đủ 18 tuổi có thể tự thanh toán nhưng khi đó phải có email; đủ 18 tuổi không tự đổi người thanh toán. Vi phạm → 422. Ngoại lệ: học sinh dưới 18 **tự đăng ký** chưa có phụ huynh vẫn hợp lệ (người thanh toán là phụ huynh chính sẽ liên kết), nhưng không được ghi danh lớp có thu phí cho đến khi có (BR-ST-11).
- Ai xem được gì (BR-ST-06, BR-ST-07): Admin và Giáo vụ thấy tất cả kể cả `note`, `phone`, `provinceCode`; gia sư dạy em thấy thông tin học tập và loại người thanh toán (`payer`), **không** thấy email học sinh, số điện thoại / email phụ huynh, `payerContact`, `note` (docs/11 S1); phụ huynh chính thấy học phí (`payer`, `payerContact`) và liên hệ các phụ huynh; phụ huynh phụ không thấy học phí và liên hệ; học sinh thấy học phí chỉ khi tự thanh toán. Người không liên quan nhận 404 (không phải 403) để không lộ học sinh có tồn tại.
- Lời mời (BR-ST-04): gửi cho học sinh nếu có email (`invitation`), và cho cả phụ huynh chính có email chưa có tài khoản (`parentInvitation`); học sinh không có email thì `invitation` gửi cho phụ huynh chính. Người đã có tài khoản (Identity trả 409) → `skipped`. Identity lỗi thì học sinh vẫn được tạo, response ghi `status = failed`.
- Nhập lại cùng một phụ huynh (cùng email) cho anh chị em thì dùng lại bản ghi người nhập đã biết (mình tạo, hoặc là phụ huynh của học sinh mình dạy); cùng một người do hai gia sư nhập là hai bản ghi, nhưng một tài khoản phụ huynh thấy con ở cả hai.

**Tác vụ định kỳ:** mỗi giờ chuyển học sinh `PAUSED` quá 60 ngày sang `DROPPED` (BR-ST-02).

**Phát event:** `StudentCreated`, `StudentUpdated` (cả khi đổi phụ huynh chính, liên hệ của phụ huynh chính, hoặc khi ẩn danh), `StudentStatusChanged`, `FamilyContactChanged` (họ tên, số điện thoại, tỉnh của phụ huynh / học sinh có tài khoản, cả khi vừa gắn tài khoản; docs/11 S1)
**Nhận event:** `UserRegistered` (gắn `user_id` cho phụ huynh / học sinh theo email khi kích hoạt tài khoản từ lời mời; học sinh tự đăng ký có `fullName` + `dob` thì tạo hồ sơ mới của em, không gắn theo email), `StudentEnrolled` (gia sư của lớp được xem học sinh: thêm dòng `tutor_students`; ghi danh lớp học thử `classKind = TRIAL` thì không, gia sư học thử không xem được hồ sơ và liên lạc gia đình, docs/08 §4.2)
**Gọi đồng bộ:** identity-service `POST /internal/invitations`, `POST /internal/family-invitations`, `GET /internal/users/{id}`; billing-service `GET /internal/students/{id}/open-invoices` (khi ẩn danh); class-service `GET /internal/students/{id}/tutors` (trước khi gia sư sửa học sinh, `CLASS_SERVICE_URL`, BR-ST-09)
**Được gọi đồng bộ bởi:** class-service (`GET /internal/students/{id}`, `.../access`, `/internal/learners/free-slots`), schedule-service và billing-service (`.../access`, `/internal/tutors/{id}/payers`), tutor-service (`/internal/learners/free-slots`, khi tìm gia sư theo hồ sơ người học)
---

## 5. Class Service

**Dữ liệu:** `classes` (kèm thông tin tuyển sinh: `grade_from` / `grade_to`, `mode` `OFFLINE` / `ONLINE`, `province_code` / `ward_code`, `description`), `enrollments` (`UNIQUE(class_id, student_id)`), `tutor_standings`, `class_sessions` (bản sao buổi từ `SessionChanged`, docs/08 §4.1), `favourites`, `parent_proposals`, `learning_requests`, `price_list` (bảng học phí niêm yết của trung tâm, docs/10 2.1: duy nhất theo môn không phân biệt hoa thường, khối từ – đến, hình thức, loại phí, ngày áp dụng), `outbox_events`, `processed_events`

**Vì sao bảng học phí ở class-service:** class-service đã giữ học phí niêm yết của lớp và catalog (môn, khối, hình thức là các khái niệm của lớp); tutor-service chỉ cần bản sao để hiện "Học phí dự kiến" và lọc theo giá, nhận qua `PriceListChanged` (cả bảng đang áp dụng và sắp áp dụng mỗi lần đổi), nên không có lời gọi đồng bộ nào khi tìm gia sư.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/classes?status=` | Danh sách lớp (gia sư chỉ thấy lớp của mình) | TUTOR, ADMIN, STAFF |
| GET | `/classes/catalog?subject=&grade=&mode=&provinceCode=&wardCode=&weekday=&from=&to=&feeType=&feeMax=&tutorId=&page=&pageSize=` | Lớp đang tuyển sinh (docs/08 §4.1), **khách xem được** (docs/10 2.5). Khớp lịch (docs/10 2.4): `slots=1@18:00-20:00,...` (tối đa 28) hoặc `slotsOf=mine` / `slotsOf=<studentId>` (hỏi student-service `/internal/learners/free-slots`; khách dùng `slotsOf` → 401, người ngoài → 404) thì mỗi lớp có `slotMatch: {matched, total}` (số khung giờ hằng tuần của lớp nằm gọn trong giờ rảnh / tổng khung giờ của lớp; không gửi thì `null`); `sort=match` sắp xếp theo tỉ lệ khớp ngay trong câu truy vấn trước khi chia trang (cần `slots` / `slotsOf`, không thì 400). Còn lại như cũ: lớp `OPEN` loại `REGULAR` (lớp học thử không bao giờ hiện), gia sư `VERIFIED` (bản sao `tutor_standings`), còn chỗ (`PENDING`, `AWAITING_PAYMENT`, `ACTIVE` giữ chỗ). Lọc theo môn (chứa, không phân biệt hoa thường), khối (nằm trong `grade_from`–`grade_to`), hình thức, tỉnh / phường, thứ và giờ (một buổi `SCHEDULED` trong 4 tuần tới bắt đầu từ `from`, kết thúc trước `to`, giờ Việt Nam; lấy từ `class_sessions`, không gọi schedule-service), học phí niêm yết tối đa. Mỗi lớp kèm `weeklySlots`, `seatsLeft`, `nextSessionAt`; không có `chargeAbsent`, lịch sử học phí hay danh sách học sinh. Lớp tạo trước P3 chưa có khối / hình thức / nơi học thì vẫn hiện, chỉ không khớp khi lọc theo các trường đó. **Phân trang** (P8): `page` (từ 1), `pageSize` (mặc định 20, tối đa 50, quá → 400), trả `{ items, total, page, pageSize }`; mọi bộ lọc (kể cả còn chỗ, thứ và giờ của buổi sắp tới) chạy trong câu truy vấn database **trước** khi chia trang, nên `total` và từng trang luôn đúng, thứ tự theo môn rồi tên lớp | Mọi vai trò |
| GET | `/classes/{id}` | Chi tiết lớp | TUTOR (chủ sở hữu), ADMIN, STAFF |
| POST | `/classes` | Tạo lớp: `ONE_ON_ONE` luôn 1 chỗ, `GROUP` 2–8 chỗ; học phí số nguyên VND; `chargeAbsent` mặc định true; Admin có thể tạo cho gia sư khác (`tutorId`) hoặc tự dạy (BR-AU-01); thông tin tuyển sinh không bắt buộc (`gradeFrom` và `gradeTo` đi cùng nhau, lớp `ONLINE` không có tỉnh / phường, phường cần tỉnh; sai → 400); phát `ClassCreated` hiệu lực từ kỳ hiện tại | TUTOR, ADMIN, STAFF |
| PATCH | `/classes/{id}` | Sửa lớp, kể cả thông tin tuyển sinh (`null` để xóa; sau khi gộp với dữ liệu cũ mà sai quy tắc trên → 422); đổi học phí / `chargeAbsent` phát `ClassUpdated` với `effectiveFrom` = kỳ sau (BR-CL-04); không giảm sĩ số dưới số chỗ đã giữ; lớp đã đóng → 409 | TUTOR (chủ sở hữu), ADMIN, STAFF |
| POST | `/classes/{id}/transfer` | Chuyển lớp đang mở sang gia sư khác `{tutorId}` (BR-CL-08, docs/11 §5), ví dụ trước khi cho một gia sư thôi việc: gia sư mới phải `VERIFIED` (422 `TUTOR_NOT_VERIFIED`), lớp đã đóng → 409; phát `ClassTutorChanged`: schedule-service chuyển lịch tuần còn mở và các buổi chưa dạy, academic-service chuyển lớp học trực tuyến. Buổi đã dạy vẫn trả công cho gia sư cũ; đơn giá riêng của lớp chỉ áp dụng cho gia sư được đặt giá | ADMIN |
| POST | `/classes/{id}/close` | Đóng lớp: mọi ghi danh còn hiệu lực → `WITHDRAWN` (lý do `CLASS_CLOSED`, mỗi ghi danh một `StudentWithdrawn`), rồi `ClassClosed` (BR-CL-05). Lớp học thử → 422 `TRIAL_CLASS` (đóng theo yêu cầu học: ghi danh chính thức, đổi gia sư, hủy) | TUTOR (chủ sở hữu), ADMIN, STAFF |
| GET | `/classes/{id}/students` | Học sinh đang giữ chỗ hoặc tạm nghỉ trong lớp | TUTOR (chủ sở hữu), ADMIN, STAFF |
| GET | `/internal/tutors/{id}/open-classes` | Lớp đang mở của gia sư, cho identity-service trước khi vô hiệu hóa (BR-CL-08) | Nội bộ |
| GET | `/internal/classes/{id}/roster`, `/internal/students/{id}/classes` | DTO `InternalClassRosterResponse` (lớp, gia sư, `kind`, mở / đóng, mọi học sinh đã vào lớp kèm `leftAt`; ghi danh `PENDING`, `REJECTED` chưa từng vào lớp) và `InternalStudentClassesResponse`, cho academic-service chép lớp có từ trước (docs/08 §5.1) | Nội bộ |
| GET | `/internal/students/{id}/tutors` | DTO `InternalStudentTutorsResponse`: gia sư của các lớp em đang có ghi danh còn hiệu lực (`PENDING`, `AWAITING_PAYMENT`, `ACTIVE`, `PAUSED`), cho student-service trước khi gia sư sửa học sinh (BR-ST-09) | Nội bộ |
| POST | `/classes/{id}/enrollments` | Ghi danh học sinh của trung tâm. Admin, Giáo vụ ghi danh bất kỳ học sinh nào vào lớp của bất kỳ gia sư nào; gia sư ghi danh theo cùng quy tắc như khi sửa học sinh (BR-ST-09): không có gia sư nào khác đang dạy em (ghi danh còn hiệu lực ở lớp của người khác, kể cả `PENDING`), và chính mình đang dạy em (ghi danh `AWAITING_PAYMENT` / `ACTIVE` / `PAUSED` ở lớp mình) hoặc là người đã thêm em (student-service `.../access` trả `tutor` và `addedRecord`); gia sư chỉ từng dạy em (học sinh đã rời lớp, ghi danh `AWAITING_PAYMENT` quá hạn) không ghi danh lại được. Học sinh khác → 422 như học sinh không tồn tại, kể cả khi em đang `PAUSED` / `DROPPED` (kiểm tra quyền trước trạng thái, để không lộ trạng thái; docs/08 P1). Gia sư của lớp chưa `VERIFIED` → 422 `TUTOR_NOT_VERIFIED` (BR-TU-01, bản sao từ `TutorStatusChanged`). Học sinh chưa được ghi danh lớp có thu phí (`paidEnrollmentBlock` từ student-service; student-service cũ chỉ có `guardianRequired`) → 422 với đúng mã: `GUARDIAN_REQUIRED` (dưới 18 chưa có phụ huynh chính, BR-ST-11), `PARENT_NOT_VERIFIED` (phụ huynh chính chưa được duyệt, BR-ST-12), `PAYER_REQUIRED` (từ 18 tuổi chưa có người thanh toán, BR-ST-13); ghi danh `PENDING` cũng bị `REJECTED` khi đối soát; lớp học thử miễn phí được miễn qua `needsGuardian`. Lớp học thử (`kind = TRIAL`) → 422 `TRIAL_CLASS`: học sinh vào lớp đó qua yêu cầu học (docs/08 §4.2); ghi danh ở lớp học thử cũng không tính là "đang dạy" khi xét quyền gia sư. Trả `201` với `status = ACTIVE` (lớp `PER_SESSION`) hoặc `AWAITING_PAYMENT` (lớp `MONTHLY`); trả `202` với `PENDING` khi Student Service không phản hồi (gia sư yêu cầu thì `requested_by_tutor` được kiểm tra lại khi đối soát; ghi danh `PENDING` có từ trước migration được gán cho gia sư của lớp để cũng được kiểm tra) | TUTOR, ADMIN, STAFF |
| PATCH | `/classes/{id}/enrollments/{eid}` | `status`: `PAUSED` (từ ACTIVE), `ACTIVE` (từ PAUSED), `WITHDRAWN` (lý do `REQUESTED`, phát `StudentWithdrawn`); chuyển khác → 409 | TUTOR (chủ sở hữu), ADMIN, STAFF |
| GET | `/students/{studentId}/classes` | Các lớp của một học sinh; phụ huynh / học sinh được kiểm tra qua student-service `GET /internal/students/{id}/access` | TUTOR (lớp của mình), ADMIN, STAFF, PARENT (con), STUDENT (bản thân) |
| GET | `/favourites` | Lớp yêu thích (dạng mục catalog; lớp đã đóng / hết chỗ vẫn hiện với `available: false`) và `tutorIds` gia sư yêu thích của tài khoản | STUDENT, PARENT |
| PUT / DELETE | `/favourites/classes/{id}`, `/favourites/tutors/{id}` | Thêm (chỉ lớp đang trong catalog, gia sư `VERIFIED`, ngược lại 404; thêm lại không lỗi) / bỏ yêu thích; trả danh sách mới | STUDENT, PARENT |
| POST | `/proposals` | "Gửi đề xuất cho phụ huynh" (docs/08 §4.1): `studentId` của chính mình (`relation = self`, ngược lại 404), đúng một trong `classId` (lớp trong catalog) / `tutorId` (gia sư `VERIFIED`), `message`. Từ 18 tuổi → 422 `NOT_A_MINOR` (tự gửi yêu cầu học ở P4); dưới 18 chưa có phụ huynh chính → 422 `GUARDIAN_REQUIRED`; đề xuất giống hệt đang chờ → 409. Ghi Change record | STUDENT |
| GET | `/proposals?studentId=` | Đề xuất của học sinh, kèm `canDecide` (chỉ phụ huynh chính quyết định) và tên lớp | STUDENT (bản thân), PARENT (con) |
| POST | `/proposals/{id}/approve` | Phụ huynh chính đồng ý: đề xuất → `APPROVED`, tạo `LearningRequest` `SUBMITTED` (cùng lớp / gia sư, lời nhắn làm ghi chú) trong cùng giao dịch, ghi Change record cho cả hai; phụ huynh phụ → 403; đã quyết định → 409. Lớp đã rời catalog (đóng, hết chỗ, gia sư không còn `VERIFIED`) → 422 `CLASS_NOT_LISTED`; gia sư được đề xuất không còn `VERIFIED` → 422 `TUTOR_NOT_LISTED` (S6, Q10a); đề xuất vẫn `PENDING`, phụ huynh từ chối được | PARENT |
| POST | `/proposals/{id}/decline` | Phụ huynh chính từ chối kèm `reason` (bắt buộc); không tạo yêu cầu học | PARENT |
| GET | `/price-list?subject=&grade=&mode=&all=` | Bảng học phí niêm yết (docs/10 2.1), **khách xem được**: `items` các dòng đang áp dụng hôm nay (mỗi khóa môn × khối × hình thức × loại phí lấy dòng có `effectiveFrom` gần nhất không sau hôm nay) và `upcoming` (đã công bố, chưa áp dụng); chỉ môn, khối, hình thức, loại phí, số tiền, ngày, không có ai lập. `all=true` (Admin, Giáo vụ; vai trò khác bị bỏ qua): mọi dòng kèm `state` `CURRENT` / `UPCOMING` / `PAST` | Mọi người |
| POST | `/price-list` | Thêm dòng `{subject, gradeFrom, gradeTo, mode, feeType, amount, effectiveFrom}`; trùng khóa và ngày → 409 `PRICE_EXISTS`; khối ngược → 400. Ghi Change record, phát `PriceListChanged` (cả bảng) trong cùng transaction, khóa advisory để mỗi event là một bảng có thật | ADMIN |
| PATCH / DELETE | `/price-list/{id}` | Sửa (bất kỳ trường; khối ngược sau khi gộp → 409 `GRADES_OUT_OF_ORDER`) / xóa một dòng; như trên | ADMIN |
| POST | `/learning-requests` | Gửi yêu cầu học (docs/08 §4.2, BR-CL-10): `studentId`, kịch bản 1 `classId` (lớp trong catalog) **hoặc** `tutorId` (gia sư `VERIFIED`), kịch bản 2 phiếu `subject`, `grade`, `goal`, `mode` (`OFFLINE` / `ONLINE` / `HYBRID`), `provinceCode`, `wardCode`, `preferredSlots` (thứ + giờ), `tutorWishes`, `budget` (VND/buổi), `note`. Phải có môn hoặc lớp. Phụ huynh chính hoặc học sinh từ 18 tuổi (dưới 18 → 422 `ASK_A_PARENT`; phụ huynh phụ → 403; người ngoài → 404); Giáo vụ / Admin gửi thay cho bất kỳ học sinh nào. Một yêu cầu đang mở mỗi học sinh mỗi môn (409). Lưu tên học sinh lúc gửi | ADMIN, STAFF, STUDENT, PARENT |
| GET | `/learning-requests?studentId=&status=&q=`, `/learning-requests/{id}` | Admin / Giáo vụ: mọi yêu cầu kèm đề xuất (có `payRate`), đánh giá, các bước (`steps`: người làm, thời điểm), `tutorWishes`, `budget`. Gia đình (`studentId` bắt buộc khi xem danh sách): yêu cầu của học sinh, không có `payRate`, ngân sách, ai ở trung tâm làm, hay lý do nội bộ (`endReason` của đề xuất, ghi chú bước đổi gia sư); kèm `canDecide` (phụ huynh chính / học sinh từ 18). Gia sư: **chỉ** yêu cầu mình được đề xuất, khi đề xuất đó còn `PROPOSED`, `CHOSEN` hoặc `ENROLLED` (không được chọn / đã kết thúc → biến mất, 404), dạng rút gọn (tên học sinh, môn, khối, mục tiêu, hình thức, phường/xã, lịch mong muốn, đề xuất của chính mình kèm đơn giá công); không có liên lạc, ngân sách, ghi chú hay mã học sinh; yêu cầu khác → 404 | ADMIN, STAFF, STUDENT, PARENT, TUTOR |
| GET | `/learning-requests/dashboard` | Bảng điều khiển trung tâm (docs/08 P7): `counts` số yêu cầu ở mỗi bước còn mở (`SUBMITTED`, `MATCHING`, `PROPOSED`, `TRIAL_SCHEDULED`, `TRIAL_DONE`), `waitingForMatch` (`SUBMITTED` + `MATCHING`: chưa có gia sư đề xuất), 5 yêu cầu chờ ghép lâu nhất, và các yêu cầu đã xếp học thử kèm `trialClassId` (để frontend nối với buổi học thử của schedule-service). Gia sư, gia đình → 403 | ADMIN, STAFF |
| POST | `/learning-requests/{id}/take` | `SUBMITTED → MATCHING`, ghi người phụ trách | ADMIN, STAFF |
| POST | `/learning-requests/{id}/matches` | `MATCHING` (hoặc `PROPOSED` khi gia đình chưa chọn: thay danh sách cũ) `→ PROPOSED`: `tutors` 1–3 `{tutorId, payRate?, note?}`, gia sư khác nhau và `VERIFIED` (422 `TUTOR_NOT_VERIFIED`); gia sư đã học thử cho yêu cầu này → 409. `payRate` (đơn giá công riêng VND/giờ, docs/11 §1; trang chỉ gửi khi Admin sửa khác đơn giá cấp độ) chỉ Admin gửi được (Giáo vụ → 403 `PAY_RATE_ADMIN_ONLY`, P0: Giáo vụ không đụng tới lương) | ADMIN, STAFF |
| PUT | `/learning-requests/{id}/matches/{matchId}/pay-rate` | `{payRate}` (VND/giờ, docs/11 §1): Admin đặt đơn giá công riêng cho một đề xuất còn `PROPOSED` / `CHOSEN`, khi yêu cầu đang `PROPOSED`, `TRIAL_SCHEDULED` hoặc `TRIAL_DONE` (khác → 409; đề xuất khác → 404); ghi người đặt (`payRateSetBy`). Khi học sinh vào lớp chính thức (`/enroll`), phát `ClassPayRateSet`: đơn giá này thay đơn giá cấp độ cho lớp đó. Buổi học thử luôn trả theo cấp độ | ADMIN |
| POST | `/learning-requests/{id}/choose` | `{matchId}`: gia đình chọn một gia sư (các đề xuất khác `NOT_CHOSEN`); phụ huynh chính, học sinh từ 18 tuổi, hoặc Giáo vụ ghi nhận thay; phụ huynh phụ / học sinh dưới 18 → 403 | ADMIN, STAFF, STUDENT, PARENT |
| POST | `/learning-requests/{id}/trial` | `PROPOSED` (đã chọn) `→ TRIAL_SCHEDULED`: tạo lớp `TRIAL` miễn phí của gia sư đã chọn (gia sư được trả "Phí học thử" = đơn giá cấp độ × số giờ, docs/11 §1; không cần Admin đặt đơn giá), ghi danh học sinh (không cần phụ huynh chính), phát `ClassCreated` kèm `kind = TRIAL` và `StudentEnrolled` kèm `classKind = TRIAL`. Sau đó tạo 1–2 buổi bằng `POST /sessions` (BR-CL-11) | ADMIN, STAFF |
| POST | `/learning-requests/{id}/assessment` | Gia sư đã được chọn: `assessment`, `plan` (đánh giá đầu vào, lộ trình), sau ít nhất một buổi học thử `COMPLETED` (bản sao `class_sessions`; chưa có → 409 `TRIAL_NOT_HELD`); `TRIAL_SCHEDULED → TRIAL_DONE`, sửa được khi `TRIAL_DONE`; gia sư khác → 404 | TUTOR |
| POST | `/learning-requests/{id}/feedback` | Học sinh hoặc phụ huynh (chính hoặc phụ): `fit` 1–5, `comment`; một bản mỗi người mỗi đề xuất, gửi lại thì sửa; cùng điều kiện buổi học thử như trên | STUDENT, PARENT |
| POST | `/learning-requests/{id}/switch-tutor` | `{reason}`: `TRIAL_DONE → MATCHING`, đề xuất đang chọn `ENDED`, lớp học thử đóng (buổi tương lai bị hủy) | ADMIN, STAFF |
| POST | `/learning-requests/{id}/enroll` | `{classId}`: ghi danh chính thức theo luồng ghi danh thường (`POST /classes/{id}/enrollments`: hóa đơn ghi danh, `GUARDIAN_REQUIRED`...), lớp phải `REGULAR` và (khi đã chọn gia sư) của gia sư đó (422 `NOT_THE_CHOSEN_TUTOR`); từ `SUBMITTED`, `MATCHING`, `PROPOSED` (đã chọn; chưa chọn → 409 `NOT_CHOSEN_YET`), `TRIAL_DONE` (khác → 409); yêu cầu `→ ENROLLED`, lớp học thử đóng. Ghi danh và yêu cầu đổi trong cùng transaction (khóa yêu cầu): hai lần gọi cùng lúc thì một lần 409, không để lại ghi danh, event hay hóa đơn. Trả `201` `{request, enrollment}` (`202` khi ghi danh `PENDING`) | ADMIN, STAFF |
| POST | `/learning-requests/{id}/cancel` | `{reason}`: mọi trạng thái còn mở `→ CANCELLED`; đề xuất còn sống `ENDED`, lớp học thử đóng. Gia đình (người quyết định) hoặc Giáo vụ | ADMIN, STAFF, STUDENT, PARENT |

**Ghi danh lớp `MONTHLY`** ([sơ đồ Saga](diagrams/07-sequence-enrollment-saga.puml)):
- Ghi danh tạo ở trạng thái `AWAITING_PAYMENT` với `payment_deadline = now + 7 ngày` (BR-CL-07). Học sinh vẫn được vào roster và đi học trong thời gian này.
- `PENDING`, `AWAITING_PAYMENT` và `ACTIVE` đều tính vào sĩ số khi kiểm tra `max_students` (BR-CL-06).
- Khi nhận `PaymentReceived` với `invoiceKind = ENROLLMENT` và `invoiceStatus = PAID`, ghi danh chuyển `ACTIVE`.
- Hết hạn mà chưa thanh toán thì chuyển `WITHDRAWN` với `withdraw_reason = UNPAID` và phát `StudentWithdrawn`.

**Phát event:** `ClassCreated` (kèm `kind`), `ClassPayRateSet` (đơn giá công riêng của đề xuất khi học sinh vào lớp chính thức, docs/11 §1), `ClassUpdated`, `ClassTutorChanged` (chuyển lớp, BR-CL-08), `ClassClosed`, `StudentEnrolled` (kèm `tutorId` của lớp, để student-service biết gia sư nào dạy học sinh nào, và `classKind`), `StudentWithdrawn`, `PriceListChanged` (bảng học phí niêm yết, docs/10)
**Nhận event:** `StudentStatusChanged` (tạm dừng hoặc rút ghi danh), `EnrollmentConfirmed` (ghi `roster_confirmed_at`), `EnrollmentSyncFailed` (giao dịch bù trừ), `PaymentReceived` (kích hoạt ghi danh `AWAITING_PAYMENT`), `TutorStatusChanged` (BR-TU-01, catalog), `SessionChanged` (`class_sessions`: thứ và giờ của catalog, và buổi học thử đã dạy chưa trước khi nhận đánh giá đầu vào; event cũ đến muộn không ghi đè event mới)
**Gọi đồng bộ:** student-service (kể cả `/internal/learners/free-slots` khi catalog được gọi với `slotsOf`)
**Được gọi đồng bộ bởi:** identity-service (`/internal/tutors/{id}/open-classes`), student-service (`/internal/students/{id}/tutors`), academic-service (`/internal/classes/{id}/roster`, `/internal/students/{id}/classes`)
**Tác vụ định kỳ:** hằng ngày chuyển các ghi danh `AWAITING_PAYMENT` quá `payment_deadline` sang `WITHDRAWN`; đối soát các ghi danh `PENDING` (một ghi danh lỗi không chặn các ghi danh khác; student-service trả 4xx cho quyền của gia sư → `REJECTED`)

---

## 6. Schedule & Attendance Service

**Dữ liệu:** `class_view` (bản sao lớp từ `ClassCreated` / `ClassUpdated` / `ClassClosed`), `schedules`, `sessions` (ngày giờ địa phương + `starts_at` / `ends_at` theo UTC; `notes_at`, `review_status` của docs/08 §5.2; `joined_at`, `started_at`, `ended_at`, `cancelled_at`, `cancelled_by`, `cancelled_by_role` của docs/11 §4.2), `attendances`, `class_roster_view`, `leave_requests` (mỗi buổi – học sinh một đơn còn hiệu lực, chỉ mục duy nhất một phần), `session_confirmations` (mỗi buổi – học sinh một dòng), `tutor_ratings` (mỗi học sinh – gia sư – tháng một dòng), `outbox_events`, `processed_events`

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/schedules?classId=` | Lịch lặp của gia sư | TUTOR, ADMIN, STAFF |
| POST | `/schedules` | Tạo lịch lặp (`weekday` 1 = thứ Hai … 7 = Chủ nhật, giờ `HH:MM` theo giờ Việt Nam, `fromDate`, `toDate`), sinh buổi học 3 tháng tới, phát `SessionScheduled` mỗi buổi kèm danh sách lớp; trùng giờ với buổi khác của gia sư → 409 kèm danh sách buổi trùng, hoặc `skipConflicts: true` để bỏ qua các buổi trùng (BR-SC-01); lớp học thử → 422 `TRIAL_SESSION_LIMIT` (chỉ buổi lẻ) | TUTOR, ADMIN, STAFF |
| POST | `/schedules/preview` | Xem trước các buổi sẽ sinh và các buổi bị trùng, không ghi gì | TUTOR, ADMIN, STAFF |
| DELETE | `/schedules/{id}` | Kết thúc lịch lặp (lịch bất biến, BR-SC-07) và hủy các buổi tương lai (`SessionCancelled` mỗi buổi) | TUTOR, ADMIN, STAFF |
| GET | `/sessions?from=&to=&classId=&studentId=` | Lịch theo tuần / tháng (mặc định 30 ngày từ hôm nay, tối đa 93 ngày). Gia sư thấy buổi của mình, Admin và Giáo vụ thấy tất cả; phụ huynh / học sinh phải truyền `studentId` (kiểm tra quyền qua Student) và chỉ thấy buổi của các lớp trong thời gian học sinh còn ghi danh, không kèm dữ liệu học sinh khác (BR-SC-10). Mỗi buổi có `kind`: `REGULAR`, `TRIAL` (buổi học thử), `MAKEUP` (buổi bù; buổi dời giữ loại của buổi gốc) | Mọi vai trò (lọc theo quyền) |
| GET | `/sessions/dashboard` | Bảng điều khiển trung tâm (docs/08 P7): `openDisputes` (xác nhận `DISPUTED`), `pendingRatings` (đánh giá gia sư `PENDING`), `leaveAwaitingParent` (đơn của học sinh dưới 18 chờ phụ huynh chính), `upcomingTrials` (buổi `TRIAL` còn `SCHEDULED` / `IN_PROGRESS` chưa kết thúc) và 10 buổi học thử gần nhất (`nextTrials`). Gia sư, gia đình → 403 | ADMIN, STAFF |
| POST | `/sessions` | Tạo buổi lẻ hoặc buổi bù (`makeupOf` = buổi `CANCELLED` / `MISSED` cùng lớp, mỗi buổi gốc chỉ một buổi bù còn hiệu lực, BR-SC-05); giờ phải ở tương lai, trùng giờ → 409 (BR-SC-01); phát `SessionScheduled`. Lớp học thử: buổi `TRIAL`, tối đa 2 buổi đang / đã diễn ra (buổi hủy, dời không tính), buổi thứ 3 → 422 `TRIAL_SESSION_LIMIT` (BR-CL-11) | TUTOR, ADMIN, STAFF |
| POST | `/sessions/{id}/join` | "Vào lớp" / "Đã tới lớp" của gia sư (docs/11 §4.2): ghi `joinedAt` lần đầu, từ 15 phút trước giờ bắt đầu đến giờ kết thúc; không đổi trạng thái, không phát event. Chỉ gia sư của buổi (404 với người khác, Giáo vụ 403) | TUTOR, ADMIN |
| POST | `/sessions/{id}/start` | Mở buổi học (`SCHEDULED` → `IN_PROGRESS`), từ 15 phút trước giờ bắt đầu đến giờ kết thúc, ghi `startedAt`. Buổi đã điểm danh trước khi bấm (`COMPLETED`, hoặc `IN_PROGRESS` chưa có giờ) chỉ được ghi `startedAt`, trong cùng khung giờ | TUTOR, ADMIN, STAFF |
| POST | `/sessions/{id}/end` | "Kết thúc" (docs/11 §4.2): ghi `endedAt` một lần, sau khi đã bắt đầu, đến 24 giờ sau giờ kết thúc; không làm buổi `COMPLETED` (điểm danh vẫn làm) | TUTOR, ADMIN, STAFF |
| POST | `/sessions/{id}/cancel` | Hủy buổi kèm `reason` (từ `SCHEDULED`, `IN_PROGRESS`, hoặc `MISSED` trong 48h sau giờ kết thúc), phát `SessionCancelled`, không tính phí (BR-SC-04) | TUTOR, ADMIN, STAFF |
| POST | `/sessions/{id}/reschedule` | Dời buổi `SCHEDULED` sang giờ mới: buổi cũ → `RESCHEDULED`, tạo buổi mới (`makeup_of` = buổi cũ), phát **một** `SessionRescheduled` (không phát `SessionCancelled` / `SessionScheduled`); kiểm tra trùng giờ, bỏ qua chính buổi cũ | TUTOR, ADMIN, STAFF |
| GET | `/sessions/{id}/attendance` | Phiếu điểm danh: danh sách lớp đúng ngày của buổi (tên, trạng thái hiện tại, đơn xin nghỉ và trạng thái vắng theo đơn, xác nhận của gia đình; kèm lý do xin nghỉ và lý do phản ánh, cho gia sư của buổi và Giáo vụ / Admin (P8); gia sư khác nhận 404), hạn sửa, `reviewStatus` và đã có nội dung buổi chưa (`notesRecorded`) | TUTOR, ADMIN, STAFF |
| PUT | `/sessions/{id}/attendance` | Lưu điểm danh: `records` gồm đúng một dòng cho mỗi học sinh trong danh sách lớp ngày hôm đó (`PRESENT`, `LATE`, `EXCUSED`, `ABSENT`, kèm `note`); thiếu / thừa học sinh → 422. Lần đầu: buổi → `COMPLETED`, phát `AttendanceRecorded` mỗi học sinh. Các lần sau là sửa: phát `AttendanceCorrected` cho dòng đổi trạng thái. Chưa đến giờ học, buổi đã hủy / dời, hoặc quá 48h sau giờ kết thúc (kể cả buổi `MISSED`) → 409 (BR-SC-02, BR-SC-03, BR-SC-09). Học sinh có đơn xin nghỉ: gia sư chọn vắng (có phép hay không) thì hệ thống ghi theo đơn (BR-SC-11); chọn có mặt / đi trễ thì giữ nguyên. Lưu xong mà buổi đã có nội dung buổi thì mở khung 48 giờ xác nhận (BR-SC-12). Gia sư đổi trạng thái của em sau khi khung đã mở → xác nhận của em về `PENDING` với hạn 48 giờ mới (`SessionReviewChanged` `AWAITING`, công chờ lại); em đang / đã bị phản ánh → gia sư không đổi được trạng thái hay ghi chú của em (409 `ATTENDANCE_UNDER_REVIEW`, kèm `studentIds`), Giáo vụ / Admin vẫn sửa được | TUTOR, ADMIN, STAFF |
| POST | `/leave-requests` | Xin nghỉ một buổi (`sessionId`, `studentId`, `reason`) trước giờ học (sau giờ bắt đầu hoặc buổi không còn `SCHEDULED` → 422 `SESSION_STARTED` / `SESSION_NOT_SCHEDULED`); học sinh không thuộc lớp ngày đó hoặc người ngoài gia đình → 404; mỗi buổi một đơn còn hiệu lực (409 `LEAVE_EXISTS`). `late` = gửi dưới 24 giờ trước giờ học. Học sinh dưới 18 tự gửi → `PENDING_PARENT`, còn lại `ACCEPTED`. Giáo vụ / Admin ghi nhận thay gia đình | PARENT, STUDENT, STAFF, ADMIN |
| GET | `/leave-requests?studentId=&status=` | Đơn của một học sinh (gia đình bắt buộc `studentId`, kèm `canAnswer`, `canCancel`); Giáo vụ / Admin xem mọi đơn | PARENT, STUDENT, STAFF, ADMIN |
| POST | `/leave-requests/{id}/approve`, `/reject` | Phụ huynh chính trả lời đơn của con dưới 18 tuổi, trước giờ học (phụ huynh phụ, học sinh → 403 `PRIMARY_PARENT_ONLY`; sau giờ bắt đầu → 422) | PARENT |
| POST | `/leave-requests/{id}/cancel` | Rút đơn còn hiệu lực trước giờ học: người gửi, phụ huynh chính, hoặc Giáo vụ / Admin; phụ huynh phụ và học sinh rút đơn người khác → 403 `NOT_YOUR_REQUEST` | PARENT, STUDENT, STAFF, ADMIN |
| GET | `/session-confirmations?studentId=&status=` | Xác nhận buổi của một học sinh (gia đình, kèm `canRespond`, `canRate`, trạng thái điểm danh của em, đánh giá đã gửi); Giáo vụ / Admin xem theo học sinh hoặc theo trạng thái (`status=DISPUTED`: hàng đợi phản ánh, kèm tên học sinh) | PARENT, STUDENT, STAFF, ADMIN |
| POST | `/session-confirmations/{id}/confirm` | Học sinh từ 18 tuổi hoặc phụ huynh chính xác nhận buổi trong 48 giờ, có thể kèm `rating` (`score` 1–5, `comment`): mỗi học sinh – gia sư – tháng một lần (409 `RATING_LIMIT`); người khác → 403 `NOT_THE_CONFIRMER`; quá 48 giờ → 422 `CONFIRMATION_CLOSED`; đã trả lời → 409 | PARENT, STUDENT |
| POST | `/session-confirmations/{id}/dispute` | Gửi phản ánh kèm `reason` (như trên): công của buổi chờ đến khi Giáo vụ xử lý | PARENT, STUDENT |
| POST | `/session-confirmations/{id}/resolve` | Giáo vụ xử lý phản ánh đang mở: `UPHOLD` (kèm `attendance` để sửa điểm danh của em theo luồng có sẵn, phát `AttendanceCorrected`, kể cả sau hạn 48 giờ sửa điểm danh) hoặc `DISMISS`; `note` bắt buộc; không còn mở → 409 `NOT_DISPUTED` | STAFF, ADMIN |
| GET | `/tutor-ratings?status=PENDING` | Đánh giá gia sư chờ duyệt (kèm tên học sinh, chỉ trung tâm thấy) | STAFF, ADMIN |
| POST | `/tutor-ratings/{id}/approve`, `/reject` | Duyệt (phát `TutorRatingApproved`, không có tên học sinh) hoặc không duyệt; đã duyệt rồi → 409 `MODERATED` | STAFF, ADMIN |
| GET | `/students/{id}/attendance?month=YYYY-MM` | Lịch sử chuyên cần một tháng (mặc định tháng này) kèm tổng theo trạng thái. Chỉ có dòng của chính học sinh đó, không lộ học sinh khác trong lớp nhóm (BR-SC-10); gia sư chỉ thấy buổi của mình | TUTOR, ADMIN, STAFF, PARENT, STUDENT |
| GET | `/calendar/{token}.ics` | Lịch dạng iCal để đồng bộ Google / Apple Calendar | Token riêng |

**Phát event:** `SessionScheduled`, `SessionCancelled`, `SessionRescheduled` (dời buổi: thay cho cặp hủy + tạo mới), `AttendanceRecorded`, `AttendanceCorrected`, `EnrollmentConfirmed`, `SessionChanged` (toàn bộ trạng thái một buổi mỗi khi tạo, mở, hủy, dời hoặc lưu điểm danh, kèm học sinh có mặt / đi muộn; cho bản sao ở class-service và tutor-service, docs/08 §4.1; buổi chuyển `MISSED` không phát vì đã qua, không ảnh hưởng lịch trống hay thống kê). Migration `20261129100000_session_changed_backfill` phát `SessionChanged` cho các buổi chưa kết thúc và các buổi `COMPLETED` có từ trước; các dòng outbox này hẹn 10 phút sau mới gửi (relay bỏ qua dòng có `created_at` ở tương lai) để class-service và tutor-service triển khai cùng lúc kịp khai báo queue. `SessionReviewChanged` (trạng thái xác nhận của cả buổi: `AWAITING`, `DISPUTED`, `CLEARED`, mỗi khi đổi; cho billing) và `TutorRatingApproved` (cho tutor-service). Migration `20261129400000_leave_confirmation` ghi `CLEARED` cho mọi buổi đã điểm danh trước P6 (không hỏi gia đình buổi cũ) và phát `SessionReviewChanged` cho chúng, hẹn 10 phút như trên
`LeaveRequestChanged` (mỗi lần đơn xin nghỉ được gửi, đồng ý, từ chối, rút: trạng thái sau thay đổi, `late`, giờ học, `changedAt`; **không** có lý do) và `SessionConfirmationChanged` (mỗi lần trạng thái hoặc hạn của một xác nhận buổi đổi, dù do gia đình, job tự xác nhận, gia sư sửa điểm danh hay Giáo vụ xử lý: cột `announced_status` / `announced_due` ghi lần đã phát nên mỗi thay đổi phát đúng một lần; **không** có lý do phản ánh), cho academic-service (dòng thời gian và trang chủ gia sư, docs/10). Migration `20261130100000_activity_events` phát một event cho mỗi đơn và mỗi xác nhận đã có (trạng thái hiện tại, `changedAt` là lúc đạt trạng thái đó), hẹn 10 phút như trên
**Nhận event:** `ClassCreated` / `ClassUpdated` (bản sao lớp `class_view`, kèm `kind`), `ClassTutorChanged` (lớp, lịch tuần còn mở và các buổi `SCHEDULED` chưa bắt đầu sang gia sư mới, mỗi buổi phát `SessionChanged`; BR-CL-08), `StudentEnrolled`, `StudentWithdrawn`, `ClassClosed`, `SessionNotesRecorded` (academic: lần đầu buổi có tóm tắt; cùng với điểm danh mở khung 48 giờ xác nhận; phát lại `SessionChanged` kèm `notesAt` cho tutor-service). `SessionChanged` mang thêm `cancelledAt`, `cancelledByRole`, `notesAt` (docs/11 §5: tutor-service phân biệt nghỉ có xin phép, hủy muộn, thiếu nội dung buổi)
**Gọi đồng bộ:** student-service `GET /internal/students/{id}/access` (phụ huynh / học sinh xem lịch, lịch sử chuyên cần, đơn xin nghỉ, xác nhận buổi) và `GET /internal/students/{id}` (`minor`: học sinh dưới 18 tự gửi đơn thì chờ phụ huynh chính, chỉ từ 18 tuổi mới tự xác nhận buổi); lớp và roster lấy từ bản sao cục bộ, không gọi class-service
**Được gọi đồng bộ bởi:** academic-service `GET /internal/classes/{id}/sessions` (DTO `InternalClassSessionsResponse`: mọi buổi của lớp và điểm danh, để chép lớp có từ trước, docs/08 §5.1)
**Tác vụ định kỳ:** mỗi giờ chuyển các buổi `SCHEDULED` / `IN_PROGRESS` đã quá giờ kết thúc 24h mà chưa điểm danh sang `MISSED` (BR-SC-06); mỗi giờ tự xác nhận (`AUTO_CONFIRMED`) các xác nhận buổi còn `PENDING` quá 48 giờ (`SESSION_CONFIRM_WINDOW_HOURS`, BR-SC-12); mỗi ngày sinh thêm buổi cho lịch lặp để luôn đủ 3 tháng

---

## 7. Academic Service

Lớp học trực tuyến và tiến trình ([docs/08 §5.1](08-trung-tam-spec.md), [docs/07 §4](07-gia-su-spec.md)). Cổng 3005, PostgreSQL `academic_db`; nội dung file nằm ở Firebase Realtime Database qua package dùng chung `@tms/files` (như tutor-service, §9c).

**Dữ liệu:** của riêng service: `session_notes` (chủ đề, tóm tắt, dặn dò, link riêng của buổi), `materials` (tệp hoặc link https, gắn lớp hoặc buổi), `assignments` (đề, hướng dẫn, `dueAt`, `allowLate`, `maxScore` mặc định 10), `submissions` (một bài mỗi học sinh mỗi bài tập: văn bản, tối đa 5 tệp, trạng thái, điểm, nhận xét, `onTime` của lần nộp đầu, `actedBy` khi phụ huynh nộp thay), `stored_files` (metadata file và nó gắn vào đâu), link phòng học của lớp trong `academic_classes`. Bản sao: `academic_classes` (lớp và gia sư), `class_members` (ai đã vào lớp, `left_at` khi rút), `class_sessions`, `attendance_records`. Mỗi dòng bản sao có `changed_at`: event cũ đến muộn không ghi đè trạng thái mới.

**Quyền (BR-AC-03):** gia sư của lớp, Giáo vụ, Admin thấy cả lớp; chỉ gia sư của lớp và Admin ghi (Giáo vụ 403). Học sinh và phụ huynh (cả chế độ "Xem như con") gửi `studentId` và chỉ thấy phần của em: hỏi student-service `GET /internal/students/{id}/access` (quan hệ `self`, `primary-parent`, `secondary-parent`) và em phải có trong `class_members`. Người ngoài (gia sư lớp khác, học sinh lớp khác, phụ huynh không liên quan) nhận **404**, không phải 403. Học sinh đã rút khỏi lớp vẫn xem bài cũ của mình, không nộp bài mới (422 `NOT_IN_CLASS`); lớp đã đóng chỉ còn xem (422 `CLASS_CLOSED`).

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| POST | `/academic/files` | Tải một tệp (`name`, `contentBase64`): ảnh (JPG, PNG, GIF, WEBP), PDF, Word / Excel / PowerPoint, âm thanh (MP3, M4A, WAV, OGG), nhận theo byte đầu; quá 5 MB → 413, loại khác → 422, kho đầy → 507. Trả `id` để gắn vào tài liệu, bài tập, bài nộp hay bài chữa; tệp không được gắn sau một ngày thì bị xóa | Mọi vai trò |
| GET | `/academic/files/{id}?studentId=` | Tải tệp (attachment): người tải lên, hoặc ai xem được thứ tệp đó gắn vào; bài nộp và bài chữa chỉ gia sư / Giáo vụ / Admin và chính học sinh đó | Như trên |
| GET | `/academic/classes/{id}?studentId=` | Lớp: `view` (`class` / `student`), `canTeach`, link phòng học (`meetingUrl` chỉ ở view `class`; gia đình chỉ có `hasMeeting`, link nhận theo từng buổi), roster (gia đình chỉ thấy em) | Mọi vai trò (theo BR-AC-03) |
| PUT | `/academic/classes/{id}/meeting` | Link phòng học của lớp; chỉ `https` trên `meet.google.com`, `zoom.us`, `*.zoom.us` (BR-AC-02) | TUTOR (lớp mình), ADMIN |
| GET | `/academic/classes/{id}/sessions?studentId=` | Các buổi (từ bản sao) kèm nội dung buổi; gia đình chỉ thấy buổi từ khi vào lớp đến lúc rút khỏi lớp, chỉ nhận link từ 15 phút trước giờ học đến hết buổi (`joinOpensAt`) và không nhận link nào sau khi đã rút; bấm link không phải điểm danh. Tài liệu, bài tập và tệp đăng sau lúc rút cũng trả 404 / không liệt kê | Như trên |
| PUT | `/academic/sessions/{id}/note` | Chủ đề, tóm tắt sau buổi, dặn dò, link riêng của buổi (ghi đè link lớp) | TUTOR (lớp mình), ADMIN |
| GET / POST | `/academic/classes/{id}/materials` | Tài liệu: `FILE` (một tệp đã tải) hoặc `LINK` (https, Drive / YouTube...), gắn lớp hoặc một buổi (`sessionId`) | Đọc: như trên. Ghi: TUTOR, ADMIN |
| DELETE | `/academic/materials/{id}` | Xóa tài liệu và tệp | TUTOR, ADMIN |
| GET / POST | `/academic/classes/{id}/assignments` | Bài tập. Lớp: kèm số đã nộp / chờ chấm / đã chấm; gia đình: kèm trạng thái của em | Đọc: như trên. Ghi: TUTOR, ADMIN |
| GET | `/academic/assignments/{id}?studentId=` | Đề bài và bài làm: cả lớp (mỗi thành viên một dòng, chưa nộp là `NOT_SUBMITTED`) hoặc chỉ của em | Như trên |
| DELETE | `/academic/assignments/{id}` | Chỉ khi chưa ai nộp (409) | TUTOR, ADMIN |
| PUT | `/academic/assignments/{id}/submission` | Nộp hoặc nộp lại (`studentId`, `text`, tối đa 5 `fileIds`). Trước `dueAt` → `SUBMITTED`; sau `dueAt` → `LATE` nếu `allowLate` hoặc bài bị trả lại, không thì 422 `DEADLINE_PASSED`; đã chấm → 409 `ALREADY_GRADED`. Hai yêu cầu cùng lúc vẫn chỉ một bài nộp | STUDENT (bản thân), PARENT (con, ghi `actedBy`) |
| POST | `/academic/submissions/{id}/grade` | `GRADE` (điểm 0..`maxScore`, nhận xét, tệp chữa) → `GRADED` và phát `GradeRecorded` (điểm quy về thang 10); `RETURN` (bắt buộc nhận xét) → `RETURNED` để làm lại | TUTOR (lớp mình), ADMIN |
| GET | `/academic/students/{id}/todo` | Bài cần làm (chưa nộp, cần làm lại) theo hạn nộp, kèm `overdue`, `canSubmit`; bài đã nộp / đã chấm kèm điểm và nhận xét | Gia đình của em; TUTOR (chỉ lớp mình, 404 nếu không dạy em); ADMIN, STAFF |
| GET | `/academic/students/{id}/progress?month=&classId=` | Tiến trình / báo cáo tháng: tỷ lệ chuyên cần (có mặt + đi muộn / buổi đã điểm danh, từ `AttendanceRecorded` / `AttendanceCorrected`), tỷ lệ nộp đúng hạn (bài đã đến hạn trong tháng), điểm thang 10 và xu hướng so với tháng trước (`UP`, `DOWN`, `FLAT`), nội dung các buổi | Như trên |

**Trạng thái bài nộp:** `NOT_SUBMITTED` (không có dòng) → `SUBMITTED` | `LATE` → `GRADED`, hoặc `RETURNED` → nộp lại → `SUBMITTED` | `LATE`. `onTime` chỉ theo lần nộp đầu, nên nộp lại không đổi tỷ lệ đúng hạn.

**Màn hình mới của TimGiaSu** ([docs/10](10-giao-dien.md)): dòng thời gian, huy hiệu, lịch, bảng điểm, trang chủ gia sư.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/academic/students/{id}/activity?classId=&unread=&cursor=&limit=` | Dòng thời gian của học sinh, mới nhất trước (`occurredAt`, rồi `id`), mặc định 20, tối đa 50, `nextCursor` cho trang sau; mỗi mục `kind` (`SESSION_HELD`, `SESSION_NOTE`, `MATERIAL`, `ASSIGNMENT`, `GRADED`, `RETURNED`, `LEAVE`, `CONFIRMATION`), `classId`, `forClass` (mục của cả lớp), `data` (chỉ dữ kiện công khai: tiêu đề, trạng thái, giờ, điểm của chính em), `read`; kèm `unread` | Gia đình của em; gia sư (chỉ lớp mình); Giáo vụ, Admin; người ngoài 404 |
| GET | `/academic/students/{id}/activity/unread-count?classId=` | Số chưa xem | Như trên |
| POST | `/academic/activity/{itemId}/read?studentId=` | Đánh dấu một mục đã xem (mục người xem không thấy được → 404) | Như trên |
| POST | `/academic/students/{id}/activity/read-all?classId=` | Không `classId`: mọi mục đến lúc này là đã xem (`activity_read_marks`); có `classId`: từng mục chưa xem của lớp đó | Như trên |
| GET | `/academic/notifications/badge?studentIds=` | Gia đình: chưa xem của từng em (tối đa 10) và tổng; gia sư (và Admin không gửi `studentIds`): `toGrade`, `leaveRequests` (đơn `ACCEPTED` / `PENDING_PARENT` của buổi từ hôm nay), `disputes` (phản ánh đang mở), `total` | Mọi vai trò |
| GET | `/academic/calendar?from=&to=&studentId=&classId=` | Buổi học (`SESSION`) và hạn nộp (`DUE`, gia đình kèm `work` trạng thái bài của em) giữa hai ngày Việt Nam, tối đa 62 ngày. Gia sư: lớp mình (lớp khác 404); gia đình: bắt buộc `studentId`, chỉ thời gian em học lớp đó; Giáo vụ: bắt buộc `classId`; Admin: lớp mình dạy hoặc `classId` | Mọi vai trò |
| GET | `/academic/students/{id}/grades?classId=` | Bảng điểm: theo lớp các bài của em (trạng thái, điểm, `score10`, nhận xét khi đã chấm), `average10` mỗi lớp và chung | Như dòng thời gian |
| GET | `/academic/classes/{id}/grades` | Bảng điểm cả lớp: các bài, mỗi thành viên một dòng điểm và `average10` | TUTOR (lớp mình), STAFF, ADMIN; gia đình 404 |
| GET | `/academic/tutor/home` | Trang chủ gia sư trong một lần gọi: `today` (buổi hôm nay: `joinUrl` link buổi hoặc lớp, `joinOpensAt`, `attendanceTaken`, `notesWritten`, số học sinh), `toGrade` (số, 10 bài chờ lâu nhất), `leaveRequests`, `disputes` (tên học sinh, **không** lý do), `classes` (thẻ lớp: số học sinh, buổi kế, bài chờ chấm). Công tháng: billing `GET /billing/payroll/work/summary` | TUTOR, ADMIN |

**Dòng thời gian: ai sở hữu dữ liệu.** academic-service giữ một projection `activity_items` (mỗi mục một `key` duy nhất, nên ghi lại hay nhận event trùng không tạo mục mới). Mục được ghi **trong cùng transaction** với việc nó báo: điểm danh (`AttendanceRecorded` / `AttendanceCorrected` → `SESSION_HELD` của từng em, sửa điểm danh chỉ cập nhật `data`), tóm tắt buổi, tài liệu, bài tập (mục của cả lớp, `student_id` null; xóa tài liệu / bài tập thì xóa mục), chấm hoặc trả bài (mục của em); đơn xin nghỉ và xác nhận buổi đến từ `LeaveRequestChanged` / `SessionConfirmationChanged` của schedule-service, kèm bản sao `leave_copies`, `confirmation_copies` (trạng thái mới nhất, cho trang chủ gia sư; event cũ đến muộn không ghi đè). Mục của cả lớp chỉ hiện cho thành viên trong khoảng thời gian em ở lớp (như BR-AC-03). Trạng thái đã xem theo **tài khoản đang xem**: `activity_reads` (từng mục) và `activity_read_marks` (đã xem tất cả đến một thời điểm, theo tài khoản và học sinh). Migration `20261130100000_activity` chép các buổi đã điểm danh, nội dung buổi có tóm tắt, tài liệu, bài tập, bài đã chấm / trả lại có từ trước, đánh dấu `backfilled` (hiện ra nhưng không tính là chưa xem). Lớp có trước academic-service được chép lần đầu truy cập (`ensureClass`) không sinh mục cho quá khứ.

**Phát event:** `GradeRecorded`, `SessionNotesRecorded` (lần đầu nội dung buổi có tóm tắt sau buổi; schedule-service mở khung 48 giờ xác nhận, docs/08 §5.2), `HomeworkGradingOverdue` (job mỗi giờ: bài tập còn bài nộp `SUBMITTED` / `LATE` chưa chấm 7 ngày sau hạn, hạn trong 7 ngày gần nhất, mỗi bài tập một lần theo `assignments.grading_overdue_at`; docs/11 §5). **Nhận event:** `ClassCreated` (bản sao lớp đầy đủ từ đầu), `ClassUpdated` (đổi gia sư), `ClassTutorChanged` (chuyển lớp, BR-CL-08), `ClassClosed`, `StudentEnrolled`, `StudentWithdrawn` (`SYNC_FAILED` thì xóa khỏi `class_members`), `SessionChanged`, `AttendanceRecorded`, `AttendanceCorrected`, `LeaveRequestChanged`, `SessionConfirmationChanged` (docs/10).
**Gọi đồng bộ:** student-service `GET /internal/students/{id}/access`; class-service `GET /internal/classes/{id}/roster` và `GET /internal/students/{id}/classes`, schedule-service `GET /internal/classes/{id}/sessions`: lần đầu gặp một lớp có từ trước khi có academic-service (chưa có bản sao đầy đủ, `synced_at` null), service chép cả lớp, roster, buổi và điểm danh về rồi mới trả lời; sau đó chỉ dùng event. Lớp class-service không biết → 404; class-service hay schedule-service không trả lời → 503.
**Biến môi trường:** `CLASS_SERVICE_URL`, `SCHEDULE_SERVICE_URL`, `STUDENT_SERVICE_URL`, `FIREBASE_DATABASE_URL`, `FIREBASE_DATABASE_EMULATOR_HOST` (emulator), `FILE_DATA_KEY` (cùng khóa với tutor-service), `FILE_QUOTA_BYTES` (mặc định 500 MB). Mỗi thay đổi ghi Change record (`file.upload`, `class.meeting`, `session-note.*`, `material.*`, `assignment.*`, `submission.*`).

---

## 8. Billing Service

**Dữ liệu:** `fee_policies` (lịch sử phí theo kỳ, kèm gia sư của lớp), `student_snapshots` (tên, người thanh toán, trạng thái; không có gia sư; `changed_at`: `StudentCreated` và `StudentUpdated` đi hai queue khác nhau, event cũ đến muộn không ghi đè người thanh toán mới), `invoice_emails` (mỗi lần gửi hóa đơn qua email, docs/10), `session_calendar`, `invoices` (không có gia sư: một học sinh học nhiều gia sư), `invoice_items` (`tutor_id` theo từng dòng, là gia sư của lớp của dòng đó; null với dòng chuyển số dư), `payments`, `consents`, `bank_accounts`, công dạy (`rank_rates`: đơn giá giờ của từng cấp độ theo tháng áp dụng; `tutor_ranks`: cấp độ của gia sư theo tháng trả, từ `TutorRankChanged`, không có dòng = `C`; `class_pay_overrides`: đơn giá riêng của lớp từ `ClassPayRateSet`; `session_times`: giờ bắt đầu / kết thúc theo lịch từ `SessionChanged`; `pay_rates`: mức công mỗi buổi cũ trước docs/11 S2, không còn đọc; `session_attendance`, `work_items` (`hourly`, `minutes`, `rate_source`, `rank`), `session_reviews`: trạng thái xác nhận của buổi từ `SessionReviewChanged`, docs/08 §5.2; migration ghi `CLEARED` cho mọi buổi đã có công trước P6), `payroll_runs`, `payouts`, `audit_log`, `processed_events`, `outbox_events`

**Tiền công một buổi** (docs/11 §1): đơn giá (VND/giờ) × số giờ **theo lịch** (`endTime − startTime`, không theo giờ bấm Bắt đầu / Kết thúc), làm tròn đến đồng. Đơn giá = đơn giá riêng của lớp (`class_pay_overrides`, cho buổi từ ngày đặt) nếu có, ngược lại đơn giá cấp độ của gia sư trong tháng của buổi (cấp mới chỉ áp dụng từ tháng sau, không tính lại). Dòng công đã vào kỳ chi trả không bao giờ đổi; dòng chưa vào kỳ được tính lại khi giờ học, cấp độ hay đơn giá riêng đến sau điểm danh. Dòng công trước docs/11 S2 (`hourly = false`) giữ mức mỗi buổi cũ.

**Công hợp lệ** (BR-PY-01 mở rộng, docs/08 §5.2): buổi đã điểm danh, đã qua hạn sửa 48 giờ, đã biết giờ học của buổi, có ít nhất một học sinh `PRESENT` / `LATE` (vắng có phép hay không phép đều không tính, C4 / C5; buổi `TRIAL` trả "Phí học thử" theo cấp độ × giờ), buổi không bị hủy / dời, **và** xác nhận của gia đình đã xong (`session_reviews.status = CLEARED`: gia sư đã ghi nội dung buổi, gia đình xác nhận hoặc quá 48 giờ, phản ánh đã được Giáo vụ xử lý). Trạng thái công ở `GET /billing/payroll/work`: `WAITING_LOCK`, `NO_RATE`, `NOT_PAYABLE`, `AWAITING_CONFIRMATION`, `DISPUTED`, `ELIGIBLE`, `IN_RUN`, `PAID`; dòng điều chỉnh của buổi đang bị phản ánh cũng chờ. `GET /billing/payroll/preview` thêm `unsettled` (số dòng công chờ xác nhận / đang phản ánh, không tính vào kỳ).

`session_calendar` là bản sao cục bộ các buổi học (từ `SessionScheduled` / `SessionCancelled` / `SessionRescheduled`). Billing dùng nó để tính phí `MONTHLY` theo tỉ lệ số buổi khi vào / rời lớp giữa tháng (BR-BI-05, BR-BI-06), không gọi đồng bộ sang Schedule. `SessionRescheduled` đánh dấu buổi cũ `RESCHEDULED` và thêm buổi mới, nên buổi bị dời chỉ được đếm một lần; buổi `CANCELLED` không được đếm, buổi bù được đếm. Mọi bản sao được cập nhật từ event, xử lý lại một event không làm thay đổi dữ liệu; event đến trước bản ghi nó cần (ví dụ `StudentStatusChanged` trước `StudentCreated`) được thử lại sau.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/billing/invoices?period=&status=&kind=&studentId=` | Danh sách hóa đơn (`kind` = `MONTHLY` / `ENROLLMENT`). Học phí là của trung tâm (docs/08 C10, P8): gia sư → 403 ở mọi endpoint hóa đơn, thanh toán, công nợ, doanh thu | ADMIN, STAFF |
| GET | `/billing/invoices/dashboard` | Bảng điều khiển trung tâm (docs/08 P7): `overdue` (số hóa đơn `OVERDUE`), `overdueOwed` (số tiền còn nợ trên các hóa đơn đó: tổng trừ thanh toán, cộng lại bút toán đảo), `awaitingPayment` (hóa đơn `ISSUED` / `PARTIALLY_PAID`), 5 hóa đơn quá hạn lâu nhất (`oldestOverdue`: học sinh, kỳ, còn nợ, hạn). Gia sư, gia đình → 403 | ADMIN, STAFF |
| GET | `/billing/invoices/{id}` | Chi tiết hóa đơn, các dòng phí (FEE, ADJUSTMENT) và thanh toán; người khác (kể cả phụ huynh phụ) → 404, gia sư → 403 | ADMIN, STAFF, Payer, học sinh dưới 18 (của mình, chỉ đọc) |
| POST | `/billing/invoices/{id}/email` | "Gửi hóa đơn qua email" ([docs/10](10-giao-dien.md) 2.12): hóa đơn `ISSUED` / `PARTIALLY_PAID` / `OVERDUE` / `PAID` (nháp, hủy → 409 `INVOICE_NOT_ISSUED`) gửi tới email người thanh toán hiện tại (bản sao học sinh, không có thì email trên hóa đơn; không có email → 422 `PAYER_HAS_NO_EMAIL`): HTML và văn bản với các dòng phí, tổng, đã trả, còn phải đóng, hạn, và ảnh VietQR (tài khoản trung tâm, gắn `cid:vietqr`) khi còn nợ và đã cấu hình `BILLING_BANK_*`. SMTP như identity-service (`SMTP_*`; Mailpit khi chạy local; chưa cấu hình → 503). Tối đa 3 lần mỗi hóa đơn mỗi giờ (`invoice_emails`, khóa advisory theo hóa đơn; quá → 429 `INVOICE_EMAIL_LIMIT` kèm `retryAfter` giây); mỗi lần một Change record `invoice.email` (địa chỉ bị che); gửi lỗi thì không tính lần và không ghi gì. Trả `to` đã che, `withQr`, `left`. Học sinh dưới 18 đọc được hóa đơn nhưng gửi → 403 `PAYER_ONLY`; gia sư → 403 | ADMIN, STAFF, Payer |
| GET | `/billing/enrollments/{enrollmentId}/invoice` | Hóa đơn ghi danh của một ghi danh `MONTHLY` | ADMIN, STAFF, Payer |
| GET | `/billing/invoices/{id}/qr` | Chuỗi VietQR (NAPAS 247, chuẩn EMVCo) để chuyển khoản số còn nợ, nội dung `TMS <8 ký tự đầu id>`; tài khoản nhận **luôn** là tài khoản trung tâm `BILLING_BANK_BIN` / `BILLING_BANK_ACCOUNT` / `BILLING_BANK_ACCOUNT_NAME`, dù `PAYOUT_MODE` bật hay không, không bao giờ là tài khoản của gia sư ([docs/08 C10](08-trung-tam-spec.md), P8); chưa cấu hình → 503; hóa đơn đã trả đủ / nháp / hủy → 409 | ADMIN, STAFF, Payer |
| GET | `/billing/bank-account` | Tài khoản ngân hàng của chính mình (số luôn ở dạng `••••1234`), trạng thái `ACTIVE` / `MASKED`, Consent và `policyVersion` hiện hành ([ADR-0006](adr/0006-bank-details-with-consent.md)) | TUTOR, ADMIN, PARENT, STUDENT |
| PUT | `/billing/bank-account` | Lưu tài khoản; body phải có `consent: true` và `policyVersion` hiện hành, thiếu → 400 và không lưu gì; số tài khoản mã hóa AES-256-GCM bằng `BANK_DATA_KEY` (thiếu khóa → 503) | TUTOR, ADMIN, PARENT, STUDENT |
| DELETE | `/billing/bank-account/consent` | Rút đồng ý: xóa số đầy đủ và tên chủ tài khoản, giữ BIN + 4 số cuối; Consent giữ lại với `withdrawn_at`; không có Consent đang hiệu lực → 404 | TUTOR, ADMIN, PARENT, STUDENT |
| GET | `/billing/banks` | Ngân hàng nhận chuyển khoản NAPAS 247 (BIN, tên) cho ô chọn; `PUT /billing/bank-account` chỉ nhận BIN trong danh sách này | Mọi vai trò |
| GET | `/billing/bank-accounts` | Tài khoản của người thanh toán để trung tâm hoàn tiền: số đầy đủ khi Consent còn hiệu lực, chỉ bản đã che sau khi rút. Gia sư không thu học phí nên không hoàn tiền, không xem (P8) | ADMIN |
| GET | `/billing/bank-accounts/tutors/{id}` | Tài khoản ngân hàng của một gia sư cho trang "Xem thông tin" (docs/11 §8): luôn che số (`••••1234`), ngân hàng, chủ tài khoản, trạng thái; chưa khai → `account: null` | ADMIN |
| POST | `/billing/invoices/{id}/payments` | Ghi nhận thanh toán thủ công `{amount, method, paidAt?, note?}` trên hóa đơn `ISSUED` / `PARTIALLY_PAID` / `OVERDUE`; vượt số còn nợ → 422 kèm `outstanding`; `paidAt` ở tương lai → 422; phát `PaymentReceived` (BR-BI-07) | ADMIN, STAFF |
| POST | `/billing/payments/{id}/reversal` | Bút toán đảo cho khoản ghi sai (kèm `reason`), mỗi khoản chỉ đảo một lần, không đảo bút toán đảo; trạng thái hóa đơn tính lại (có thể về `ISSUED` / `OVERDUE`); không phát `PaymentReceived` | ADMIN, STAFF |
| POST | `/billing/invoices/{id}/void` | Hủy hóa đơn đã phát hành mà chưa thanh toán (kèm `reason`) và phát hành hóa đơn thay thế cùng các dòng phí, tên / người thanh toán mới nhất, `replaces_invoice_id`, hạn = max(hạn cũ, hôm nay + 7 ngày), phát `InvoiceIssued`. Hóa đơn nháp, đã hủy, hoặc đã có thanh toán → 409 (đảo thanh toán trước) (BR-BI-04) | ADMIN, STAFF |
| GET | `/billing/students/{id}/balance` | Công nợ học sinh: tổng còn nợ, phần quá hạn, từng hóa đơn chưa trả đủ, và số phí tạm tính của tháng này (chưa phải trả) | ADMIN, STAFF, Payer, học sinh dưới 18 (của mình) |
| GET | `/billing/students/{id}/invoices` | Hóa đơn đã phát hành của học sinh (không có nháp), mới nhất trước, không có dòng phí; mỗi hóa đơn kèm `paid`, `outstanding` và `payments` (khoản thu, bút toán đảo) cho màn Học phí ([docs/10](10-giao-dien.md) 2.26, 2.32) | ADMIN, STAFF, Payer, học sinh dưới 18 (của mình) |
| GET | `/billing/payroll/classes?period=` | Trang trả công theo lớp (docs/11 §3): mỗi lớp có công hoặc học phí trong tháng: `kind` (`TRIAL` = "Phí học thử"), gia sư, `rank`, `sessions` + `minutes` (buổi có người học), `rates` (VND/giờ), `rateSource` (`RANK` / `OVERRIDE`), `pay` (công + điều chỉnh của tháng), `unpriced` (buổi chưa biết giờ học), `revenueIssued` (dòng phí của hóa đơn đã phát hành, kỳ dịch vụ = tháng), `revenueReceived` (phần đã thu của các dòng đó, theo tỉ lệ đã trả của hóa đơn), `centreShare = revenueReceived − pay`; kèm `totals` | ADMIN |
| GET | `/billing/payroll/work?period=` (bổ sung S4) | Dòng `kind = PENALTY`: tiền phạt vi phạm (âm), `note` ghi loại và lần; `work/summary` có thêm `penalties` (tổng tiền phạt của tháng, âm); `payroll/classes` để tiền phạt ngoài các lớp và ghi ở `totals.penalties` | TUTOR (của mình), ADMIN |
| GET | `/billing/payroll/rank-rates` | Đơn giá giờ của mỗi cấp độ đang áp dụng (`{C, TC, TT}`); dữ liệu tiền công nên Giáo vụ không xem (403) | ADMIN |
| GET | `/billing/payroll/work/summary?period=` | Công tháng của gia sư cho trang chủ (docs/10 2.10): số buổi, `total`, `paid`, `inRun`, `payable` (đủ điều kiện), `waiting` (chờ khóa / chờ gia đình), `disputed`, `withoutRate`, tính từ cùng các dòng với `GET /billing/payroll/work` | TUTOR (của mình), ADMIN |
| GET | `/billing/reports/revenue?from=YYYY-MM&to=YYYY-MM` | Doanh thu theo tháng: `billed` = các dòng của hóa đơn đã phát hành theo tháng của khoản phí; `collected` = thanh toán trừ bút toán đảo theo tháng nhận tiền (giờ Việt Nam), của cả trung tâm | ADMIN |
| GET | `/internal/students/{id}/open-invoices` | Hóa đơn chưa `PAID` / `VOID` của học sinh (kể cả nháp có phí), student-service dùng để chặn ẩn danh hóa (BR-ST-08) | Nội bộ |
| POST | `/webhooks/payments/{provider}` | Nhận webhook từ cổng thanh toán / ngân hàng | Chữ ký webhook |

**Hai loại hóa đơn:**
- **Hóa đơn tháng** (`MONTHLY`): `DRAFT` trong tháng, chốt 00:00 ngày 1, hạn ngày 10 (`BILLING_INVOICE_DUE_DAY`). Khi chốt: thêm dòng phí lớp `MONTHLY`, đánh dấu tháng đã chốt (`period_closes`: phí đến muộn đi vào tháng kế tiếp, không mở lại tháng cũ), rồi `DRAFT → ISSUED` và phát `InvoiceIssued`; tổng bằng 0 thì `VOID` (BR-BI-02); tổng âm thì chuyển số dư sang hóa đơn tháng sau (không hoàn tiền) rồi `VOID`. Chạy lại vô hại.
- **Quá hạn** (cả hai loại): từ 08:00 hằng ngày, hóa đơn chưa trả đủ sau `due_date` → `OVERDUE`; `InvoiceOverdue` phát đúng một lần cho mỗi mốc hạn + 1, + 5, + 10 ngày (`invoice_reminders`); nếu service ngừng chạy vài ngày thì chỉ gửi mốc muộn nhất đã tới (BR-BI-03).
- **Hủy và thay thế:** dòng phí của hóa đơn bị hủy được chép sang hóa đơn thay thế và đánh dấu `superseded`; chỉ bản chép được tính khi đối chiếu điểm danh, nên không tính trùng. Dòng của hóa đơn tự `VOID` vì tổng 0 vẫn được tính (chúng bù trừ nhau).
- **Hóa đơn ghi danh** (`ENROLLMENT`): tạo khi nhận `StudentEnrolled` của lớp `MONTHLY`, `ISSUED` ngay với phí tháng đầu theo tỉ lệ số buổi từ ngày vào lớp đến cuối tháng trên tổng số buổi của tháng (lớp mới chưa có buổi nào thì theo số ngày), hạn 7 ngày, phát `InvoiceIssued` (BR-BI-06). Vào lớp sau buổi cuối cùng của tháng thì hóa đơn ghi danh thu trọn tháng sau. Hóa đơn tháng không lặp lại tháng đã thu ở đây. Lớp `PER_SESSION` không có hóa đơn ghi danh.
- Rút khỏi lớp (`StudentWithdrawn`, kể cả lý do `UNPAID`): hóa đơn ghi danh không bị sửa hay xóa; nếu đã thu nhiều buổi hơn số buổi học sinh còn được học thì phần chênh lệch là dòng `ADJUSTMENT` âm trên hóa đơn `DRAFT` kế tiếp (BR-BI-05, không hoàn tiền mặt).

**Cách tính phí trên hóa đơn tháng:**
- Lớp `PER_SESSION`: mỗi `AttendanceRecorded` tính phí của kỳ chứa buổi học (`fee_policies`) cho `PRESENT`, `LATE`, và `ABSENT` nếu lớp bật `charge_absent`; `EXCUSED` không tính. Mỗi (buổi, học sinh) tối đa một dòng `FEE` (BR-BI-01), nên event gửi trùng không tạo thêm dòng. Học sinh `DROPPED` vẫn bị tính các buổi đã học (BR-BI-09).
- Sửa điểm danh (`AttendanceCorrected`): nếu dòng phí còn trên hóa đơn `DRAFT` thì sửa / xóa ngay dòng đó; nếu hóa đơn đã phát hành thì phần chênh lệch thành dòng `ADJUSTMENT` (có thể âm, `adjusts_item_id` trỏ dòng gốc) trên hóa đơn `DRAFT` kế tiếp. Điểm danh đến sau khi đã chốt (buổi `MISSED` điểm danh bổ sung) được tính ở hóa đơn `DRAFT` kế tiếp, `service_period` vẫn là tháng của buổi học.
- Lớp `MONTHLY`: điểm danh không sinh phí. Khi chốt tháng, mỗi ghi danh có một dòng phí cố định; vào / rời giữa tháng thì tính theo tỉ lệ số buổi trong `session_calendar` (ngày rời lớp không tính). Tháng đã được hóa đơn ghi danh thu thì bỏ qua (`UNIQUE(enrollment_id, service_period)`).

Hóa đơn đã `ISSUED` không bao giờ bị sửa. Sửa sai được ghi thành dòng `ADJUSTMENT` trên hóa đơn `DRAFT` kế tiếp ([ADR-0002](adr/0002-immutable-invoices-with-adjustments.md)). Trạng thái hóa đơn luôn suy ra từ các khoản `PAYMENT` và `REVERSAL`: trả đủ → `PAID`; chưa đủ mà đã quá hạn → `OVERDUE`; có trả một phần → `PARTIALLY_PAID`; chưa trả → `ISSUED`. Bảng `payments` chỉ được thêm: trigger trong database từ chối `UPDATE` / `DELETE`. Hủy hóa đơn chỉ được khi số đã thu (sau khi đảo) bằng 0.

**Người xem hóa đơn:** Admin, Giáo vụ, và người thanh toán (phụ huynh chính của học sinh do phụ huynh trả, hoặc học sinh tự trả), kiểm tra qua `isPayer` của student-service; thêm **học sinh dưới 18 tuổi với hóa đơn của chính em** (`relation = self` và `minor`, docs/10 2.11): xem danh sách, chi tiết, công nợ, VietQR, nhưng mọi thao tác tiền vẫn chỉ Giáo vụ / Admin và gửi email chỉ người thanh toán. Người khác, kể cả phụ huynh phụ và học sinh từ 18 tuổi do phụ huynh trả, nhận 404; gia sư 403 (P8).

**Phát event:** `InvoiceIssued` (kèm `kind`), `PaymentReceived` (kèm `invoiceKind`, `enrollmentId`, `invoiceStatus`), `InvoiceOverdue`
**Nhận event:** `StudentCreated`, `StudentUpdated`, `StudentStatusChanged`, `ClassCreated` (ghi `kind`: lớp `TRIAL` có công "Phí học thử"; học phí 0 nên không sinh dòng phí hay hóa đơn, docs/08 C3; `trialPay` của event cũ bị bỏ qua), `SessionChanged` (`session_times`; buổi đã có dòng công chưa chi mà nay do gia sư khác dạy thì dòng công chuyển sang gia sư đó, tính lại theo đơn giá của họ), `TutorRankChanged` (`tutor_ranks`), `ClassPayRateSet` (`class_pay_overrides`: chỉ áp dụng khi buổi do đúng gia sư được đặt giá dạy; lớp chuyển sang gia sư khác thì gia sư mới nhận đơn giá cấp độ của mình, docs/11 §1), `TutorPenaltyApplied` (một dòng `PENALTY` âm trong công của tháng vi phạm, mỗi vi phạm một lần; không chờ gia đình xác nhận; nhiều tiền phạt hơn tiền công thì gia sư bị giữ lại `NOTHING_TO_PAY` tới kỳ sau, docs/11 §5), `ClassTutorChanged` (chuyển lớp, BR-CL-08: dòng `fee_policies` đang áp dụng và các dòng sau ghi gia sư mới, dòng học phí lập từ nay mang gia sư mới; tháng trước giữ gia sư cũ), `ClassUpdated`, `StudentEnrolled`, `StudentWithdrawn`, `AttendanceRecorded`, `AttendanceCorrected`, `SessionScheduled`, `SessionCancelled`, `SessionRescheduled`, `SessionReviewChanged` (công chỉ được chi khi `CLEARED`; event cũ đến muộn không ghi đè)
**Tác vụ định kỳ:** mỗi 5 phút kiểm tra: chốt tháng trước nếu chưa chốt (00:00 ngày 1); từ 08:00 đánh dấu hóa đơn quá hạn và gửi nhắc. Cả hai idempotent.

---

## 9. Notification Service

**Dữ liệu:** `notifications`, `templates`, `user_preferences`, `processed_events`

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/notifications/me` | Thông báo trong app của người dùng | Đã đăng nhập |
| PATCH | `/notifications/{id}/read` | Đánh dấu đã đọc | Đã đăng nhập |
| GET/PUT | `/notifications/preferences` | Chọn kênh, bật / tắt từng loại thông báo | Đã đăng nhập |
| POST | `/notifications/devices` | Đăng ký push token (FCM) | Đã đăng nhập |

**Nhận event:** `UserRegistered`, `InvitationCreated`, `EnrollmentConfirmed`, `SessionScheduled`, `SessionCancelled`, `SessionRescheduled`, `AttendanceRecorded` (khi vắng), `GradeRecorded`, `InvoiceIssued`, `InvoiceOverdue`, `PaymentReceived`, `MonthlyReportGenerated`
**Cách thiết kế:** mỗi kênh gửi là một *adapter* (`EmailChannel`, `SmsChannel`, `ZaloChannel`, `PushChannel`) cài đặt chung một interface `NotificationChannel`. Nhờ vậy có thể đổi nhà cung cấp mà không sửa logic nghiệp vụ.

## 9b. Audit Service

Nhật ký kiểm toán ([ADR-0005](adr/0005-audit-log.md)). Chỉ Admin truy cập.

**Dữ liệu:** `access_log` (một dòng mỗi request qua gateway; chỉ được thêm, job dọn theo `AUDIT_RETENTION_DAYS`, mặc định 365 ngày). Change record nằm ở bảng `audit_log` trong database của từng service, đọc qua `GET /internal/audit` của service đó.

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/audit/access?userId=&correlationId=&method=&status=&from=&to=&limit=&cursor=` | Access record, mới nhất trước, phân trang bằng `nextCursor` | ADMIN |
| GET | `/audit/changes?correlationId=&entityId=&actorId=&from=&to=&limit=` | Change record của mọi service, gộp theo thời gian; `unavailable` liệt kê service không trả lời | ADMIN |

**Nhận:** Access record trên exchange `tms.audit`, routing key `access.recorded`, queue `audit.access-recorded` (bản ghi sai hợp đồng vào `audit.dlq`). Lưu theo `id` nên nhận trùng không tạo dòng mới.

---

## 9c. Tutor Service

Hồ sơ gia sư và việc xác minh ([docs/07](07-gia-su-spec.md) §2). Cổng 3009, PostgreSQL `tutor_db`; nội dung file nằm ở Firebase Realtime Database (§5).

| Method | Endpoint | Mô tả | Quyền |
|---|---|---|---|
| GET | `/tutors/locations/provinces`, `/tutors/locations/provinces/{code}/wards` | 34 tỉnh và phường/xã sau sắp xếp 2025, cho ô chọn; khu vực `LOCAL` chỉ nhận mã có trong danh sách và phường/xã thuộc đúng tỉnh; danh mục công khai nên **khách cũng đọc được** (bộ lọc nơi học của trang tìm kiếm công khai, [docs/10](10-giao-dien.md) 2.31) | Mọi vai trò, khách |
| GET / PUT | `/tutors/me` | Hồ sơ của mình (lần đầu tạo bản `DRAFT`). PUT thay cả danh sách môn, khu vực, giờ rảnh; môn đã duyệt giữ trạng thái, môn mới `PENDING`. Đổi loại, tên, trường khi đã `VERIFIED` thì hồ sơ về `SUBMITTED`. Có `phone` (số di động Việt Nam 10 chữ số) và `provinceCode` (tỉnh / thành nơi ở), bắt buộc khi gửi duyệt (docs/11 S1). | TUTOR, ADMIN |
| POST | `/tutors/me/credentials` | Minh chứng kèm file (base64 trong JSON): PDF / PNG / JPEG theo byte đầu, tối đa 5 MB (413), kho đầy 507; `score` (điểm / xếp loại của chứng chỉ, không bắt buộc, công khai ở danh bạ khi đã xác minh) | TUTOR, ADMIN |
| DELETE | `/tutors/me/credentials/{id}` | Xóa minh chứng và nội dung file | TUTOR, ADMIN |
| GET | `/tutors/me/credentials/{id}/file` | Tải file (attachment) | Chủ hồ sơ |
| POST | `/tutors/me/submit` | Gửi duyệt; thiếu gì thì 422 kèm `missing` (BR-TU-03). Gia sư chưa được nhận cần một minh chứng loại `CV` (`a CV credential`); CV không tính là minh chứng chuyên môn. Lần gửi đầu là **ứng tuyển**: mở tuyển dụng ở `APPLIED`, phát `TutorRecruitmentChanged` (docs/11 §4) | TUTOR, ADMIN |
| GET | `/tutors/directory?subject=&grade=&provinceCode=&online=true&weekday=&q=&ids=&page=&pageSize=` | Danh bạ gia sư `VERIFIED` (docs/08 §4.1): tên hiển thị, loại, trường, môn × khối đã duyệt, bằng cấp / chứng chỉ đã duyệt còn hạn (tên, nơi cấp, điểm, nhãn "Đã xác minh bởi Trung tâm"), khu vực, thống kê (`sessionsTaught` buổi `COMPLETED`, `studentsTaught` học sinh khác nhau có mặt / đi muộn, `averageRating` trung bình các đánh giá Giáo vụ đã duyệt, làm tròn một chữ số, null khi chưa có, `ratingCount`). **Không bao giờ** có email, số điện thoại, file, số hiệu văn bằng, GPA, giới thiệu, học phí đề xuất, lịch sử duyệt (chỉ đọc các trường liệt kê sẵn; `directory.int.spec.ts` kiểm tra trên JSON). Lọc theo môn, khối, tỉnh, dạy online, thứ có giờ dạy, tên, danh sách id. **Phân trang** (P8): `page`, `pageSize` (mặc định 20, có `ids` thì 50, tối đa 50), trả `{ items, total, page, pageSize }`; bộ lọc chạy trong database trước khi chia trang; `ids` tối đa 50 | Mọi vai trò |
| | | **TimGiaSu (docs/10):** khách xem được (2.5); thêm `wardCode` (cần `provinceCode`: gia sư dạy phường đó hoặc cả tỉnh), `mode` (`OFFLINE` / `ONLINE`, hình thức để tính học phí dự kiến; mặc định `ONLINE` khi có `online=true`, không thì `OFFLINE`), `feeMin` / `feeMax` (học phí dự kiến mỗi buổi, lọc trong database trên bản sao `listed_prices`), `slots` / `slotsOf` / `sort=match` như catalog lớp. Mỗi môn đã duyệt có `estimatedFee` (`{amount, feeType: 'PER_SESSION', mode}` thấp nhất của các dòng giá đang áp dụng cùng môn, không phân biệt hoa thường, cùng hình thức, có khối chung với môn của gia sư, hoặc chứa khối đang tìm; không có thì `null`), thẻ có `estimatedFeeFrom`; `slotMatch` = số khung giờ rảnh của em gặp giờ trống thực tế của gia sư cùng thứ (trùng ít nhất 1 giờ, hoặc cả khung nếu ngắn hơn, đổi về giờ Việt Nam) trong 4 tuần tới, trên tổng khung giờ của em. `sort=match` tính cho mọi gia sư qua bộ lọc rồi mới chia trang | |
| GET | `/tutors/directory/{id}` | Như trên cho một gia sư (khách xem được; nhận `mode`, `grade` cho học phí dự kiến và `slots` / `slotsOf` cho `slotMatch`), thêm `weeklyHours` và **lịch trống thực tế** `freeSlots`: khung giờ dạy của 28 ngày tới (theo múi giờ của khung) trừ các buổi `SCHEDULED` / `IN_PROGRESS` của gia sư (bản sao `tutor_sessions` từ `SessionChanged`, không gọi schedule-service) và phần đã qua của hôm nay; `ratings`: 10 đánh giá đã duyệt mới nhất (điểm, nhận xét, tháng; **không** có tên hay id học sinh, BR-TU-05); gia sư chưa `VERIFIED` → 404 | Mọi vai trò |
| GET | `/tutors?status=&stage=&waiting=true&q=&orIds=` | Danh sách để duyệt, có `phone`, `provinceCode`, `code`, `rank`, `recruitmentStage`; `stage` lọc theo bước tuyển dụng (docs/11 §4); `q` tìm theo tên hiển thị, mã `GS` (hoặc 3–5 chữ số của nó), số điện thoại, tỉnh / thành; `orIds` (tối đa 200) thêm các gia sư có tài khoản khớp `q` theo email, do trang lấy từ `GET /users?q=` (docs/11 S1) | ADMIN, STAFF |
| GET | `/tutors/dashboard` | Bảng điều khiển trung tâm (docs/08 P7): `waitingReview` (hồ sơ `SUBMITTED`, hoặc `VERIFIED` có mục mới chờ duyệt: cùng điều kiện với `waiting=true`), `verified` (số gia sư `VERIFIED`), 5 hồ sơ chờ lâu nhất | ADMIN, STAFF |
| GET | `/tutors/{id}`, `/tutors/{id}/credentials/{cid}/file` | Hồ sơ kèm lịch sử duyệt, `rank`, `code`, `hiredAt`, `rankChangedAt`, `codeHistory` (mọi mã đã có) và `recruitment` (bước, lời mời, hai kết quả kèm ghi chú của trung tâm; gia sư ở `GET /tutors/me` thấy bước, lời mời, kết quả nhưng không thấy ghi chú); file minh chứng | ADMIN, STAFF |
| GET | `/tutors/recruitment/defaults` | `{centreAddress}`: địa điểm mặc định của email mời (`CENTRE_ADDRESS`) | ADMIN |
| POST | `/tutors/{id}/recruitment/cv` | Đạt vòng CV `{note?}`: hồ sơ `SUBMITTED`, ứng viên ở `APPLIED`, có CV; → `CV_PASSED` | ADMIN |
| POST | `/tutors/{id}/recruitment/invite` | **Một** email mời phỏng vấn và dạy thử `{interviewAt, trialAt, online, place?, trialSubject, note?}`: hai thời điểm phải ở tương lai (422); `place` trống = `CENTRE_ADDRESS`, trực tuyến thì `place` phải là link `https://…`; → `INVITED`, phát `TutorRecruitmentChanged` (identity-service gửi email). Gửi lại với lịch mới khi chưa ghi kết quả nào | ADMIN |
| POST | `/tutors/{id}/recruitment/results` | `{round: INTERVIEW \| TRIAL, result: PASSED \| FAILED, note?}`: ghi riêng từng vòng, sửa được khi còn `INVITED` | ADMIN |
| GET | `/tutors/violations?q=&severity=&status=&tutorId=&orIds=` | "Quản lý vi phạm" (docs/11 §5): mới nhất trước, mỗi dòng kèm `tutor` (mã GS, tên, SĐT); tìm theo mã, tên, SĐT (`orIds` = tài khoản khớp email); `alerts` = các cảnh báo cho thôi việc còn mở | ADMIN, STAFF |
| POST | `/tutors/{id}/violations` | Ghi tay `{type, date?, detail, sessionId?, classId?}`: lần thứ mấy, mức độ và tiền phạt do hệ thống tính (cộng dồn theo loại, không tính vi phạm đã chấp nhận giải trình; nghỉ có phép đếm theo tháng, lần 4 thành nghỉ không phép). Gia sư chưa được nhận → 409 `NOT_HIRED` | ADMIN, STAFF |
| POST | `/tutors/violations/{id}/decision` | `{accept, note}` trên vi phạm `PENDING_REVIEW`: chấp nhận → `ACCEPTED` (không phạt, không tính lần); không chấp nhận (bắt buộc `note`) → `REJECTED` và phát `TutorPenaltyApplied` nếu tiền phạt > 0 | ADMIN |
| POST | `/tutors/violations/{id}/dismissal` | Cảnh báo cho thôi việc `{dismiss, note}`: `false` = giữ lại (đóng cảnh báo này); `true` = cho thôi việc (giao diện đã vô hiệu hóa tài khoản trước, identity từ chối khi còn lớp đang mở, BR-CL-08): hồ sơ `SUSPENDED`, đóng mọi cảnh báo của gia sư. Không có cảnh báo đang mở → 409 | ADMIN |
| GET | `/tutors/me/violations` | "Vi phạm của tôi": vi phạm của chính gia sư và `counts` (số lần theo loại, tổng tiền phạt đã trừ) | TUTOR |
| POST | `/tutors/me/violations/{id}/explanation` | Giải trình `{explanation}` một lần, trong 3 ngày (`explainBy`), khi còn `AWAITING_EXPLANATION` → `PENDING_REVIEW`; quá hạn hoặc đã gửi → 409 `EXPLANATION_CLOSED`; vi phạm của người khác → 404 | TUTOR |
| POST | `/tutors/{id}/rank-up` | "Lên rank" bằng tay (docs/11 §1) `{reason?}`: lên một cấp (`C → TC → TT`), chỉ đổi tiền tố mã (5 chữ số giữ nguyên), ghi `tutor_code_history`, phát `TutorRankChanged` với `effectiveFrom` = tháng sau và `TutorContactChanged` (mã mới cho identity). Chưa được nhận → 409 `NOT_HIRED`; đã `TT` → 409 `TOP_RANK` | ADMIN |
| GET | `/tutors/up-rank?q=&orIds=` | "Duyệt Up Rank" (docs/11 §6): mọi gia sư đã nhận, đang `VERIFIED`, cấp `C` / `TC`, kèm từng điều kiện tính từ lần đổi cấp gần nhất (hoặc ngày nhận): số tháng dạy / số tháng cần (3 hoặc 4), điểm trung bình và số đánh giá đã duyệt (≥ 4,5 và ≥ 5), số vi phạm tính (không tính vi phạm được chấp nhận giải trình và lần nghỉ có phép miễn phí), trách nhiệm (buổi đã kết thúc quá 24 giờ chưa điểm danh, chưa có nội dung buổi, bài tập chấm trễ), `eligible`, mã hiện tại và mã mới, các đánh giá trong khoảng đó (sao, nhận xét có thể trống). Người đủ điều kiện xếp trước. Tìm ở server theo tên, SĐT, chữ số mã (`orIds` = tài khoản khớp email) | ADMIN |
| GET | `/tutors/{id}/up-rank` | Như trên cho một gia sư (`{candidate}`; `null` khi chưa được nhận hoặc đã `TT`): mục "Điều kiện lên cấp" ở "Xem thông tin" | ADMIN |
| POST | `/tutors/{id}/up-rank` | "Duyệt Up Rank": chỉ khi đủ điều kiện ngay lúc đó (409 `NOT_ELIGIBLE`), rồi như `rank-up` với lý do "Duyệt Up Rank" (lên một cấp, chỉ đổi tiền tố mã, `TutorRankChanged` với đơn giá mới từ tháng sau). Cấp đã đổi trong lúc đó → 409 `RANK_CHANGED` (hai Admin duyệt cùng lúc chỉ lên một cấp) | ADMIN |
| POST | `/tutors/{id}/review` | `VERIFY`, `NEEDS_CHANGES`, `REJECT`, `SUSPEND`, `REINSTATE`, kèm quyết định từng minh chứng và môn; không ai duyệt hồ sơ của chính mình. Với **ứng viên** (chưa được nhận), `VERIFY` = **nhận** và `REJECT` = **từ chối**: chỉ Admin (Giáo vụ 403); `VERIFY` cần tuyển dụng ở `INVITED` với phỏng vấn và dạy thử đều Đạt, không thì 409 `RECRUITMENT_NOT_DONE`; phát `TutorRecruitmentChanged` `HIRED` (kèm mã) hoặc `REJECTED` (kèm lý do) để identity-service gửi email. Nhận gia sư (docs/11 §2, §4): cấp độ `C`, mã `GS.C.<YY><XXX>` (YY = năm nay, XXX ngẫu nhiên trong số còn trống của năm, UNIQUE, thử lại khi trùng; hết 1000 mã → 409 `TUTOR_CODES_EXHAUSTED`) | ADMIN, STAFF |

**Trạng thái:** `DRAFT → SUBMITTED → VERIFIED | NEEDS_CHANGES | REJECTED`; `VERIFIED ↔ SUSPENDED`. Hồ sơ `SUBMITTED`, `REJECTED`, `SUSPENDED` không sửa được. Bảng `reviews` chỉ được thêm. **Tuyển dụng** (`recruitments`, docs/11 §4): `APPLIED → CV_PASSED → INVITED → HIRED | REJECTED`, máy trạng thái là `recruitmentRefusal` trong `@tms/contracts`; các bước chỉ làm được khi hồ sơ `SUBMITTED`. Migration coi gia sư đã từng `VERIFIED` là `HIRED`, hồ sơ `SUBMITTED` / `NEEDS_CHANGES` là `APPLIED`.

**File:** port `FileStorage`; bản `RtdbFileStorage` chia phần 512 KB, mã hóa AES-256-GCM (`FILE_DATA_KEY`) trước khi ghi `/blobs/<2 ký tự đầu id>/<id>/<n>`. Mỗi file ghi `location`; đọc luôn ở đúng nơi đã ghi, nên thêm nơi lưu mới không phải chuyển file cũ. Phần này nằm trong package dùng chung `@tms/files` (`FileStorage`, `RtdbFileStorage`, `FileStore`), academic-service dùng chung; metadata file vẫn ở bảng `stored_files` của từng service. Tổng dung lượng của tutor-service giới hạn bởi `FILE_QUOTA_BYTES` (mặc định 200 MB, trước P5 là 700 MB; academic-service 500 MB, cộng lại 700 MB). Lúc khởi động, mỗi service ghi log lỗi nếu file đang có đã vượt hạn mức (khi đó mọi lần tải lên bị 507, phải nâng `FILE_QUOTA_BYTES`), cảnh báo từ 80 %. Âm thanh MPEG-4 chỉ nhận khi brand của `ftyp` là âm thanh (`M4A `...), video MP4 / MOV bị từ chối. Job mỗi giờ dọn file tải dở.

**Phát event:** `TutorStatusChanged`, `TutorContactChanged` (khi đổi tên hiển thị, số điện thoại hoặc tỉnh / thành; khi được nhận hoặc lên cấp, kèm `code`; docs/11 S1–S2), `TutorRankChanged` (docs/11 §1), `TutorRecruitmentChanged` (mỗi bước tuyển dụng và mỗi lần gửi lời mời, docs/11 §4), `TutorPenaltyApplied` (tiền phạt có hiệu lực, docs/11 §5). **Nhận event:** `SessionChanged` (`tutor_sessions`, cho lịch trống thực tế và thống kê; event cũ đến muộn không ghi đè; `session_checks` và tự phát hiện vi phạm `LATE_START`, `EARLY_END`, `PAID_LEAVE` / `LATE_CANCEL` cho buổi kết thúc trong 7 ngày gần nhất, mỗi buổi một lần theo `source_key`), `HomeworkGradingOverdue` (`HOMEWORK_UNGRADED`, docs/11 §5), `TutorRatingApproved` (`tutor_ratings`: đánh giá đã duyệt cho điểm trung bình và nhận xét công khai, docs/08 §5.2), `PriceListChanged` (`listed_prices`: thay cả bản sao bảng học phí niêm yết, trừ khi đã có bản mới hơn theo `listed_price_versions`, docs/10). **Gọi đồng bộ:** student-service `GET /internal/learners/free-slots` (chỉ khi tìm với `slotsOf`). **Biến môi trường:** `FIREBASE_DATABASE_URL`, `FIREBASE_DATABASE_EMULATOR_HOST` (emulator), `FILE_DATA_KEY`; thiếu thì không tải file lên được (503); `STUDENT_SERVICE_URL`; `CENTRE_ADDRESS` (địa điểm mặc định của email mời phỏng vấn, docs/11 §4). **Job mỗi giờ** (docs/11 §5): buổi `COMPLETED` quá 24 giờ chưa có nội dung buổi → `NOTES_MISSING`; vi phạm `AWAITING_EXPLANATION` quá 3 ngày → `AUTO_PENALIZED` và phát `TutorPenaltyApplied`.

---

## 10. Quy ước RabbitMQ

| Thành phần | Giá trị |
|---|---|
| Exchange | `tms.events` (topic, durable) |
| Routing key | `<aggregate>.<action>`, ví dụ `attendance.recorded`, `invoice.issued` |
| Queue | `<service>.<event>`, ví dụ `billing.attendance-recorded` |
| Dead letter | Exchange `tms.dlx` → queue `<service>.dlq` |
| Retry | Tối đa 3 lần, delay 5s → 30s → 2 phút |
| Ack | Ack thủ công, chỉ sau khi đã commit DB |
| Nhật ký | Exchange riêng `tms.audit` (topic) cho Access record, không lẫn với event nghiệp vụ |

## 11. Cấu trúc thư mục đề xuất

```
microservices_final/
├── backend/                     # mọi service NestJS
│   ├── api-gateway/
│   ├── identity-service/
│   │   ├── src/
│   │   │   ├── modules/         # auth, users, invitations
│   │   │   ├── outbox/          # outbox + relay
│   │   │   ├── messaging/       # publisher / consumer RabbitMQ
│   │   │   ├── app.setup.ts     # cấu hình dùng chung cho main.ts và test
│   │   │   └── main.ts
│   │   ├── test/
│   │   ├── Dockerfile           # build từ thư mục gốc repo
│   │   └── .env.example
│   ├── student-service/
│   ├── class-service/
│   ├── schedule-service/
│   ├── billing-service/
│   ├── audit-service/
│   ├── tutor-service/
│   └── academic-service/        # notification: chỉ làm nếu còn thời gian
├── frontend/                    # Next.js (App Router), cổng 5173, chỉ gọi API Gateway
├── packages/
│   ├── contracts/               # kiểu dữ liệu event và DTO dùng chung (versioned)
│   ├── common/                  # logger, auth guard, health check, outbox helper
│   └── files/                   # FileStorage, RtdbFileStorage, FileStore (tutor + academic)
├── infra/
│   ├── rabbitmq/definitions.json
│   ├── prometheus/prometheus.yml
│   └── grafana/                 # provisioning + dashboards/tms-api.json
├── docs/
├── pnpm-workspace.yaml          # workspace + catalog phiên bản dùng chung
├── docker-compose.yml
├── docker-compose.override.yml  # cấu hình riêng cho dev (hot reload)
└── .env.example
```
