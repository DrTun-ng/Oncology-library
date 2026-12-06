# Oncology-Library – Thư viện ung thư học

Website tĩnh tiếng Việt, HTML/CSS/JavaScript thuần, không backend, không CDN. Dữ liệu mẫu không chứa nội dung y khoa.

## Triển khai miễn phí
1. Đăng nhập https://github.com và tạo repository **Oncology-Library**, chọn Public (không đưa dữ liệu mật vào repository).
2. Giải nén ZIP. Tại repository chọn Add file → Upload files, đưa **nội dung bên trong** thư mục Oncology-Library lên thư mục gốc (index.html phải ở gốc), rồi Commit changes. Có thể dùng Git trên máy thay cho trình tải lên.
3. Settings → Pages → Build and deployment → Deploy from a branch → main → / (root) → Save.
4. Mở địa chỉ do GitHub Pages hiển thị, thường là `https://USERNAME.github.io/Oncology-Library/` (thay USERNAME bằng tên thật).
5. Điền `repository` trong `data/documents.json` thành `https://github.com/USERNAME/Oncology-Library` để nút mở repository hoạt động.

## Chạy thử trên máy
Trong thư mục chứa index.html, chạy `python3 -m http.server 8000` và mở http://localhost:8000. Không mở index.html bằng file:// vì fetch JSON có thể bị chặn.

## Quản trị tài liệu từ giao diện
- Chọn **Quản trị tài liệu** (hoặc bật **Chế độ quản trị nhanh** để thao tác trực tiếp trên từng thẻ) để **thêm mới**, **chỉnh sửa metadata**, **thay thế tệp/liên kết** hoặc **xóa** tài liệu (có hỗ trợ khôi phục trước khi xuất).
- Khi thêm hoặc thay thế bằng tệp từ máy, trình duyệt tự nhận diện định dạng, xem thử ngay và tải xuống tệp có tên duy nhất. Giữ nguyên tên; đưa tệp vào `documents/` hoặc `articles/` theo danh sách trong tab **Đồng bộ GitHub**.
- Tab **Đồng bộ GitHub** tổng hợp các thay đổi, danh sách tệp mới cần tải lên (có nút tải lại) và danh sách tệp cũ không còn tham chiếu để xóa gọn trên repository.
- Chọn **Xuất documents.json**, thay thế `data/documents.json` trong repository bằng tệp này cùng các tệp tài liệu mới rồi commit lên nhánh `main`. Hỗ trợ **Nhập JSON** để tiếp tục biên tập từ bản đã xuất và **Khôi phục dữ liệu gốc** để hủy bản nháp cục bộ.
- Đây là trình quản trị bản nháp phía trình duyệt (lưu nháp tạm trong `localStorage` khớp phiên bản `data/documents.json` hiện tại), không phải upload trực tiếp lên máy chủ. Không lưu token GitHub trên website. Chỉ người có quyền repository mới công bố được.
- Luôn tải lại danh mục mới nhất trước khi chỉnh sửa để tránh ghi đè cập nhật của người khác.

## Quản lý JSON
`data/documents.json` gồm `repository` và mảng `documents`. Mỗi mục có id duy nhất, title, author, category, specialty (chuỗi tự chọn, để trống nếu chưa phân loại), year (số hoặc null), updated (YYYY-MM-DD), format (PDF/Word/PowerPoint/Excel/Markdown/Link), keywords (mảng chuỗi), summary, source, url (đường dẫn tương đối từ index.html hoặc HTTPS), demo (true/false). Category nhận lectures, trials, guidelines, protocols, calculators, other. Xóa sáu mục demo khi có tài liệu thật. Chuyên ngành và năm tự sinh bộ lọc từ dữ liệu; chưa có chuyên ngành/năm mẫu vì không giả định thông tin học thuật.

## Google Drive và định dạng
Dán liên kết chia sẻ dạng `https://drive.google.com/file/d/FILE_ID/view` vào url. Chỉ bật quyền chia sẻ phù hợp; người xem cần quyền truy cập. Website thử nhúng preview cho Drive; tải xuống do Drive kiểm soát. PDF nội bộ dùng trình đọc PDF của trình duyệt; nếu không hỗ trợ, mở tab mới hoặc tải về. Word/PPT/Excel nội bộ tải xuống, không chuyển đổi sang PDF. Markdown nội bộ hỗ trợ tiêu đề, đoạn, danh sách, chữ đậm/nghiêng, code và liên kết HTTP(S); HTML thô không được thực thi. Calculators là danh mục lưu trữ, chưa có công thức lâm sàng.

## An toàn và giới hạn
Chỉ đăng tài liệu có quyền phân phối, không chứa dữ liệu nhận dạng người bệnh, thông tin nội bộ hay khóa API. Repository công khai và website công khai không phải hệ thống lưu trữ hồ sơ bệnh án. Với tệp lớn dùng liên kết nguồn phù hợp thay vì đưa vào Git. Không có xác thực quản trị riêng, backend, đồng bộ tự động hay kiểm định nội dung y khoa. Các tài liệu thực tế cần được người quản trị kiểm tra nguồn và phiên bản.

## Kiểm tra
`node --check assets/app.js` kiểm tra cú pháp; `python3 tests/check.py` kiểm tra cấu trúc dữ liệu và đường dẫn nội bộ. Kiểm tra trình duyệt: tìm kiếm, bộ lọc, danh mục, theme, xem PDF/Markdown, tải tệp, thêm bản nháp/xuất JSON, responsive. Quyền truy cập Google Drive phụ thuộc từng tài liệu thật.
