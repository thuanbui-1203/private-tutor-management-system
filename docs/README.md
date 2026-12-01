# Tài liệu dự án – TimGiaSu (Tutor Management System, TMS)

Hệ thống quản lý **trung tâm gia sư** (một trung tâm, [ADR-0001](adr/0001-single-tenant-deployment.md)): khách tìm lớp và gia sư, gia đình gửi yêu cầu học và học thử, Giáo vụ ghép gia sư và vận hành lớp, gia sư dạy và được trả công theo giờ theo cấp độ, Admin tuyển dụng, xét vi phạm và duyệt lên cấp. Xây dựng theo kiến trúc microservice. Thuật ngữ chuẩn nằm ở [GLOSSARY.md](../GLOSSARY.md). Bản đang chạy: https://app.timgiasu.date ([docs/06](06-trien-khai-vps.md)).

## Mục lục

| # | Tài liệu | Nội dung |
|---|---|---|
| 1 | [01-nghiep-vu.md](01-nghiep-vu.md) | Tác nhân, phân quyền, module nghiệp vụ, quy tắc (BR-xx), luồng chính, danh mục event (§5), yêu cầu phi chức năng |
| 2 | [02-cac-service.md](02-cac-service.md) | Danh mục service, port, DB, API endpoint, ma trận quyền Admin / Giáo vụ, event phát / nhận, quy ước RabbitMQ |
| 3 | [03-cach-chay.md](03-cach-chay.md) | Yêu cầu môi trường, chạy bằng Docker Compose, biến môi trường, chạy riêng một service, kiểm thử, giám sát, xử lý sự cố |
| 4 | [04-tich-hop-ben-ngoai.md](04-tich-hop-ben-ngoai.md) | Email, thanh toán / VietQR, Zalo, SMS, push, lịch, lưu trữ, PDF, hóa đơn điện tử, AI, giám sát |
| 5 | [05-phan-cong-doc-tai-lieu.md](05-phan-cong-doc-tai-lieu.md) | Chia tài liệu cho 3 người đọc theo nhóm service |
| 6 | [06-trien-khai-vps.md](06-trien-khai-vps.md) | Triển khai lên VPS (Cloudflare Tunnel), nâng cấp, backup, nhật ký cấu hình |
| 7 | [07-gia-su-spec.md](07-gia-su-spec.md) | Phần gia sư: hồ sơ, minh chứng, lưu file trên RTDB, chi trả công (kỳ chi trả, QR) |
| 8 | [08-trung-tam-spec.md](08-trung-tam-spec.md) | Mô hình trung tâm: Giáo vụ, gia đình, tìm kiếm, yêu cầu học, học thử, lớp học trực tuyến, xin nghỉ, xác nhận buổi (P0–P8) |
| 9 | [09-huong-dan-demo.md](09-huong-dan-demo.md) | Tài khoản demo, chạy seed, kịch bản demo theo vai trò |
| 10 | [10-giao-dien.md](10-giao-dien.md) | Giao diện TimGiaSu, hệ thống thiết kế, sơ đồ trang theo vai trò |
| 11 | [11-rank-vi-pham-spec.md](11-rank-vi-pham-spec.md) | Cấp độ C / TC / TT và tiền công theo giờ, mã GS / HS, tuyển dụng, vi phạm, Duyệt Up Rank, nghiệp vụ học sinh ↔ phụ huynh (S1–S7) |
| – | [hoc-sinh-phu-huynh.md](hoc-sinh-phu-huynh.md) | Phân tích nghiệp vụ học sinh ↔ phụ huynh: quy tắc, vòng đời, luồng, test case (S6) |

## Quyết định kiến trúc (ADR)

| ADR | Quyết định |
|---|---|
| [0001](adr/0001-single-tenant-deployment.md) | Mỗi bản triển khai phục vụ một trung tâm (single-tenant) |
| [0002](adr/0002-immutable-invoices-with-adjustments.md) | Hóa đơn đã phát hành là bất biến; sửa sai bằng dòng điều chỉnh |
| [0003](adr/0003-postgresql-database-per-service.md) | PostgreSQL 18 trong Docker, mỗi service một database + login role |
| [0004](adr/0004-firebase-authentication.md) | Đăng nhập bằng Firebase Authentication; Identity giữ vai trò, lời mời |
| [0005](adr/0005-audit-log.md) | Nhật ký kiểm toán: Access record ở gateway, Change record trong từng service |
| [0006](adr/0006-bank-details-with-consent.md) | Tài khoản ngân hàng lưu khi có đồng ý, mã hóa, chỉ để nhận lương / hoàn tiền |
| [0010](adr/0010-centre-model.md) | Mô hình trung tâm: vai trò Giáo vụ, học sinh thuộc trung tâm |

