# Margin

Margin là ứng dụng đọc PDF và Markdown cho Windows 11. Ghi chú, ảnh, vị trí đọc và hồ sơ nằm trên máy. Ứng dụng đọc trực tiếp nội dung tài liệu và giữ tệp gốc nguyên vẹn.

## Chạy từ mã nguồn trên Windows 11

Cài Node.js 22.13+ hoặc Node.js 24 LTS và chạy trong PowerShell tại thư mục đã giải nén.

```powershell
npm ci
npm run build
npm start
```

`npm ci` tải Electron và các thư viện. Bản đã build lưu sẵn worker, phông PDF chuẩn và CMap để đọc offline. Mở `fixtures\reading.pdf` hoặc `fixtures\reading.md` để thử.

## Đóng gói Windows x64

```powershell
npm run dist:win
```

Electron Builder tạo bộ cài NSIS trong `release`. Theo mặc định công thức build tạo bộ cài cho tài khoản hiện tại. Việc tải công cụ đóng gói cần Internet. Nếu dùng bộ cài build không có chứng chỉ ký, Windows có thể hiển thị cảnh báo chữ ký.

## Đọc và ghi chú

- Chọn **PDF** để mở từng tài liệu PDF. Chọn **Markdown** rồi **Mở thư mục** để duyệt cây thư mục và mở từng tệp .md, hoặc dùng **Mở tệp** để đọc một tệp riêng. **Tệp gần đây** mở lại bản đã đọc. PDF cuộn dọc liên tục qua các trang. Có thể nhảy trang bằng nút chuyển trang, mục lục từ bookmark hoặc ảnh thu nhỏ ở tab **Trang**. Markdown dùng heading, cuộn liên tục.
- Bôi đen chữ rồi chọn **Ghi chú**. Gửi nội dung đầu tiên để lưu luồng. PDF dùng chữ xanh lá đậm và tô nền xanh nhạt khi khó tách nét chữ hoặc nền thiếu tương phản. Markdown dùng chữ xanh lá và vàng hổ phách. Bấm đoạn đã đánh dấu để mở luồng. **Trả lời** bên dưới một tin nhắn để lưu quan hệ với tin nhắn đó. Nút hình ảnh nhận PNG, JPEG hoặc WebP tối đa 10 MiB.
- Bấm biểu tượng **Tất cả ghi chú** trên thanh trên cùng để xem các luồng đã lưu của sách hiện tại. Chọn một mục để mở luồng và chuyển đến đoạn đã đánh dấu. Luồng chưa gắn vị trí vẫn mở được từ danh sách.
- Chọn **Xóa** dưới tin nhắn rồi xác nhận. Ảnh của tin nhắn bị xóa cùng tin nhắn, còn các câu trả lời vẫn ở trong luồng. Nếu xóa tin nhắn cuối, luồng và dấu màu trên đoạn cũng được gỡ.
- Trang PDF thiếu lớp chữ vẫn hiển thị bình thường. Margin báo khi các thao tác theo đoạn cần OCR.
- Margin lưu trang, zoom và vị trí cuộn. Khi mở PDF, trang đang đọc được ưu tiên cùng các trang lân cận. Kích thước trang được đọc dần và lưu cục bộ theo SHA-256, nên cache vẫn dùng được khi đổi tên tệp. Khi chọn một ghi chú ở xa, trang của ghi chú được nạp trực tiếp. Với Markdown, ứng dụng lưu thêm vị trí ký tự gần đầu vùng đọc để khôi phục khi cách xuống dòng thay đổi.

### Chế độ Học tập và vở Word

Bấm **Học tập** khi đang mở PDF. PDF nằm bên trái và vở soạn bài nằm bên phải. Margin tự lưu một vở cục bộ cho mỗi bản PDF. Dùng tiêu đề, đậm/nghiêng, danh sách, hoàn tác và làm lại để soạn bài.

- Dùng **Chèn trang PDF** để gắn trang đang đọc ngay tại con trỏ trong vở. Bấm tham chiếu để nhảy tới trang bên trái.
- **Xuất Word** tạo tệp theo quy tắc `Tên sách.pdf` ↔ `Tên sách_bt.docx`. Bản Word giữ định dạng cơ bản. Các tham chiếu trang hoạt động trong Margin.
- **Nhập Word** yêu cầu tên vở đúng quy tắc. Khi thay vở đang có nội dung, Margin hỏi xác nhận và giữ một bản để khôi phục. Các tham chiếu từ bản PDF khác giữ nguyên dưới dạng chưa liên kết. Bấm tham chiếu và chọn **Gắn lại vào trang** khi đã mở trang thích hợp.
- Nhập/xuất hỗ trợ chữ, tiêu đề, đậm/nghiêng và danh sách đơn giản. Ảnh, công thức và bố cục Word phức tạp có thể không được giữ lại.

