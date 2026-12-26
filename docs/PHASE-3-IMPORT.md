# Thư viện title: hướng dẫn import lịch sử

Chỉ tài khoản **leadership** hoặc **admin** thấy được Thư viện title (`/audiohub/#/library`).

## Thử trên máy (emulator, không đụng dữ liệu thật trên Firebase)

```bash
npm run preview:library
```

Mở http://localhost:3200/audiohub/#/library, đăng nhập `planner@preview.test` / `preview-only-123`.
Dữ liệu emulator mất khi tắt preview. File mẫu (tên bịa): `tests/fixtures/title-history.sample.json`.

Muốn thử file thật: vào trang **Quyền truy cập**, thêm thành viên giả đại diện cho từng người (title *Sound Designer*), rồi import.

## Các bước import

1. **Import JSON** → chọn file trên máy. Chưa lưu gì.
2. **Mỗi tên là ai?** Chọn đúng tài khoản cho từng tên (có nút gợi ý khi trùng nguyên họ tên).
   *Bỏ qua* = vẫn lưu dòng đó ở trạng thái chờ ghép. *Không đưa vào* = không import người này. Hệ thống không tạo tài khoản.
3. **Title cần kiểm tra** (nếu có): chọn là title riêng hay cùng một title đã có.
4. **Xem trước**:
   - *Mới* / *Chưa ghép*: sẽ được ghi.
   - *Không đổi*: bỏ qua.
   - *Có thể đã đổi*: chỉ ghi nếu bạn tick.
   - *Chênh lệch* (gồm mục đã sửa tay) và *Lỗi*: không ghi.
5. **Xác nhận** → nhận biên lai số dòng và số tài liệu đã ghi.

## Sau khi import

- Import lại cùng file (kể cả đảo thứ tự) không ghi thêm gì. Dòng không còn trong file không bị xóa.
- Người bỏ qua trước đó: import lại file và chọn tài khoản, các dòng đang chờ sẽ được ghép.
- **Hoàn tác lần import cuối** giữ nguyên các mục đã sửa sau đó và title đang được dùng.
- Không đưa file thật vào Git, `public/` hay `dist/`.

## Trước khi dùng thật

Cần deploy `firestore.rules` mới (chưa làm). Một lần import tối đa 450 tài liệu (file hiện tại: 135).