## Sơ đồ (PlantUML)

Mọi sơ đồ dùng nhãn tiếng Việt, gọi người dạy là "gia sư", và vẽ đúng code trên `main` sau S1–S6. Một file `.puml` có thể chứa nhiều sơ đồ (mỗi khối `@startuml <tên>` ra một ảnh `out/<tên>.png`).

| File | Ảnh trong `out/` | Nội dung |
|---|---|---|
| [01-usecase.puml](diagrams/01-usecase.puml) | `01-usecase`, `01-usecase-gia-su`, `01-usecase-trung-tam` | Use-case: khách và gia đình; gia sư (ứng viên, đã nhận); Giáo vụ, Admin, job định kỳ |
| [02-architecture.puml](diagrams/02-architecture.puml) | `02-architecture` | Kiến trúc: web, gateway, 8 business service + database riêng, hạ tầng dùng chung |
| [03-erd.puml](diagrams/03-erd.puml) | `03-erd`, `03-erd-identity-student`, `03-erd-class`, `03-erd-schedule`, `03-erd-academic`, `03-erd-billing`, `03-erd-tutor` | ERD: tổng quan mọi database, rồi cột chính và khóa ngoại của từng service |
| [04-activity-attendance-billing.puml](diagrams/04-activity-attendance-billing.puml) | `04-activity-attendance-billing` | Activity: một buổi học (Vào lớp / Bắt đầu / Kết thúc, điểm danh, nội dung buổi, xác nhận) → học phí và tiền công |
| [05-activity-schedule.puml](diagrams/05-activity-schedule.puml) | `05-activity-schedule` | Activity: lịch lặp, sinh buổi, hủy buổi (nghỉ có xin phép / hủy muộn), dạy bù |
| [06-sequence-login.puml](diagrams/06-sequence-login.puml) | `06-sequence-login` | Sequence: đăng nhập Firebase, đăng ký vai trò, gọi API có xác thực, vô hiệu hóa |
| [07-sequence-enrollment-saga.puml](diagrams/07-sequence-enrollment-saga.puml) | `07-sequence-enrollment-saga` | Sequence: ghi danh (Saga), chặn người thanh toán, đơn giá riêng, thanh toán, quá hạn |
| [08-sequence-attendance-billing.puml](diagrams/08-sequence-attendance-billing.puml) | `08-sequence-attendance-billing` | Sequence: Outbox + consumer idempotent; billing (học phí, tiền công theo giờ) và tutor-service (tự phát hiện vi phạm) |
| [09-state-lifecycle.puml](diagrams/09-state-lifecycle.puml) | `09-state-student`, `-parent`, `-enrollment`, `-session`, `-invoice`, `-tutor`, `-violation`, `-learning-request`, `-payroll`, `-service-runtime` | State: học sinh, Duyệt phụ huynh, ghi danh, buổi học, hóa đơn, hồ sơ gia sư + tuyển dụng, vi phạm, yêu cầu học, kỳ chi trả, runtime service |
| [10-activity-tuyen-dung.puml](diagrams/10-activity-tuyen-dung.puml) | `10-activity-tuyen-dung` | Activity: tuyển dụng (CV, email mời phỏng vấn + dạy thử, hai kết quả, nhận / từ chối, mã GS) |
| [11-activity-vi-pham.puml](diagrams/11-activity-vi-pham.puml) | `11-activity-vi-pham` | Activity: vi phạm (tự phát hiện, ghi tay, giải trình, trừ lương tháng đó, cho thôi việc và chuyển lớp) |
| [12-activity-len-rank.puml](diagrams/12-activity-len-rank.puml) | `12-activity-len-rank` | Activity: Duyệt Up Rank (bốn điều kiện, lên một cấp, đơn giá mới từ tháng sau) |
| [13-activity-tra-cong.puml](diagrams/13-activity-tra-cong.puml) | `13-activity-tra-cong` | Activity: tiền công theo giờ, trang trả công theo lớp (doanh thu, phần của trung tâm), kỳ chi trả |
| [14-activity-gia-dinh.puml](diagrams/14-activity-gia-dinh.puml) | `14-activity-gia-dinh` | Activity: đăng ký học sinh, liên kết gia đình bằng mã, Duyệt phụ huynh, người thanh toán |

