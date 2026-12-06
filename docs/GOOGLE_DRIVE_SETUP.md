# Hướng dẫn cấu hình Google Cloud Console, Google Drive API & OAuth 2.0 cho Oncology-Library

Tài liệu này hướng dẫn chi tiết cách tạo **Google OAuth 2.0 Client ID (Web Application)** để quản trị viên tải tài liệu (PDF, Word, PowerPoint, Excel, Video) trực tiếp từ website **Oncology-Library** lên Google Drive mà **không nhúng bất kỳ mật khẩu, Client Secret hay Service Account Key nào vào mã nguồn**.

---

## 1. Kiến trúc bảo mật trên GitHub Pages

- **GitHub Pages** chỉ là máy chủ tĩnh (không có backend):
  - Không thể (và **không được phép**) nhúng `Client Secret`, `Service Account JSON` hay `GitHub Token` vào mã nguồn.
  - Website sử dụng **Google Identity Services (GIS) OAuth 2.0 Implicit/Token Client** cho ứng dụng Web SPA với **OAuth Client ID công khai**.
  - **Access token** của Google Drive và **Fine-grained PAT** của GitHub **chỉ lưu tạm trong RAM phiên trình duyệt**, tuyệt đối **không lưu trong `localStorage`** hay `sessionStorage`, và tự động xóa khi đóng/tải lại trang hoặc nhấn **Ngắt kết nối**.
  - **Bản nháp chưa đồng bộ** (chỉ gồm metadata và tệp tạm chưa gửi) được lưu an toàn bằng **IndexedDB** (`OncologyLibraryDraftDB`) để không bị mất khi tải lại trang.

> [!NOTE]
> **Giới hạn của GitHub Pages thuần tĩnh:** Vì không có server trung gian (backend), quản trị viên cần bấm **Kết nối Google Drive** (chọn tài khoản Google) và nhập **GitHub Fine-grained PAT** mỗi khi mở phiên quản trị mới để ghi `data/documents.json`. Nếu trong tương lai cần quản trị viên đăng nhập một lần không cần nhập PAT thủ công, có thể bổ sung một worker trung gian nhỏ (ví dụ Cloudflare Workers hoặc Vercel Serverless Function) để thực hiện GitHub OAuth + cấp token ngắn hạn.

---

## 2. Tạo Project trên Google Cloud Console

