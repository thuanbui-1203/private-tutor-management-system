# 03. Hướng dẫn cài đặt và chạy

> Cách chạy hệ thống (NestJS + Next.js + Docker Compose) như đang có trong repo: [`docker-compose.yml`](../docker-compose.yml), [`.env.example`](../.env.example), [`infra/`](../infra/). Những phần **chưa làm** được ghi rõ kèm số issue (ví dụ seed ở #6, test end-to-end ở #21).

## 1. Yêu cầu môi trường

| Công cụ | Phiên bản | Ghi chú |
|---|---|---|
| Docker Desktop | ≥ 4.30 | Trên Windows bật WSL 2 backend; cấp ≥ 6 GB RAM cho Docker |
| Node.js | 24 LTS (≥ 24.9) | Cần trên máy để chạy migration, test và service ngoài Docker. Test của Identity cần ≥ 24.9 vì `firebase-admin` dùng thư viện chỉ có bản ESM |
| pnpm | 9.15.x | `npm i -g pnpm@9` (monorepo dùng pnpm workspace; phiên bản ghi trong `package.json` > `packageManager`) |
| Git | bất kỳ | |
| Firebase CLI | ≥ 15 | `npm i -g firebase-tools`; chạy Firebase Auth Emulator khi phát triển và test |
| Java | 21+ | Cần cho Firebase Emulator; cũng dùng để render sơ đồ PlantUML trong `docs/diagrams` |

Kiểm tra nhanh:

```bash
docker --version && docker compose version
node -v && pnpm -v
```

## 2. Chạy hệ thống bằng Docker Compose

Cấu hình nằm ở [`docker-compose.yml`](../docker-compose.yml) (bản giống production) và [`docker-compose.override.yml`](../docker-compose.override.yml) (tự áp dụng khi phát triển).

```bash
# 1. Lấy mã nguồn và cài workspace
git clone <repo-url> microservices_final
cd microservices_final
pnpm install

# 2. Firebase (chỉ làm một lần, không commit hai file này):
#    - service account key: Firebase console > Project settings > Service accounts
#      > Generate new private key, lưu thành infra/keys/firebase-service-account.json
#    - frontend/.env.local: cấu hình Web app (xem mục 3)

# 3. Tạo các file .env từ file mẫu (không ghi đè file đã có).
#    Lệnh này cũng chép NEXT_PUBLIC_* từ frontend/.env.local sang .env.
#    Lưu ý: dùng `pnpm setup:env`, KHÔNG dùng `pnpm setup` (lệnh có sẵn của pnpm, sẽ sửa PATH).
pnpm setup:env

# 4. Build và khởi động (chế độ phát triển: backend hot reload trong Docker).
#    Dùng `pnpm compose` (bọc `docker compose`) mỗi khi có build: xem ghi chú bên dưới.
pnpm compose up -d --build
docker compose ps          # chờ mọi container "healthy"

# 5. Frontend chạy trên máy host khi phát triển (Fast Refresh nhanh, xem bên dưới)
pnpm --filter @tms/frontend dev

# 6. Migration (chạy từ máy host, PostgreSQL trong Docker mở cổng 5432) và dữ liệu mẫu
pnpm migrate:all
pnpm emulators            # terminal riêng: Firebase Auth Emulator, project offline demo-tms
pnpm seed                  # SEED_ADMIN_EMAIL=<địa chỉ Google của bạn>: người đó thành Admin (không tạo tài khoản mẫu nào)
pnpm seed:demo             # tài khoản + dữ liệu demo: Giáo vụ, 5 gia sư, 9 học sinh, 6 phụ huynh (khoảng 3 phút)
```

**Hai chế độ chạy:**

| Lệnh | Backend | Frontend | Dùng khi |
|---|---|---|---|
| `docker compose up -d` | Chạy từ stage `build` của Dockerfile, `src/` gắn từ máy host, tự reload khi sửa code (khoảng 5–10 giây) | Không chạy trong Docker; chạy `pnpm --filter @tms/frontend dev` trên máy host | Phát triển hằng ngày |
| `pnpm compose -f docker-compose.yml up -d --build` | Image production | Image production (cổng 5173) | Kiểm tra bản build, demo, chấm bài |
| `pnpm dev:host --seed` ([scripts/dev-host.mjs](../scripts/dev-host.mjs)) | Chạy bằng Node trên máy, từ `dist/`; hạ tầng trong compose project riêng `tms-local` (dữ liệu riêng, không đụng project `tms`); emulator Auth + Realtime Database cũng chạy trên máy | `next dev` cổng 5173, đăng nhập qua emulator | Bấm thử cả app mà không build image (nhẹ hơn nhiều). `--seed` chạy `seed:demo`; Ctrl+C dừng và lưu dữ liệu emulator vào `.emulator-data/` (emulator đã chạy sẵn bằng `pnpm emulators` thì dùng luôn, không khởi động lại, không lưu); `docker compose -p tms-local down -v` xóa dữ liệu |

**Vì sao `pnpm compose` thay cho `docker compose` khi build:** Docker Compose v5 build qua Bake, và trên Windows Bake dừng mọi lần build với lỗi `additional privileges requested: pass "--allow=fs.read=..."`. Lệnh `pnpm compose <tham số>` chạy `docker compose <tham số>` với `COMPOSE_BAKE=false` (builder cổ điển). Biến này chỉ có tác dụng khi đặt trong môi trường shell, không có tác dụng khi ghi trong `.env`. Các lệnh không build (`ps`, `logs`, `down`...) dùng `docker compose` bình thường.

Frontend chạy trên host khi phát triển vì Next.js khuyến nghị như vậy: trên Windows / macOS, Turbopack trong container không nhận được thay đổi file đi qua lớp chia sẻ file của Docker Desktop, còn cách polling thì chậm và tốn CPU. Backend dùng polling (`TSC_WATCHFILE`) nên reload được trong Docker.

Sau khi chạy xong:

| Địa chỉ | Nội dung |
|---|---|
| http://localhost:5173 | Frontend |
| http://localhost:8080/api | API Gateway |
| http://localhost:8080/docs, http://localhost:3001/docs … 3006/docs | Swagger của gateway và từng service |
| http://localhost:15672 | RabbitMQ Management (`tms` / `tms_dev`; không có user `guest`) |
| http://localhost:8025 | Mailpit – xem các email hệ thống đã gửi |
| `localhost:5432` | PostgreSQL: mỗi service một database và một login role (xem mục 4) |
| http://localhost:3000 | Grafana (`admin` / `admin`), mở sẵn dashboard **TMS – Luồng API** (xem mục 8) |
| http://localhost:9090 | Prometheus (Status > Targets để xem service nào scrape được) |

**Tài khoản mẫu.** `pnpm seed` chỉ đánh dấu Admin cho địa chỉ trong `SEED_ADMIN_EMAIL` (địa chỉ Google của bạn, không có tài khoản mẫu `admin@tms.local` nào); `pnpm seed:demo` ([`scripts/seed-demo.mjs`](../scripts/seed-demo.mjs)) tạo bộ dữ liệu demo qua API Gateway đúng như người dùng thật, gồm hai phần. **Phần 1** (giáo viên đầu tiên): giáo viên tự đăng ký, được xác minh, mở lớp và lịch học hằng tuần (từ ngày mai); phụ huynh tự đăng ký và thêm hồ sơ con, học sinh có email tự đăng ký rồi liên kết với phụ huynh bằng mã gia đình; Giáo vụ ghi danh và ghi nhận thanh toán (không dùng link mời nên chạy được cả trên production). **Phần 2** (mô hình trung tâm, [docs/08 P7](08-trung-tam-spec.md)): Admin cấp vai trò Giáo vụ; hai gia sư được xác minh, một hồ sơ chờ duyệt; Linh (15 tuổi) tự đăng ký, mẹ liên kết bằng mã gia đình rồi gửi phiếu yêu cầu học kèm khảo sát đầu vào; Giáo vụ đề xuất 2 gia sư, gia đình chọn cô Hạnh, Admin đặt đơn giá công, Giáo vụ xếp học thử; cô Hạnh dạy buổi học thử, ghi đánh giá đầu vào, gia đình chấm phù hợp; Giáo vụ ghi danh Linh vào lớp chính thức và thu học phí; cô Hạnh mở link phòng học, đăng tài liệu, giao bài, Linh nộp, cô chấm 8,5; Linh xin nghỉ một buổi, mẹ đồng ý; An (20 tuổi) học thầy Dũng một buổi, xác nhận buổi và đánh giá thầy 5 sao (chờ Giáo vụ duyệt), và gửi một yêu cầu học Tiếng Anh đang chờ ghép. Buổi học thử và buổi của An được hẹn 1–2 phút sau lúc chạy, seed chờ tới giờ rồi mới điểm danh (API chỉ xếp buổi ở tương lai), nên cả lần chạy mất khoảng 3 phút; chạy gần nửa đêm thì seed chờ sang ngày mới. Cần stack đang chạy. Chạy lại không tạo trùng: phần nào có tài khoản đầu tiên (`gv.minh@tms.demo`, `gv.hanh@tms.demo`) đã có trong Identity thì bỏ qua phần đó (emulator khởi động trống mà database còn dữ liệu thì seed đăng ký lại mọi tài khoản của phần đó để lấy lại vai trò và dữ liệu); một lần chạy dừng giữa chừng để lại phần đó dở dang, muốn tạo lại thì xóa dữ liệu stack. Test e2e `seed-demo.e2e.spec.ts` chạy seed hai lần trên stack mới, rồi chạy chế độ mật khẩu `--password`. **Seed lên VPS** (project Firebase thật, tài khoản email + mật khẩu, `--real`), mật khẩu ở đâu và kịch bản demo từng vai trò: [docs/09](09-huong-dan-demo.md).

| Vai trò | Email | Đăng nhập | Dùng để demo |
|---|---|---|---|
| ADMIN | địa chỉ trong `SEED_ADMIN_EMAIL` / `ADMIN_EMAILS` (của bạn, seed không tạo) | Google | Bảng điều khiển trung tâm (`/admin/overview`), quản lý người dùng, cấp vai trò Giáo vụ, đơn giá công, chi trả |
| STAFF | giaovu@tms.demo | Google (emulator) | Giáo vụ: bảng điều khiển (`/staff`) có 1 yêu cầu chờ ghép (An, Tiếng Anh), 1 hồ sơ gia sư chờ duyệt (cô Ngọc), 1 đánh giá chờ duyệt; hàng đợi yêu cầu học, phản ánh, hóa đơn, ghi nhận thanh toán |
| TUTOR | gv.minh@tms.demo | Google (emulator) | Thầy Minh (Toán): lớp **Toán 9 – Ôn thi vào 10** (nhóm, 1.200.000 ₫/tháng, T3 + T6 18:00) và **Toán 7 – Kèm 1-1** (250.000 ₫/buổi, T4 17:30); 4 học sinh |
| TUTOR | gv.lan@tms.demo | Google (emulator) | Cô Lan (Tiếng Anh): **IELTS Foundation** (nhóm, 1.500.000 ₫/tháng, T3 + T5 19:00) và **Tiếng Anh 6 – Nhóm nhỏ** (200.000 ₫/buổi, CN 09:00); 3 học sinh |
| PARENT | ph.hoa@tms.demo | Google (emulator) | Phụ huynh có **2 con**: Nguyễn Minh Khoa (Toán 9, đã đóng đủ) và Nguyễn Thu Hà (Toán 7, theo buổi) |
| PARENT | ph.nam@tms.demo | Google (emulator) | Con Trần Gia Bảo (Toán 9): **chưa thanh toán**, ghi danh đang `AWAITING_PAYMENT`, có VietQR. Sau 7 ngày không trả sẽ tự rút khỏi lớp |
| PARENT | ph.tuan@tms.demo | Google (emulator) | Con Lê Hoàng Phúc (Toán 9): **đã trả một phần** (600.000 / 1.200.000 ₫) |
| PARENT | ph.thao@tms.demo | Google (emulator) | Con Võ Đức Huy: học 2 lớp của cô Lan (Tiếng Anh 6 theo buổi + IELTS đã đóng đủ) |
| PARENT | ph.mai@tms.demo | Google (emulator) | Con Đặng Bảo Ngọc (Tiếng Anh 6, theo buổi) |
| STUDENT | hs.khoa@tms.demo | Google (emulator) | Nguyễn Minh Khoa (lớp 9, có phụ huynh): xem lịch học, chuyên cần |
| STUDENT | hs.quynhanh@tms.demo | Google (emulator) | Phạm Quỳnh Anh (lớp 12, **tự thanh toán**, không có phụ huynh): IELTS đã đóng đủ |
| TUTOR | gv.hanh@tms.demo | Google (emulator) | Cô Phạm Thu Hạnh (Toán, đã xác minh): được gia đình Linh chọn, dạy buổi học thử và ghi đánh giá đầu vào; lớp **Toán 9 – Nhóm nhỏ ôn thi vào 10** (1.000.000 ₫/tháng, T3 + T6 19:00) có link phòng học, tài liệu, bài tập đã chấm |
| TUTOR | gv.dung@tms.demo | Google (emulator) | Thầy Lê Quốc Dũng (Toán, đã xác minh): lớp **Toán 12 – Luyện thi THPT** (300.000 ₫/buổi, CN 08:00); buổi hôm chạy seed đã điểm danh, có tóm tắt, An đã xác nhận |
| TUTOR | gv.ngoc@tms.demo | Google (emulator) | Cô Ngô Bích Ngọc (Tiếng Anh): hồ sơ **đã gửi, chờ duyệt** |
| STUDENT | hs.linh@tms.demo | Google (emulator) | Đỗ Khánh Linh (15 tuổi, **tự đăng ký**): theo dõi yêu cầu học (đã ghi danh), bài tập đã chấm, tiến trình, đơn xin nghỉ đã được mẹ đồng ý |
| PARENT | ph.trang@tms.demo | Google (emulator) | Đỗ Thu Trang, phụ huynh chính của Linh (**liên kết bằng mã**): yêu cầu học, học phí đã đóng, xác nhận buổi học thử còn chờ |
| STUDENT | hs.an@tms.demo | Google (emulator) | Trần Bảo An (20 tuổi, tự đăng ký, tự thanh toán): đã xác nhận buổi và đánh giá thầy Dũng; yêu cầu học Tiếng Anh đang chờ ghép |

Các học sinh Thu Hà, Gia Bảo, Hoàng Phúc, Đức Huy, Bảo Ngọc không có tài khoản riêng (đăng nhập bằng tài khoản phụ huynh). `pnpm seed:demo` (không tham số) **chỉ chạy với emulator**; nó xác minh các giáo viên mẫu, cấp vai trò Giáo vụ và đặt đơn giá công bằng một Admin giả lập `reviewer@tms.demo`, vì lớp của giáo viên chưa xác minh không nhận học sinh (BR-TU-01); đổi gateway bằng `DEMO_GATEWAY`. Với `--real` (VPS) tài khoản `reviewer@tms.demo` bị vô hiệu hóa lại ở cuối lần chạy ([docs/09](09-huong-dan-demo.md)).

> **Đăng nhập.** Mọi vai trò đăng nhập bằng Google, hoặc bằng email + mật khẩu sau khi đã mở liên kết xác minh Firebase gửi ([ADR-0004](adr/0004-firebase-authentication.md)). Với emulator, thư xác minh không được gửi đi; muốn bỏ qua bước này thì dùng nút Google giả lập.
>
> - **Với emulator** (nên dùng khi phát triển): chạy `pnpm emulators` (Auth cổng 9099, Realtime Database cổng 9002, dữ liệu giữ trong `.emulator-data/`). Đặt `FIREBASE_AUTH_EMULATOR_HOST=host.docker.internal:9099` và `FIREBASE_PROJECT_ID=demo-tms` trong `.env`; `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` và `NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-tms` trong `frontend/.env.local`. Trang đăng nhập cho nhập email muốn đóng vai. Container trong Docker chỉ gọi được emulator nếu nó nghe ngoài `127.0.0.1`; cách chắc chắn là chạy service bằng Node trên máy.
> - **Với project thật**: nút Google mở cửa sổ chọn tài khoản.
> - **Admin**: đặt `ADMIN_EMAILS` (địa chỉ Google, cách nhau dấu phẩy) trong `.env`, hoặc chạy `SEED_ADMIN_EMAIL=... pnpm seed`. Người đó thành Admin ở lần đăng nhập đầu.
>
> Test tích hợp của Identity và gateway luôn dùng emulator. `pnpm test:e2e:host` chạy toàn bộ e2e mà không build image.

## 3. Biến môi trường

| File | Dùng cho | Tạo từ |
|---|---|---|
| `.env` (thư mục gốc) | `docker compose`: hạ tầng, URL database từng service (host `postgres`), Firebase, build arg của frontend | [`.env.example`](../.env.example) |
| `backend/<service>/.env` | Chạy service hoặc migration trên máy host (`DATABASE_URL` trỏ `localhost:5432`) | `backend/<service>/.env.example` |
| `frontend/.env.local` | Frontend: `NEXT_PUBLIC_API_URL` và `NEXT_PUBLIC_FIREBASE_*` lấy từ cấu hình Web app trong Firebase console | Tự tạo |

`pnpm setup:env` tạo hai loại file đầu từ file mẫu, không bao giờ ghi đè, và sinh `BANK_DATA_KEY` (khóa mã hóa số tài khoản ngân hàng, [ADR-0006](adr/0006-bank-details-with-consent.md)) nếu còn trống. Giữ bí mật khóa này và không đổi sau khi đã có tài khoản được lưu, vì đổi khóa thì không giải mã được nữa. Các giá trị `NEXT_PUBLIC_*` là công khai theo thiết kế của Firebase; service account key thì tuyệt đối không commit và không dán vào chat.

> Không commit `.env`, `backend/*/.env`, `frontend/.env.local` và thư mục `infra/keys/`. Các mục này đã có trong `.gitignore`, và `.dockerignore` loại mọi file `.env*` khỏi Docker build.

## 4. Hạ tầng trong `docker-compose.yml`

| Thành phần | Image | Ghi chú |
|---|---|---|
| PostgreSQL | `postgres:18-alpine` | [`infra/postgres/init.sql`](../infra/postgres/init.sql) tạo database + login role cho từng service ở lần khởi động đầu tiên; mỗi role chỉ kết nối được database của mình (`REVOKE CONNECT ... FROM PUBLIC`), kể cả database `postgres` mặc định ([ADR-0003](adr/0003-postgresql-database-per-service.md)). Role có `CREATEDB` để `prisma migrate dev` tạo shadow database. Volume gắn vào `/var/lib/postgresql` (PostgreSQL 18 lưu dữ liệu ở `/var/lib/postgresql/18/docker`). |
| RabbitMQ | `rabbitmq:4.2-management-alpine` | [`infra/rabbitmq/definitions.json`](../infra/rabbitmq/definitions.json) tạo exchange `tms.events`, `tms.dlx` (topic, durable) và user `tms`. Khi nạp definitions lúc khởi động, RabbitMQ không tạo user `guest` (vốn cũng chỉ đăng nhập được từ localhost). |
| Redis | `redis:7.4-alpine` | Rate limit của gateway; sau này thêm cache và hàng đợi hẹn giờ BullMQ (xem `docs/02` §1) |
| Mailpit | `axllent/mailpit:v1.27` | Hộp thư giả: SMTP 1025, giao diện 8025 |

Ứng dụng:

- Mỗi container chỉ nhận đúng biến môi trường nó cần (không dùng `env_file`): biến chung (`NODE_ENV`, `LOG_LEVEL`, `TZ`, `RABBITMQ_URL`), `PORT`, `DATABASE_URL` của riêng nó, và cấu hình Firebase cho gateway / identity-service. Nhờ vậy không container nào giữ mật khẩu database của service khác hay mật khẩu superuser PostgreSQL ([ADR-0003](adr/0003-postgresql-database-per-service.md)).

- Mọi Dockerfile build từ **thư mục gốc repo** (`build: { context: ., dockerfile: backend/<service>/Dockerfile }`) vì cần pnpm workspace và lockfile.
- Chỉ `api-gateway` và `identity-service` được gắn `infra/keys/` (Firebase service account key, [ADR-0004](adr/0004-firebase-authentication.md)).
- Mỗi service nhận `DATABASE_URL` riêng từ `.env` (`IDENTITY_DB_URL`, `STUDENT_DB_URL`...).
- Health check gọi `/health/ready` (từ `@tms/common`): service có database báo sẵn sàng khi kết nối được database của mình **và** RabbitMQ; service phụ thuộc chỉ khởi động khi phía kia đã healthy. Health check của PostgreSQL đi qua TCP (`pg_isready -h 127.0.0.1`), nên chỉ báo sẵn sàng sau khi `init.sql` đã chạy xong.
- Ở chế độ phát triển, service có database gắn cả thư mục `prisma/` và sinh lại Prisma client mỗi lần container khởi động. Sau khi đổi Prisma schema: chạy migration (`pnpm migrate:dev` trong thư mục service), rồi `docker compose restart <service>`.
- `notification-service` chưa có trong compose (BR-SYS-03). `academic-service` (cổng 3005) có từ docs/08 P5.

## 5. Chạy một service ngoài Docker (để phát triển / debug)

Hạ tầng vẫn chạy trong Docker, chỉ service đang sửa chạy trên máy:

```bash
# Chỉ bật hạ tầng (và tắt container của service sắp chạy trên host, nếu đang chạy)
docker compose up -d postgres rabbitmq redis mailpit
pnpm emulators                          # nếu service cần Firebase Auth (thư mục gốc)

# Chạy service cần sửa (đọc backend/billing-service/.env do `pnpm setup:env` tạo)
cd backend/billing-service
pnpm migrate:dev
pnpm dev                      # http://localhost:3006/docs
```

Nếu muốn các service khác (vẫn chạy trong Docker) gọi được service đang chạy trên máy, đặt URL nội bộ thành `http://host.docker.internal:3006`.

## 6. Kiểm thử

| Loại | Lệnh | Phạm vi | Trạng thái |
|---|---|---|---|
| Unit / smoke test | `pnpm test` (thư mục gốc chạy mọi package; hoặc trong từng service) | Logic thuần: lịch Việt Nam, contract, gateway | Đã có |
| Integration | `pnpm test:int` (cần `docker compose up -d postgres rabbitmq` và `pnpm emulators`) | PostgreSQL và RabbitMQ thật, mỗi lần chạy một database riêng ([ADR-0003](adr/0003-postgresql-database-per-service.md)); đăng nhập qua Firebase Auth Emulator, không dùng project thật | Đã có cho mọi service backend |
| Giao diện (trình duyệt) | `pnpm --filter @tms/frontend test:e2e` (cần `pnpm emulators`; lần đầu `pnpm --filter @tms/frontend exec playwright install chromium`) | Playwright điều khiển frontend thật; mọi lời gọi `/api/*` được stub trong từng test, đăng nhập qua Auth Emulator (project `demo-tms`), không cần backend. Test tự chạy `next dev` ở cổng 5174 (thư mục build `.next-e2e`) | Đã có (#23) |
| Contract test | nằm trong `pnpm test` | Kiểm tra schema event trong `packages/contracts` và so khớp với bảng event trong `docs/01` | Đã có (#3) |
| End-to-end | `pnpm test:e2e` (thư mục gốc; cần Docker và `.env`). `--keep` giữ stack để xem lại, `pnpm test:e2e:down` xóa | Chạy cả hệ thống thật qua API Gateway trong một compose project riêng `tms-e2e` (xem bên dưới). 6 kịch bản của #21: ghi danh lớp theo tháng → hóa đơn ghi danh + danh sách lớp; thanh toán → `ACTIVE`; quá 7 ngày chưa trả → `WITHDRAWN (UNPAID)`; điểm danh, chốt tháng, sửa → dòng điều chỉnh tháng sau; dời buổi được đếm một lần; student-service ngừng → `202 PENDING` rồi tự hoàn tất | Đã có (#21) |
| Kiểm tra mã | `pnpm lint`, `pnpm format:check`, `pnpm build` | ESLint (backend + frontend), Prettier, build toàn bộ | Đã có |

**Stack end-to-end (`pnpm test:e2e`, [scripts/e2e.mjs](../scripts/e2e.mjs)):**

- Compose project riêng `tms-e2e` = `docker-compose.yml` + [`docker-compose.e2e.yml`](../docker-compose.e2e.yml): database, broker và volume riêng, không đụng dữ liệu dev; image production (không nạp file override hot reload). Mỗi lần chạy bắt đầu từ trạng thái trống và xóa stack khi xong (trừ khi `--keep`).
- Đăng nhập: container Firebase Auth Emulator (project `demo-tms`, [infra/firebase-emulator](../infra/firebase-emulator)) nghe trên `0.0.0.0` *bên trong* mạng compose; các service dùng `firebase-emulator:9099`. Không dùng project Firebase thật.
- Cổng host chuyển sang 2xxxx và chỉ mở trên `127.0.0.1` (gateway `28080`, emulator `29099`, postgres `25432`...), nên chạy song song được với stack dev và không lộ ra mạng LAN.
- Script tự chạy migration Prisma của từng service vào database e2e, rồi bật service và chờ healthy.
- Test ([tests/e2e](../tests/e2e)) gọi mọi nghiệp vụ qua API Gateway với ID token thật từ emulator. Riêng việc "tua thời gian" dùng endpoint chỉ dành cho test `/internal/test/*` (chỉ bật khi `E2E_HOOKS=true`, gateway không bao giờ chuyển `/internal/**`): chạy job hết hạn ghi danh / đối soát `PENDING` của class-service, chốt tháng của billing, tạo buổi học ở thời điểm bất kỳ của schedule.

**Kịch bản kiểm tra thủ công nhanh:**
1. Đăng nhập `tutor@tms.local` trên frontend (http://localhost:5173, qua Firebase Auth), tạo học sinh, ghi danh vào lớp học phí `PER_SESSION`.
2. Tạo lịch có một buổi hôm nay rồi điểm danh `PRESENT`.
3. Mở RabbitMQ UI và kiểm tra queue `billing.attendance-recorded` đã có message được ack.
4. `GET /api/billing/invoices?period=<tháng hiện tại>`: hóa đơn `DRAFT` có 1 dòng phí.
5. Gửi lại cùng event (nút *Publish* trong RabbitMQ UI): tổng tiền **không đổi** (idempotent).
6. (Khi đã có `notification-service`, BR-SYS-03) Tắt nó (`docker compose stop notification-service`), điểm danh tiếp: vẫn thành công. Bật lại thì email bị dồn sẽ được gửi (xem ở Mailpit).

## 7. Các lệnh hữu ích

```bash
docker compose logs -f billing-service           # xem log một service
docker compose logs -f --since 5m | grep <corrId> # lần theo một request
docker compose restart schedule-service
pnpm compose up -d --build class-service          # build lại một service (khi đổi package.json)
docker compose --profile frontend-in-docker up -d # thêm frontend (image production, không hot reload)
docker compose down                               # dừng (giữ dữ liệu)
docker compose down -v                            # dừng và XÓA toàn bộ dữ liệu
```

## 8. Giám sát: Prometheus + Grafana

Prometheus và Grafana chạy cùng `docker compose up` (cả hai chế độ ở mục 2), không cần cấu hình thêm.

```text
client ──► api-gateway ──► service ──► (gọi /internal/** sang service khác)
              │ /metrics      │ /metrics
              └──────┬────────┘
              Prometheus (15 s scrape một lần, giữ 15 ngày) ──► Grafana
```

**Metrics các app trả ở `GET /metrics`** (từ `@tms/common`, mọi app giống nhau):

| Metric | Label | Ý nghĩa |
|---|---|---|
| `tms_gateway_requests_seconds` (histogram, chỉ gateway) | `method`, `route`, `status`, `target` | Mọi request `/api/**` như client thấy. `target` là service nhận request; `gateway` khi gateway tự trả lời (401, 403, 404, 429, 501) |
| `http_server_requests_seconds` (histogram, mọi app) | `method`, `route`, `status` | Mọi request service trả lời, gồm cả lời gọi nội bộ `/internal/**`. Không tính `/health`, `/metrics`, `/docs` |
| `http_server_requests_in_flight` | `method` | Request đang xử lý |
| `tms_events_consumed_total`, `tms_outbox_published_total` | `event_type`, `outcome` | Luồng event qua RabbitMQ |
| `process_*`, `nodejs_*` | | CPU, RAM, event loop (prom-client) |

`route` luôn là **route template** (`/billing/invoices/:id/qr`), không bao giờ là đường dẫn thật: id, token không lọt vào metrics và số series không tăng theo dữ liệu. Ở gateway mọi tham số đường dẫn thành `:id`, đường dẫn không khớp route nào gộp thành `UNMATCHED`, và có trần 300 route (vượt thì gộp vào `OTHER`), để quét bừa từ Internet không làm phình Prometheus. Label `service` do Prometheus gắn theo target trong [`infra/prometheus/prometheus.yml`](../infra/prometheus/prometheus.yml).

**Dashboard TMS – Luồng API** ([`infra/grafana/dashboards/tms-api.json`](../infra/grafana/dashboards/tms-api.json)), lọc bằng các biến Service / Service đích / Method / Endpoint ở đầu trang:

| Nhóm | Nội dung |
|---|---|
| Tổng quan | Số service UP, request/s, tổng request trong khoảng thời gian, tỉ lệ 5xx, p95, request đang xử lý, trạng thái từng service |
| Luồng qua API Gateway | Request/s theo service đích và theo status; **bảng tất cả endpoint** (số request, req/s, % 4xx, % 5xx, avg, p50, p95, p99); top 10 endpoint; p95 và lỗi theo endpoint |
| Endpoint trong từng service | Như trên nhưng đo tại service, kèm biểu đồ gọi đồng bộ giữa các service (`/internal/**`) |
| Luồng sự kiện | Event publish từ outbox, event consume theo loại, retry / trùng / DLQ, message đang chờ trong queue RabbitMQ |
| Tài nguyên | CPU, RSS, event loop lag của từng app |

Dashboard được sinh từ [`infra/grafana/build-dashboard.py`](../infra/grafana/build-dashboard.py): sửa file này rồi chạy `python infra/grafana/build-dashboard.py`; Grafana tự nạp lại sau tối đa 30 giây. Sửa trên giao diện Grafana chỉ để thử, lần nạp lại sẽ ghi đè.

Sửa `prometheus.yml` xong thì nạp lại không cần restart: `curl -X POST http://localhost:9090/-/reload`.

**Khi deploy lên VPS** (cùng `docker-compose.yml`, Prometheus tìm app qua tên service trên mạng `tms-net` nên không phải sửa gì):

1. Trong `.env`: đổi `GRAFANA_ADMIN_PASSWORD` (mặc định `admin`).
2. Prometheus và Grafana mặc định chỉ nghe `127.0.0.1`. Chọn một cách để vào Grafana:
   - Reverse proxy (Nginx / Caddy) có HTTPS trỏ vào `127.0.0.1:3000`. Nếu đặt dưới đường dẫn con, ví dụ `https://tms.example.com/grafana/`, đặt `GRAFANA_ROOT_URL=https://tms.example.com/grafana/` và `GRAFANA_SERVE_FROM_SUB_PATH=true`.
   - Hoặc SSH tunnel, không mở thêm cổng nào: `ssh -L 3000:127.0.0.1:3000 user@vps` rồi mở http://localhost:3000.
   - Hoặc `GRAFANA_BIND=0.0.0.0` và tự mở cổng trên firewall (chỉ khi đã đổi mật khẩu).
3. Không mở Prometheus (9090) ra Internet: nó không có đăng nhập.
4. `/metrics` của từng app không đi qua `/api` nên client không gọi được qua gateway, nhưng cổng của từng app (8080, 3001–3006) đang publish ra host. Trên VPS chỉ cho reverse proxy chuyển `/api/**` vào gateway và chặn `/metrics` (ví dụ Nginx: `location /metrics { deny all; }`), hoặc dùng firewall chỉ mở 80/443.

## 9. Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `port is already allocated` | Port 5432 / 6379 / 8080 đang bị chiếm (ví dụ PostgreSQL cài sẵn trên Windows) | Tắt dịch vụ đang chiếm port (Services > `postgresql-x64-*`) hoặc đổi port bên trái trong `ports:` |
| Service restart liên tục | DB hoặc RabbitMQ chưa sẵn sàng, sai `*_DB_URL` | `docker compose logs <service>`; xem `curl localhost:<port>/health/ready` để biết `database` hay `broker` đang `down` |
| `additional privileges requested: pass "--allow=fs.read=..."` khi build | Docker Compose v5 build qua Bake trên Windows | Build bằng `pnpm compose ...`, hoặc đặt `COMPOSE_BAKE=false` trong môi trường shell (không phải trong `.env`) |
| Gateway trả `401` cho mọi request | ID token hết hạn / đã bị thu hồi, hoặc gateway không đọc được Firebase service account key, hoặc frontend và gateway trỏ hai Firebase project khác nhau | Kiểm tra `infra/keys/firebase-service-account.json` và `FIREBASE_PROJECT_ID`; so với `NEXT_PUBLIC_FIREBASE_PROJECT_ID` của frontend; đăng nhập lại |
| Đăng nhập được nhưng API trả `403` | Tài khoản Firebase chưa có vai trò (custom claim) | Hoàn tất đăng ký giáo viên hoặc nhận lời mời; Admin kiểm tra người dùng trong Identity |
| Dữ liệu PostgreSQL mất sau `docker compose down` | Volume gắn sai đường dẫn (image PostgreSQL 18 lưu ở `/var/lib/postgresql/18/docker`) | Gắn volume vào `/var/lib/postgresql`, không phải `/var/lib/postgresql/data` |
| Không nhận được email | Đang dùng Mailpit ở môi trường dev | Mở http://localhost:8025 |
| Grafana không có data source / dashboard; log có `readdirent ... cannot allocate memory` | Docker Desktop trên Windows thỉnh thoảng đọc lỗi thư mục bind mount lúc Grafana khởi động (hay gặp khi máy đang tải nặng) | `docker compose restart grafana` |
| Dashboard Grafana trống | Chưa có request nào, hoặc Prometheus không scrape được app | Gọi thử vài API; mở http://localhost:9090/targets xem target nào `DOWN` |
| Hóa đơn không cập nhật sau khi điểm danh | Billing chưa nhận event | Xem queue trong RabbitMQ UI; kiểm tra DLQ `billing.dlq` |
| `exec format error` / `\r` trong script | File `.sh` bị đổi line ending thành CRLF trên Windows | `git config core.autocrlf input`, chuyển file về LF |
| audit-service không khởi động, log báo `role "audit" does not exist` | Volume PostgreSQL tạo trước khi có audit-service (`init.sql` chỉ chạy với volume rỗng) | `docker compose exec -T postgres psql -U tms -d postgres < infra/postgres/add-audit-db.sql` rồi `pnpm migrate:all` |
| tutor-service không khởi động, log báo `role "tutor" does not exist` | Volume PostgreSQL tạo trước khi có tutor-service | `docker compose exec -T postgres psql -U tms -d postgres < infra/postgres/add-tutor-db.sql` rồi `pnpm migrate:all` |
| academic-service không khởi động, log báo `role "academic" does not exist` | Volume PostgreSQL tạo trước khi có academic-service (docs/08 P5) | `docker compose exec -T postgres psql -U tms -d postgres < infra/postgres/add-academic-db.sql` rồi `pnpm migrate:all` (`pnpm dev:host` tự chạy bước này) |
| Tải minh chứng báo 503 | Chưa cấu hình nơi lưu file | Đặt `FILE_DATA_KEY` (`pnpm setup:env`) và `FIREBASE_DATABASE_URL`; khi dùng emulator thêm `FIREBASE_DATABASE_EMULATOR_HOST` (docs/02 §9c) |
| Docker chạy chậm, hết RAM | Quá nhiều container | Tăng RAM trong Docker Desktop, hoặc chỉ bật các service cần thiết |
