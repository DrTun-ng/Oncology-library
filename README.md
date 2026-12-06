# Oncology-Library – Thư viện ung thư học

Website tĩnh tiếng Việt (HTML/CSS/JavaScript thuần, tương thích GitHub Pages, hỗ trợ Light/Dark Mode và responsive) với kiến trúc lưu trữ kết hợp **GitHub Pages + Google Drive API v3 (OAuth 2.0)**.

---

## 1. Kiến trúc lưu trữ

- **GitHub Pages (`DrTun-ng/Oncology-library`)**: chỉ lưu mã nguồn website, metadata `data/documents.json`, bài viết toàn văn Markdown (`articles/`) và các công cụ tính toán lâm sàng (`calculators.html`, `calculators/`). **Không đẩy bản sao file nhị phân dung lượng lớn lên GitHub.**
- **Google Drive**: nơi lưu trữ chính cho **PDF, Word, PowerPoint, Excel và Video**. Tự động tổ chức thư mục con theo danh mục (`01. Lectures`, `02. Landmark Trials`, `03. Clinical Guidelines`, `04. Clinical Protocols`, `05. Calculators`, `06. Others`, `99. Backup`) và chuyên ngành.
- **IndexedDB (`OncologyLibraryDraftDB`)**: tự động lưu bản nháp và tệp tạm nếu quá trình đồng bộ GitHub gặp lỗi hoặc chưa kết nối, khắc phục hoàn toàn lỗi mất dữ liệu khi tải lại trang.

---

## 2. Tích hợp Google Drive & Đồng bộ GitHub

Xem hướng dẫn chi tiết từng bước tại **[docs/GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md)**.

### Tính năng quản trị chính
- **Kết nối / ngắt kết nối Google Drive (OAuth 2.0)**: dùng Google Identity Services (GIS) với OAuth Client ID công khai. Access token chỉ giữ trong RAM phiên trình duyệt (không lưu trong `localStorage`), thu hồi ngay khi ngắt kết nối.
- **Upload trực tiếp lên Google Drive**: hỗ trợ kéo thả (drag & drop), **Resumable Upload** theo từng chunk 2 MB cho tệp dung lượng lớn, thanh tiến trình thời gian thực, báo lỗi rõ ràng và nút **Thử lại**.
- **Metadata đầy đủ trong `data/documents.json`**: tự động lưu `driveFileId`, `fileName`, `mimeType`, `fileSize`, `driveFolderPath`, `shareMode`, `storage` và `url`.
- **Quản lý tài liệu toàn diện**:
  - Thêm mới, chỉnh sửa, thay thế phiên bản mới (tải trực tiếp lên Drive, đổi link Drive hoặc cập nhật Markdown trên GitHub).
  - Mặc định lưu trữ trên **Google Drive**, cho phép chọn **GitHub** (Markdown/công cụ nhỏ) hoặc **Liên kết có sẵn**.
  - Đọc PDF/Google Drive/Markdown trực tiếp ngay trên trang (`#readerView`, không mở popup mới) kèm nút mở/tải theo quyền Google Drive.
  - Xác nhận trước khi xóa và phân biệt rõ **chỉ xóa khỏi danh mục** (mặc định) với tùy chọn **đồng thời đưa file gốc trên Google Drive vào Thùng rác**.
- **Đồng bộ `data/documents.json` an toàn lên GitHub**:
  - Xác thực bằng GitHub **Fine-grained PAT** (chỉ cấp `Contents: Read and write` cho repo này, giữ tạm trong RAM phiên).
  - Kiểm tra xung đột `sha` trước khi ghi `data/documents.json`.
  - Chỉ báo công bố thành công khi **cả file và metadata đều đã lưu đúng nơi**; tài liệu bền vững sau khi tải lại trang hoặc truy cập từ thiết bị khác.
  - Hỗ trợ **Xuất JSON dự phòng** và **Nhập JSON**.
- **Công cụ Di chuyển dữ liệu (tab `Di chuyển dữ liệu`)**:
  - Kiểm kê các tệp nhị phân hiện có trong `documents/` trên GitHub.
  - Chuyển từng tệp sang Google Drive, tự động xác minh File ID và cập nhật `data/documents.json`.
  - Không xóa bản gốc trên GitHub khi chưa xác minh thành công; nút xóa bản gốc chỉ tạo commit xóa bình thường và **không viết lại lịch sử Git**.

---

## 3. Chạy thử trên máy

Trong thư mục dự án, chạy:

```bash
python3 server.py 8000
```

Sau đó mở `http://127.0.0.1:8000/`.
- Khi chạy qua `server.py`, thao tác lưu metadata, tạo trang đọc nguyên văn từ `.docx`/`.md` và kiểm kê `documents/` hoạt động trực tiếp trên máy cục bộ.
- Không mở `index.html` trực tiếp qua `file://` vì trình duyệt chặn `fetch` JSON và Google OAuth.

---

## 4. Triển khai trên GitHub Pages

1. Push mã nguồn lên nhánh `main` của repository `DrTun-ng/Oncology-library`.
2. Vào **Settings → Pages → Build and deployment → Deploy from a branch → `main` → `/ (root)` → Save**.
3. Thêm origin `https://drtun-ng.github.io` vào **Authorized JavaScript origins** của Google OAuth 2.0 Client ID (xem `docs/GOOGLE_DRIVE_SETUP.md`).

---

## 5. Bảo mật & Giới hạn

- **Không nhúng bí mật vào mã nguồn**: không có mật khẩu, GitHub token, Google Client Secret hay Service Account key trong repository.
- **Không lưu access token trong `localStorage`**: mọi token chỉ tồn tại trong bộ nhớ RAM của phiên trình duyệt hiện tại.
- **Quyền tối thiểu & chia sẻ có kiểm soát**: mặc định dùng scope `drive.file`, không tự động công khai toàn bộ Google Drive; chỉ chia sẻ từng file riêng lẻ theo lựa chọn của quản trị viên (`private` mặc định hoặc `anyone_reader`).
- **Dữ liệu y khoa**: không tải lên thông tin định danh người bệnh (PHI/PII) và chỉ sử dụng tài liệu có quyền phân phối hợp lệ.

---

## 6. Kiểm tra tự động

```bash
node --check assets/storage-db.js
node --check assets/drive.js
node --check assets/app.js
python3 tests/check.py
```
