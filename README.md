# Oncology-Library – Thư viện ung thư học

Website tĩnh tiếng Việt, HTML/CSS/JavaScript thuần, không backend, không CDN. Dữ liệu mẫu không chứa nội dung y khoa.

## Triển khai miễn phí
1. Đăng nhập https://github.com và tạo repository **Oncology-Library**, chọn Public (không đưa dữ liệu mật vào repository).
2. Giải nén ZIP. Tại repository chọn Add file → Upload files, đưa **nội dung bên trong** thư mục Oncology-Library lên thư mục gốc (index.html phải ở gốc), rồi Commit changes. Có thể dùng Git trên máy thay cho trình tải lên.
3. Settings → Pages → Build and deployment → Deploy from a branch → main → / (root) → Save.
4. Mở địa chỉ do GitHub Pages hiển thị, thường là `https://USERNAME.github.io/Oncology-Library/` (thay USERNAME bằng tên thật).
5. Điền `repository` trong `data/documents.json` thành `https://github.com/USERNAME/Oncology-Library` để nút mở repository hoạt động.

## Chạy thử trên máy
Trong thư mục chứa `index.html`, chạy `python3 server.py` (hoặc `python3 server.py 8000`) và mở `http://127.0.0.1:8000`. Khi chạy qua `server.py`, thao tác tải tệp từ máy, chỉnh sửa, thay thế và xóa tài liệu trong giao diện quản trị sẽ **lưu trực tiếp** vào `articles/`, `documents/`, `calculators/` và `data/documents.json` trên máy. (Vẫn có thể dùng `python3 -m http.server 8000` cho chế độ chỉ đọc; không mở `index.html` bằng `file://` vì trình duyệt chặn `fetch` JSON.)

## Mô hình lưu trữ kết hợp GitHub + Google Drive
- **GitHub**: lưu mã nguồn website, dữ liệu danh mục `data/documents.json`, bài viết Markdown (`articles/`) và các công cụ tính toán (`calculators/`).
- **Google Drive**: lưu tài liệu dung lượng lớn gồm **PDF, Word, PowerPoint, Excel và Video**. Website tự động phân tích File ID để hỗ trợ **xem trước trực tiếp** (`/preview`) và **tải xuống** (`uc?export=download` hoặc link export của Google Docs/Slides/Sheets).
- Mỗi tài liệu hiển thị rõ nhãn vị trí lưu trữ (`⛁ GitHub`, `☁ Google Drive`, `↗ Liên kết ngoài` hoặc `○ Chưa gắn nguồn`) và có bộ lọc theo vị trí lưu trữ ở cả trang chính lẫn giao diện quản trị.

## Quản trị tài liệu từ giao diện
- Chọn **Quản trị tài liệu** (hoặc bật **Chế độ quản trị nhanh** để thao tác trực tiếp trên từng thẻ) để **thêm mới**, **chỉnh sửa metadata**, **thay thế tệp/liên kết**, **kiểm tra liên kết** hoặc **xóa** tài liệu (có hỗ trợ khôi phục trước khi công bố).
- **Thêm / thay thế qua Google Drive**: dán link chia sẻ Google Drive / Docs / Slides / Sheets / Video và dùng nút **Kiểm tra** để xác minh cấu trúc File ID.
- **Tải tệp lên GitHub qua xác thực an toàn**: trong tab **GitHub & Đồng bộ**, nhập **Fine-grained Personal Access Token** chỉ cấp quyền `Contents: Read and write` cho repository này, xác minh quyền rồi nhấn **Đẩy trực tiếp lên GitHub** để tự động tải tệp mới (`articles/`, `calculators/`, `documents/`) và cập nhật `data/documents.json`. Token **chỉ giữ tạm trong bộ nhớ phiên trình duyệt**, không bao giờ lưu vào mã nguồn hay `localStorage`, và tự xóa khi đóng/tải lại trang hoặc nhấn **Đăng xuất & xóa token**.
- **Công bố thủ công (không cần token)**: tải tệp mới về máy từ danh sách kiểm tra và chọn **Xuất documents.json** để thay thế `data/documents.json` trên GitHub. Hỗ trợ **Nhập JSON** và **Khôi phục dữ liệu gốc**.
- **Kiểm tra liên kết tài liệu**: nhấn **Kiểm tra liên kết** trong bảng quản trị để rà soát tệp nội bộ trên GitHub (HTTP status), cấu trúc File ID Google Drive và liên kết HTTPS.
- Luôn tải lại danh mục mới nhất trước khi chỉnh sửa để tránh ghi đè cập nhật của người khác.

## Quản lý JSON
`data/documents.json` gồm `repository` và mảng `documents`. Mỗi mục có id duy nhất, title, author, category, specialty (chuỗi tự chọn, để trống nếu chưa phân loại), year (số hoặc null), updated (YYYY-MM-DD), format (PDF/Word/PowerPoint/Excel/Video/Markdown/Link), keywords (mảng chuỗi), summary, source, url (đường dẫn tương đối từ index.html hoặc HTTPS), demo (true/false). Category nhận lectures, trials, guidelines, protocols, calculators, other. Xóa sáu mục demo khi có tài liệu thật. Chuyên ngành và năm tự sinh bộ lọc từ dữ liệu; chưa có chuyên ngành/năm mẫu vì không giả định thông tin học thuật.

## Google Drive và định dạng
Dán liên kết chia sẻ dạng `https://drive.google.com/file/d/FILE_ID/view` (hoặc Google Docs/Slides/Sheets) vào url. Chỉ bật quyền chia sẻ phù hợp; người xem cần quyền truy cập. Website tự nhúng preview cho Drive (hỗ trợ PDF, Word, PowerPoint, Excel và Video) và cung cấp nút tải xuống trực tiếp. PDF nội bộ dùng trình đọc PDF của trình duyệt; Video nội bộ dùng trình phát HTML5; Markdown nội bộ hỗ trợ tiêu đề, đoạn, danh sách, chữ đậm/nghiêng, code và liên kết HTTP(S) (HTML thô không được thực thi). Calculators lưu trữ tệp hoặc công cụ HTML trên GitHub.

## An toàn và giới hạn
Chỉ đăng tài liệu có quyền phân phối, không chứa dữ liệu nhận dạng người bệnh, thông tin nội bộ hay khóa API. Repository công khai và website công khai không phải hệ thống lưu trữ hồ sơ bệnh án. Với tệp lớn dùng liên kết nguồn phù hợp thay vì đưa vào Git. Không có xác thực quản trị riêng, backend, đồng bộ tự động hay kiểm định nội dung y khoa. Các tài liệu thực tế cần được người quản trị kiểm tra nguồn và phiên bản.

## Kiểm tra
`node --check assets/app.js` kiểm tra cú pháp; `python3 tests/check.py` kiểm tra cấu trúc dữ liệu và đường dẫn nội bộ. Kiểm tra trình duyệt: tìm kiếm, bộ lọc, danh mục, theme, xem PDF/Markdown, tải tệp, thêm bản nháp/xuất JSON, responsive. Quyền truy cập Google Drive phụ thuộc từng tài liệu thật.
