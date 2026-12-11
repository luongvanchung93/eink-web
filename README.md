# EinkWeb

EinkWeb là trang web để thiết kế nội dung và điều khiển tem e-ink 2,13 inch
(212 × 104 pixel, ba màu đen, trắng và đỏ) dùng chip CC2541. Trang giao tiếp
với tem qua Bluetooth Low Energy (BLE) bằng Web Bluetooth.

[Mở EinkWeb trên GitHub Pages](https://luongvanchung93.github.io/eink-web/)

Firmware trên tem để triển khai giao thức BLE vẫn chưa hoàn thiện. Bạn có thể
dùng chế độ thử để thiết kế và xem các gói lệnh mà không cần kết nối tem.

## Yêu cầu trình duyệt

- Trên PC và Android, dùng Chrome hoặc Edge. Web Bluetooth cần trang chạy qua
  HTTPS hoặc `localhost`.
- Trên iPhone, dùng trình duyệt Bluefy để kết nối qua Web Bluetooth.

## Chạy trên máy

1. Mở cửa sổ dòng lệnh trong thư mục này và chạy:

   ```sh
   python -m http.server 8765
   ```

2. Mở [http://localhost:8765](http://localhost:8765) trong trình duyệt.

## Tính năng chính

- Bắt đầu với mẫu có sẵn như đồng hồ lớn, lịch kèm đồng hồ, bảng tên
  hoặc đếm ngược Tết.
- Thêm và chỉnh sửa các phần tử gồm chữ, khung chữ nhật, đường thẳng, ảnh,
  đồng hồ, lịch và bộ đếm ngược.
- Xem trước thiết kế ở ba màu đen, trắng và đỏ.
- Bật chế độ thử để ghi các gói lệnh vào nhật ký mà không cần thiết bị.
- Lưu và mở lại thiết kế dưới dạng JSON hoặc xuất hình xem trước thành PNG.

## Cấu trúc thư mục

| Tệp hoặc thư mục | Vai trò |
| --- | --- |
| `index.html` | Giao diện trang web |
| `style.css` | Bố cục và kiểu hiển thị |
| `app.js` | Trình chỉnh sửa, mẫu thiết kế và thao tác lưu, mở, xuất tệp |
| `render.js` | Kết xuất thiết kế cho màn hình e-ink |
| `ble.js` | Kết nối BLE và gửi lệnh tới tem |
| `font.js` | Dữ liệu phông chữ |
| [PROTOCOL.md](PROTOCOL.md) | Tài liệu giao thức BLE |
| `tools/` | Công cụ Python để chuyển đổi phông chữ và kiểm tra dữ liệu thu được |

## Giao thức BLE

Xem [PROTOCOL.md](PROTOCOL.md) để biết định dạng gói tin và các lệnh trao đổi
giữa trang web và firmware của tem.

## Kiểm thử

```sh
node --test tests/protocol.test.mjs tests/lunar.test.mjs
python -m unittest discover -s tests -p "test_*.py"
```