### Tìm kiếm và quay lại vị trí đọc

- **Ctrl+F** tìm trong tệp đang đọc. Dùng **Enter** hoặc **Shift+Enter** để tới kết quả sau hoặc trước. Với Markdown đã mở thư mục, bật **Cả thư mục** để tìm các tệp chứa từ khóa và mở kết quả. Tìm PDF dựa vào lớp chữ. Tìm cả thư mục hiển thị tối đa 200 tệp và bỏ qua tệp Markdown lớn hơn 8 MiB.
- **Ctrl+G** mở ô nhập số trang của PDF. **Quay lại** (hoặc **Alt+←**) trở về vị trí trước khi nhảy trang, chọn mục lục, ghi chú, bookmark hoặc kết quả tìm kiếm trong phiên hiện tại.
- Nút **Đánh dấu vị trí** lưu chỗ đọc hiện tại. Mở **Danh sách đánh dấu** để quay lại hoặc xóa. Bookmark được lưu cục bộ theo tài liệu và nằm ngoài gói trao đổi ghi chú.
- Ô **Tìm ghi chú** trong danh sách ghi chú tìm cả nội dung trả lời. Bấm kết quả để mở đúng luồng. Chọn **Sửa** dưới một tin nhắn để cập nhật nội dung. ID, reply và ảnh đính kèm được giữ nguyên.

### Giao diện và cỡ chữ

Bấm biểu tượng mặt trăng hoặc mặt trời trên thanh trên cùng để đổi giao diện. Trang PDF giữ màu gốc của tài liệu. Dùng **+**, **−** hoặc nút phần trăm trên thanh đọc để đổi zoom và về 100%. Với Markdown, zoom đổi cỡ chữ trong vùng đọc và được lưu riêng theo tệp.

### Liên kết Markdown

Bấm liên kết tương đối như `../hướng-dẫn/cài-đặt.md#yêu-cầu` để mở tệp đích và nhảy đến heading. Liên kết dạng `#heading` nhảy trong cùng tệp. Tên heading trong link theo quy tắc GitHub Markdown. Nút **Quay lại** trở về tệp và vị trí cuộn trước khi bấm link.

Liên kết được giới hạn trong thư mục Markdown đã chọn. Với tệp mở riêng, phạm vi là thư mục chứa tệp. App báo khi liên kết không tìm thấy đích hoặc trỏ ra ngoài phạm vi.

## Dịch Anh → Việt trên máy

Margin mặc định gửi yêu cầu dịch tới LibreTranslate tại `http://127.0.0.1:5000/translate`. Thiết lập một lần trên máy muốn dùng nút **Dịch**:

