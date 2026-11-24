# Kết quả kiểm tra Margin

Kiểm thử trong môi trường Linux Debian 13 với Electron 39.8.10 và Chromium. Hai hồ sơ thử nghiệm sử dụng hai thư mục dữ liệu riêng. Bộ kiểm thử Electron tự bấm các điều khiển chính, chọn văn bản bằng DOM Range và trả đường dẫn thử qua kết quả hộp thoại. Bản build giao diện và unit test SQLite đã chạy thành công.

| Luồng | Kết quả thực tế |
|---|---|
| Bản thử nét chữ PDF | Kiểm tra canvas bằng pixel ở 100%, tải lại ở 135% với tọa độ đã lưu, rồi tải lại ở 100%. Màu hổ phách xuất hiện ở hai dòng của câu đầu. Câu kế tiếp có màu xanh và chữ ngoài hai đoạn vẫn đen. Đã xem ảnh ở 135%. |
| Mở sách và điều hướng | Electron mở PDF chữ và Markdown. Bấm bookmark Appendix sang trang 2, rồi bấm thumbnail để về trang 1. Bấm heading Appendix trong Markdown. |
| Dịch và ghi chú khi chọn chữ | Menu xuất hiện với hai thao tác. Adapter gửi đúng câu tiếng Anh với khoảng trắng giữa hai dòng. Đã kiểm tra trạng thái chờ, kết quả tiếng Việt và lỗi HTTP 503. Không gửi request khi chỉ chọn chữ. Phản hồi dịch do máy chủ mô phỏng trả. |
| Hai đoạn sát nhau | Đo pixel canvas sau khi lưu hai luồng và khi zoom 115%. Bấm tọa độ của từng đoạn mở đúng luồng. Khung luồng không lặp trích dẫn tài liệu. |
| Reply, ảnh và mở lại | Gửi ảnh PNG và reply có tham chiếu tin nhắn cha. Mở lại Electron, mở sách từ tệp gần đây, kiểm tra zoom, nét chữ, tin nhắn và thời điểm. Unit test kiểm tra tác giả, ID cha, byte ảnh và vị trí đọc lưu trong SQLite. |
| Chuyển giữa hai hồ sơ | Hồ sơ A xuất gói. Hồ sơ B mở bản PDF giống byte đã đổi tên và nhập hai lần. Hai luồng vẫn có đúng vị trí, luồng thứ nhất có hai tin nhắn và thư mục dữ liệu chỉ có một ảnh. Unit test kiểm tra gói sai liên kết bị từ chối. |
| Khác SHA-256 | Trên Electron nhập hai luồng sang một bản khác hash có cùng chữ và xác nhận tự gắn lại. Với bản có câu đầu bị đổi, ứng dụng giữ luồng chưa gắn, rồi gắn được bằng thao tác chọn đoạn mới. |
| Markdown đổi khổ cửa sổ | Tạo anchor từ câu đã chọn. Kiểm tra vùng tô màu chữ CSS vẫn tồn tại sau khi đổi kích thước cửa sổ. |
| PDF chỉ có ảnh | Trang PDF ảnh vẫn render. App hiện cảnh báo cần OCR khi không có lớp chữ. |

## Phần cần nghiệm thu trên máy Windows 11

Cài và mở bản NSIS, thao tác hộp thoại Windows thật, kiểm tra hiển thị ở mức DPI của máy và thử với endpoint LibreTranslate có hỗ trợ Anh–Việt. Các bộ kiểm thử trên dùng tệp mẫu nhỏ. Giới hạn về PDF có chữ xoay, ligature, chữ màu hoặc đồ họa chồng chữ được ghi trong README.

## Bộ cài

Đã tạo bộ cài NSIS x64 trên Linux. Bước tạo uninstaller dùng bộ trích xuất NSIS tích hợp của Electron Builder vì Wine trong phiên này không chạy được chương trình tạo uninstaller. Đã kiểm tra cấu trúc bộ cài và dữ liệu nén bằng 7-Zip. Bộ cài chưa ký, và chưa chạy cài đặt trên Windows 11.
