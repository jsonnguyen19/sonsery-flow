# Result Sound

Thả file âm thanh thông báo "result received" vào thư mục này.

## Quy ước
- Tên file bắt buộc: `ding.wav`
- Định dạng: `.wav`
- Độ dài gợi ý: 0.3s – 1s
- Kích thước gợi ý: < 500KB

## Đổi âm thanh
Chỉ cần thay file `ding.wav` bằng file khác CÙNG TÊN. Không cần sửa code.

> Lưu ý: code trỏ cứng vào `assets/sounds/ding.wav` (xem `utils/sound.js`).
> Nếu muốn dùng định dạng khác (mp3/ogg), phải sửa `RESULT_SOUND_PATH` trong `utils/sound.js`
> và cập nhật `web_accessible_resources` trong `manifest.json` cho khớp.

## Sau khi thêm/xóa file
- Reload extension tại `chrome://extensions` (nút Reload) để manifest cập nhật web_accessible_resources.