1. Cài và mở [Docker Desktop dành cho Windows](https://docs.docker.com/desktop/setup/install/windows-install/).
2. Trong PowerShell, vào thư mục có `compose.translation.yml` và chạy:

   ```powershell
   docker compose -f compose.translation.yml up -d
   docker compose -f compose.translation.yml ps
   ```
3. Lần đầu cần Internet để tải image và mô hình Anh–Việt. Khi `ps` báo `healthy`, bôi đen chữ trong Margin rồi bấm **Dịch**. Không cần API key hay biến môi trường.

Mô hình được lưu trong volume Docker để dùng lại. Khi mô hình đã tải xong, phần dịch chạy offline miễn là Docker Desktop và container đang chạy. Dịch vụ chỉ mở cổng cho chính máy đó. Margin chỉ gửi đoạn đã chọn khi bạn bấm **Dịch**, tối đa 5.000 ký tự. Nếu dịch chưa chạy, bạn vẫn có thể đọc, ghi chú và chuyển gói. Người dùng bộ cài `.exe` chỉ cần Docker Desktop và tệp Compose nếu muốn bật thêm phần dịch.

Xem tiến trình tải mô hình bằng `docker compose -f compose.translation.yml logs -f`. Dừng dịch vụ bằng `docker compose -f compose.translation.yml stop`.

Nếu đã có LibreTranslate ở địa chỉ khác, vẫn có thể đặt `MARGIN_TRANSLATE_URL` trỏ tới endpoint `/translate` và `MARGIN_TRANSLATE_KEY` nếu dịch vụ yêu cầu. Khởi động lại Margin để nhận cấu hình. URL ngoài máy phải dùng HTTPS.

## Chuyển ghi chú

1. Mở sách trên máy A và chọn **Xuất ghi chú**. Lưu gói `.margin-notes.zip`.
2. Trên máy B, mở bản sao của sách. Tên và đường dẫn có thể khác nếu byte của tệp giống hệt.
3. Chọn **Nhập ghi chú** rồi chọn gói. Nhập lại giữ nguyên số luồng, tin nhắn và ảnh.

Khi SHA-256 khác, hộp thoại hỏi có chủ đích nhập sang phiên bản đang mở hay không. Margin tìm đoạn bằng phần trích và ngữ cảnh lân cận trên toàn tài liệu. Chỉ một vị trí khớp thì mới tự gắn. Với luồng còn trong **Ghi chú chưa gắn**, mở luồng, bấm **Chọn lại vị trí**, bôi đen đoạn mới và bấm **Gắn vị trí**. Nếu nhập phiên bản khác trong cùng hồ sơ, ghi chú bản cũ vẫn gắn ở tài liệu cũ.

Gói chứa manifest phiên bản 1 cùng SHA-256, ID vị trí, ID luồng, ID tác giả, tin nhắn, ID tin nhắn cha và ảnh có mã kiểm tra. App kiểm tra gói trước khi ghi và dùng giao dịch SQLite khi nhập. Ảnh ghi trong giao dịch được dọn khi giao dịch thất bại. Lần mở sau dọn ảnh mồ côi nếu tiến trình bị dừng đột ngột.

Dữ liệu mặc định nằm trong thư mục Electron `userData` (thường là `%APPDATA%\Margin` trên Windows), gồm `margin.sqlite` và thư mục `images`. Có thể dùng `MARGIN_DATA_DIR` với một đường dẫn riêng để thử bằng hồ sơ độc lập.

## Mã nguồn và giới hạn

- `src/pdf.ts` dựng canvas PDF.js và lớp chọn chữ. Đoạn PDF lưu số trang và nhiều vùng theo tọa độ trang. Bản thử `prototype.html` dùng cùng mô-đun để kiểm tra hai câu sát nhau, xuống dòng, zoom và tải lại.
- `src/reader.tsx` dùng react-markdown và remark-gfm. Đoạn Markdown lưu offset UTF-16 của luồng node chữ đã render, sau đó hiển thị màu chữ bằng CSS Custom Highlight. Offset độc lập với chiều rộng cửa sổ.
- `electron/main.cjs`, `preload.cjs` và `store.cjs` xử lý truy cập tệp, IPC, SQLite và chuyển gói. Renderer được cách ly, dùng sandbox Electron và API preload giới hạn.
- Chọn chữ PDF trong một trang. Margin ước lượng nét chữ theo độ chênh màu với nền trong từng vùng chọn. Nền phức tạp hoặc thiếu tương phản dùng một lớp xanh nhạt. Độ chính xác phụ thuộc vào vùng chọn do PDF.js cung cấp, đặc biệt với chữ xoay, ligature hoặc đồ họa chồng chữ. Đã kiểm chứng với PDF mẫu có chữ xám xanh và chữ đen, hai câu sát nhau và một câu xuống dòng.
- Tệp PDF scan cần OCR ngoài ứng dụng để tạo lớp chữ. Markdown bỏ HTML thô và tài nguyên ngoài để giữ luồng đọc offline. Giới hạn tệp tài liệu 200 MiB, ảnh 10 MiB và tổng dữ liệu gói 100 MiB.
- Bản đầu có một hồ sơ cục bộ. Ngôn ngữ giao diện là tiếng Việt.

## Kiểm thử

```powershell
npm test
npm run build
npm run test:ui
```

`test:ui` khởi động Electron thật. Bộ kiểm thử thay kết quả hộp thoại chọn tệp và dùng hồ sơ tạm cùng HTTP localhost làm dịch vụ mô phỏng. Trên Linux cần một display X11. Có thể dùng Xvfb trong môi trường tự động. Các bài kiểm thử không cần khóa hay tài liệu riêng.

Bản thử PDF.js có thể lặp lại bằng `npm run dev` ở một terminal và `npm run test:prototype` ở terminal khác. Thiết lập `CHROMIUM` tới chương trình Chromium nếu đường dẫn mặc định `/usr/bin/chromium` không phù hợp. Xem `KIEM-TRA.md` để biết kết quả thực tế và phần chưa chạy.
