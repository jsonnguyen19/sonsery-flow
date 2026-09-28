# 2. Storage, key format & pricing

> **Cụm tài liệu:** `split-*`. File này mô tả storage shape (license),
> key format và giá bán Pro.
>
> Đọc `split-0-overview.md` trước để hiểu bối cảnh.

---

## 6. Storage shape

> **Hiện trạng:** Pro repo **không có** runtime plan gate, nên storage
> không còn `currentPlan`. License subsystem đang được để lại cho đợt
> relaunch Pro (xem `split-5-checklist.md` P1).
>
> Shape bên dưới là **dự kiến** cho license subsystem mới — sẽ được dùng
> lại khi relaunch. Trong đợt này, Pro repo không đọc/ghi storage license.

```json
{
  "license": {
    "key": "SF-PR-xxxx-xxxx",
    "instanceId": "uuid-v4-per-machine",
    "status": "active",
    "lastCheck": 1234567890000,
    "expiresAt": null
  }
}
```

| `status` | Ý nghĩa |
|---|---|
| `active` | Key hợp lệ, đang dùng |
| `expired` | Maintenance hết hạn — vẫn dùng Pro cũ, disable auto-update |
| `invalid` | Key sai / bị revoke → hiện warning (không downgrade gì cả vì Pro repo đã là Pro) |

> **Không còn `currentPlan`.** Pro repo luôn là Pro; Community repo là bản
> build riêng. Không có switch plan runtime.

---

## 7. Key format

| Prefix | Loại | Expire |
|---|---|---|
| `SF-PR-` | Pro vĩnh viễn | Không |
| `SF-MT-` | Maintenance (update sau năm 1) | 1 năm |
| `SF-POC-` | Demo/test | 30–90 ngày |

---

## 8. Giá & bán hàng

- **Pro $39 one-time**, max 3 máy. Không subscription.
- **Maintenance $15/năm** (optional) — minor update + adapter fix sau năm đầu.
- **Major Upgrade $29** (optional) — lên v2.0.
- Bản cũ không bao giờ bị brick khi hết maintenance.
- Tăng lên $59 sau 1000 sales — early adopter giữ $39 trọn đời.
- Bán qua **Gumroad** + license API **LemonSqueezy**.
- Refund 14 ngày nếu lỗi kỹ thuật phía tool.

---

## Đọc tiếp

→ `split-3-workflow.md` — quy trình split/sync repo Community.
