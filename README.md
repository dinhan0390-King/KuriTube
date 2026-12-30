# KuriTube 📺✨

Ứng dụng xem YouTube **riêng cho bé** — 1 file APK duy nhất chạy mượt trên cả **Android TV** (điều khiển remote D-pad) và **Android Tablet** (cảm ứng).

- Chỉ hiển thị đúng các **video / kênh / playlist** có trong danh sách đã chọn.
- **100% không quảng cáo**: phát trực tiếp luồng video HD (lên đến 1080p) bằng mã nguồn mở **`NewPipeExtractor`** + **`Media3 ExoPlayer`** ngay bên trong app (có nút phát dự phòng nếu cần).
- **Không** ô tìm kiếm, **không** Shorts, **không** video đề xuất lạ, **không** bấm nhảy sang app YouTube thật.
- Tự cập nhật danh sách từ GitHub (`config/channels.json`) — không cần cài lại APK khi thêm/bớt video!

## Tải file APK

👉 Tải bản mới nhất tại: **[Releases / Latest (`KuriTube.apk`)](https://github.com/dinhan0390-King/KuriTube/releases/latest)**

*(Cài trực tiếp trên Android TV hoặc Android Tablet chạy Android 8.0 trở lên.)*

---

## Tự cập nhật app ngay trong KuriTube (không cần mở trình duyệt tải lại)

Từ phiên bản **v1.2.0** trở đi, KuriTube tự kiểm tra file **[`config/version.json`](./config/version.json)** trên GitHub mỗi khi mở app (hoặc khi bấm **Cập nhật**):
- Khi có bản mới hơn (`versionCode` lớn hơn), nút **`Bản mới vX.Y.Z`** sẽ hiện ngay trên thanh đầu màn hình chính.
- Bấm **`Bản mới`** → **`Cập nhật ngay`** để app tự tải APK kèm thanh tiến trình và mở trình cài đặt Android (hỗ trợ cả **cảm ứng Tablet** lẫn **remote Android TV**).
- Lần đầu tiên cập nhật trong app, Android sẽ hỏi bật quyền **"Cho phép từ nguồn này"** cho KuriTube — chỉ cần bật 1 lần là các lần sau bấm 1 nút là xong.

---

## Tự động đồng bộ mỗi ngày (15 video dài ≥ 10 phút / kênh)

Mỗi ngày lúc **06:00 sáng (giờ Nhật) / 04:00 sáng (giờ Việt Nam)**, GitHub Actions workflow **[`.github/workflows/sync-feed.yml`](./.github/workflows/sync-feed.yml)** tự chạy [`scripts/sync_feed.py`](./scripts/sync_feed.py) để:
- Quét tất cả kênh trong [`config/channels.json`](./config/channels.json).
- Giữ đúng **15 video mới nhất dài từ 10 phút trở lên (`minDurationSeconds: 600`, `maxVideosPerChannel: 15`)** cho mỗi kênh — khi kênh ra video mới ≥ 10 phút, video cũ nhất tự động bị loại bỏ.
- Ghi kết quả vào **[`config/feed.json`](./config/feed.json)** để TV và Tablet tải cực nhanh chỉ trong 1 yêu cầu duy nhất (kèm nhãn thời lượng trên từng video).

---

## Cách thêm / xóa video và kênh trên GitHub

Chỉ cần sửa trực tiếp file **[`config/channels.json`](./config/channels.json)** trên GitHub, rồi mở app và bấm nút **Cập nhật** (hoặc mở lại app là tự đồng bộ ngầm).

### 1. Thêm video lẻ (`videos`)
Dán link video bất kỳ (không giới hạn số lượng). Có thể viết ngắn gọn dạng chuỗi hoặc kèm `title` / `group`:

```json
"videos": [
  "https://www.youtube.com/watch?v=VIDEO_ID",
  {
    "url": "https://www.youtube.com/watch?v=ArkvUowYr_A",
    "title": "Chasing Rainbows",
    "group": "Thomas & Friends"
  }
]
```

### 2. Thêm cả kênh YouTube (`channels`)
Tự lấy **15 video mới nhất** của kênh (miễn phí, không cần YouTube API Key) và tự ẩn Shorts khi `"allowShorts": false`:

```json
"channels": [
  {
    "name": "Thomas & Friends",
    "url": "https://www.youtube.com/@thomasandfriends",
    "icon": "🚂"
  },
  {
    "name": "Super Simple Songs",
    "url": "https://www.youtube.com/@SuperSimpleSongs",
    "icon": "🎵"
  }
]
```

*(Có thể dùng link `@handle`, link `/channel/UC...` hoặc điền trực tiếp `"channelId": "UC..."`.)*

### 3. Thêm Playlist (`playlists`)
Tự lấy **15 video** từ playlist công khai (lưu ý: không dùng link Mix/Radio dạng `list=RD...`):

```json
"playlists": [
  {
    "name": "Nhạc trước khi ngủ",
    "url": "https://www.youtube.com/playlist?list=PLxxxxxxxxxxxx",
    "icon": "🌙"
  }
]
```

### 4. Chặn riêng 1 video trong kênh (`blockedVideoIds`)
```json
"blockedVideoIds": [
  "VIDEO_ID_CAN_CHAN"
]
```

---

## Hướng dẫn dùng điều khiển Remote trên Android TV

| Phím trên Remote | Ngoài trang chủ | Khi đang xem video |
|---|---|---|
| **Lên / Xuống / Trái / Phải** | Chọn video, nhóm hoặc nút trên thanh đầu | **Khi ẩn thanh điều khiển:** Trái/Phải tua ±10s, Lên/Xuống hiện thanh điều khiển<br>**Khi hiện thanh điều khiển:** Di chuyển giữa nút Quay lại, nút Phát/Tua và danh sách Tiếp theo |
| **OK / Enter** | Mở video đang chọn | Tạm dừng / Phát tiếp (hoặc bấm nút đang chọn) |
| **Back** | Thoát ứng dụng | Quay lại danh sách video |
| **Play / Pause** | — | Tạm dừng / Phát tiếp |
| **Rewind / Fast Forward** | — | Tua lùi / tua tới 10 giây |
| **Next / Previous** | — | Chuyển video tiếp theo / trước đó |