1. Truy cập [Google Cloud Console](https://console.cloud.google.com/).
2. Ở thanh trên cùng, nhấn chọn danh sách Project → **New Project**.
3. Đặt tên dự án, ví dụ: `Oncology-Library-Drive` → nhấn **Create**.
4. Chuyển sang dự án vừa tạo.

---

## 3. Bật Google Drive API

1. Ở menu trái, chọn **APIs & Services** → **Library**.
2. Tìm từ khóa `Google Drive API`.
3. Nhấn chọn **Google Drive API** → nhấn nút **Enable**.

---

## 4. Cấu hình OAuth Consent Screen (Google Auth Platform)

1. Vào **APIs & Services** → **OAuth consent screen** (hoặc **Google Auth Platform → Branding / Audience**).
2. Chọn **User Type**: **External** (nếu dùng tài khoản Gmail cá nhân) → **Create**.
3. Điền các thông tin cơ bản:
   - **App name**: `Oncology-Library`
   - **User support email**: Email quản trị của bạn.
   - **Developer contact information**: Email quản trị của bạn.
4. Nhấn **Save and Continue**.
5. Ở mục **Scopes**:
   - Thêm quyền tối thiểu khuyến nghị: `https://www.googleapis.com/auth/drive.file` (*Xem, chỉnh sửa, tạo và xóa chỉ các tệp/thư mục mà ứng dụng này tạo hoặc mở*).
   - *(Tùy chọn)* Chỉ thêm `https://www.googleapis.com/auth/drive` nếu bạn muốn ứng dụng ghi trực tiếp vào một **thư mục gốc đã tạo sẵn từ trước bên ngoài ứng dụng** (như thư mục `1PdTVl1ufcYcoF4-DLAXz8YQL1C9UJbcV`).
6. Ở mục **Test users** (khi app ở trạng thái *Testing*):
   - Nhấn **+ Add Users** và thêm chính email Google quản trị của bạn (và email các cộng tác viên quản trị nếu có).
   - Lưu ý: Với chế độ *Testing*, chỉ các tài khoản trong danh sách **Test users** mới đăng nhập OAuth được — đây là lớp bảo vệ rất tốt cho quản trị viên!

---

## 5. Tạo OAuth 2.0 Client ID (Web Application)

1. Vào **APIs & Services** → **Credentials** → **+ Create Credentials** → **OAuth client ID**.
2. Chọn **Application type**: **Web application**.
3. Đặt **Name**: `Oncology-Library Web Admin`.
4. Ở mục **Authorized JavaScript origins**, thêm đầy đủ các nguồn sau (không có dấu `/` ở cuối):
   - `https://drtun-ng.github.io` *(địa chỉ GitHub Pages chính thức)*
   - `http://127.0.0.1:8000` *(khi chạy thử cục bộ bằng `python3 server.py`)*
   - `http://localhost:8000` *(tùy chọn cho localhost)*
5. Mục **Authorized redirect URIs**: có thể để trống (Google Identity Services Token Client dùng popup JavaScript origin, không cần redirect URI).
6. Nhấn **Create**.
7. Sao chép giá trị **Client ID** (có dạng `1234567890-xxxxxxxxxxxx.apps.googleusercontent.com`).
   - **Không** sao chép hoặc đưa `Client Secret` vào mã nguồn.

---

## 6. Kết nối trong giao diện Oncology-Library

1. Mở website **Oncology-Library** → ở thanh bên trái nhấn **Quản lý ▾** → **Quản trị tài liệu**.
2. Chuyển sang tab **Drive & GitHub**.
3. Ở khung **1. Kết nối Google Drive (OAuth 2.0)**:
   - Dán **Client ID** vừa tạo vào ô **Google OAuth 2.0 Client ID**.
   - Chọn **Phạm vi quyền OAuth (Scope)**:
     - Chọn `drive.file` (quyền tối thiểu, khuyên dùng nếu để app tự tạo thư mục gốc `Oncology-Library`).
     - Chọn `drive` nếu ghi vào thư mục gốc đã tạo sẵn trên Drive (`1PdTVl1ufcYcoF4-DLAXz8YQL1C9UJbcV`).
   - Kiểm tra **Thư mục gốc Drive (Folder ID hoặc URL)**: mặc định là `1PdTVl1ufcYcoF4-DLAXz8YQL1C9UJbcV`.
   - Nhấn **☁ Kết nối Google Drive** và xác nhận đăng nhập Google.
4. *(Để lưu vĩnh viễn metadata lên GitHub Pages)* Ở khung **2. Đồng bộ `data/documents.json` lên GitHub**:
   - Tạo [GitHub Fine-grained Personal Access Token](https://github.com/settings/personal-access-tokens/new) chỉ chọn repository `DrTun-ng/Oncology-library` với quyền tối thiểu **Repository permissions → Contents: Read and write**.
   - Dán token và nhấn **Xác thực GitHub**.
5. Khi nhấn **💾 Lưu và công bố** ở tab **Thêm / Chỉnh sửa**, hệ thống sẽ:
   - Tự tạo cấu trúc thư mục `01. Lectures` .. `06. Others` (và thư mục con theo **Chuyên ngành** nếu có).
   - Tải file lên Google Drive bằng **Resumable Upload** (có thanh tiến trình & nút **Thử lại** nếu đứt mạng).
   - Áp dụng quyền chia sẻ **chỉ cho file vừa tải** theo đúng lựa chọn của quản trị viên (**Riêng tư** mặc định hoặc **Bất kỳ ai có liên kết – Chỉ xem**).
   - Kiểm tra xung đột `sha` rồi cập nhật `data/documents.json` trên GitHub.

---

## 7. Cấu trúc thư mục tự động trên Google Drive

```text
Google Drive
└── Oncology-Library (Thư mục gốc: 1PdTVl1ufcYcoF4-DLAXz8YQL1C9UJbcV)
    ├── 01. Lectures / [Chuyên ngành]
    ├── 02. Landmark Trials / [Chuyên ngành]
    ├── 03. Clinical Guidelines / [Chuyên ngành]
    ├── 04. Clinical Protocols / [Chuyên ngành]
    ├── 05. Calculators
    ├── 06. Others
    └── 99. Backup
```

---

## 8. Xử lý lỗi thường gặp

| Lỗi | Nguyên nhân & Cách khắc phục |
|---|---|
| `redirect_uri_mismatch` hoặc `origin_mismatch` | Kiểm tra **Authorized JavaScript origins** trong Google Cloud Console phải khớp chính xác `https://drtun-ng.github.io` hoặc `http://127.0.0.1:8000` (không có `/` cuối). |
| `Access blocked: app has not completed Google verification` | Thêm email của bạn vào mục **Test users** trong OAuth Consent Screen. |
| `File not found` (HTTP 404) khi tải vào thư mục gốc có sẵn | Scope `drive.file` chỉ truy cập thư mục do chính app tạo. Hãy chọn scope `drive` khi kết nối, hoặc để trống ô Thư mục gốc để app tự tạo thư mục `Oncology-Library` mới. |
| Popup đăng nhập Google bị chặn | Cho phép mở cửa sổ bật lên (popup) cho tên miền website trên trình duyệt. |
| Đồng bộ GitHub báo xung đột `sha` | Có phiên khác đã sửa `data/documents.json` trước đó. Hãy tải lại trang để lấy bản mới nhất rồi đồng bộ lại. |