**Mũi tên thẳng:** sơ đồ activity và sequence luôn vẽ mũi tên thẳng. Use-case, kiến trúc, ERD và state dùng bố cục `smetana` (máy không có Graphviz); smetana không hỗ trợ `skinparam linetype ortho` nên mọi file đặt `skinparam linetype polyline` và được bố cục để ít đường nối (mỗi tác nhân tối đa 5 use case, kiến trúc nối theo nhóm, ERD tách theo service). Nếu máy có Graphviz, bỏ dòng `!pragma layout smetana` và đổi sang `skinparam linetype ortho` để có mũi tên vuông góc.

Lệnh render lại (chạy ở thư mục gốc repo; `PLANTUML_LIMIT_SIZE` để ảnh rộng hơn 4096px không bị cắt):

```bash
java -DPLANTUML_LIMIT_SIZE=16384 -jar ~/.vscode/extensions/jebbs.plantuml-2.18.1/plantuml.jar -charset UTF-8 -tpng -o out docs/diagrams/*.puml
```

## Tóm tắt kiến trúc

- **Service:** API Gateway + 8 business service: identity, student, class, schedule (lịch và điểm danh), academic (lớp học trực tuyến), billing (học phí và tiền công), audit (nhật ký), tutor (hồ sơ gia sư, tuyển dụng, cấp độ, vi phạm). notification-service chỉ mô tả, chưa làm (BR-SYS-03).
- **Mã nguồn:** pnpm monorepo. `backend/` chứa các service NestJS 11, `frontend/` là ứng dụng Next.js 16 "TimGiaSu" (cổng 5173, chỉ gọi API Gateway), `packages/` chứa contract (`@tms/contracts`: event, enum, hàm nghiệp vụ thuần như bảng phạt và điều kiện lên cấp), mã dùng chung (`@tms/common`) và lưu file (`@tms/files`).
- **Database per service:** PostgreSQL 18 trong Docker, mỗi service một database + login role, truy cập qua Prisma 7 ([ADR-0003](adr/0003-postgresql-database-per-service.md)); file lưu mã hóa trên Firebase Realtime Database.
- **Đăng nhập:** Firebase Authentication (Google hoặc email + mật khẩu đã xác minh, gói Spark); gateway xác thực Firebase ID token ([ADR-0004](adr/0004-firebase-authentication.md)).
- **Giao tiếp:** REST cho truy vấn đồng bộ; **RabbitMQ** cho event, có Outbox pattern và idempotent consumer.
- **Triển khai:** Docker Compose; giám sát bằng Prometheus / Grafana.

## Lệnh thường dùng (thư mục gốc)

```bash
pnpm install          # cài toàn bộ workspace
pnpm build            # build mọi service và frontend
pnpm test             # chạy test mọi package
pnpm lint             # ESLint backend + frontend
pnpm format:check     # kiểm tra Prettier
pnpm migrate:all      # chạy migration Prisma của mọi service
pnpm seed:demo        # dữ liệu mẫu (docs/09)
```

## Lịch sử xây dựng

- Bản đầu (issue #1–#23): gateway và 5 service MVP, chia cho 4 agent; nhật ký ở [agents/build-log.md](agents/build-log.md).
- Audit và đồng ý lưu tài khoản ngân hàng (#51), phần gia sư ([docs/07](07-gia-su-spec.md)), mô hình trung tâm P0–P8 ([docs/08](08-trung-tam-spec.md)), giao diện TimGiaSu ([docs/10](10-giao-dien.md)).
- Cấp độ, mã định danh, tuyển dụng, vi phạm, Duyệt Up Rank, học sinh ↔ phụ huynh: S1–S6, tài liệu và sơ đồ hệ thống mới: S7 ([docs/11](11-rank-vi-pham-spec.md)).
