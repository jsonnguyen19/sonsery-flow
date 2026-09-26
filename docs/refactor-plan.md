# Sonsery Flow — Kế hoạch Refactor & Tách Logic Free/Pro

> Mục tiêu: Tái cấu trúc repo monolithic hiện tại để dễ dàng build 2 phiên bản (Free Open Source và Pro $39) từ cùng một nguồn code, đồng thời đảm bảo chất lượng và khả năng maintain lâu dài.
> Ngày tạo: 2026-09-26 · Phiên bản: v1.0

---

## 1. Định nghĩa ranh giới Free Edition (Open Source)

Dựa trên `free-edition.md` và `pricing-strategy.md`, bản Free sẽ bao gồm:

### 1.1 Giao diện Extension (UI)
Chỉ giữ lại **4 tab cốt lõi** trong `popup.html`:
- **Tab Flow:** Bật/tắt automation, pin tab AI, inject context, trạng thái bridge.
- **Tab Stats:** Thống kê số lượng payload chạy, ước tính token tiết kiệm.
- **Tab History:** Xem lại lịch sử payload/result (ring buffer ~100 items).
- **Tab Settings:** Cấu hình history cap, mobile token, thông tin phiên bản.

> **Ẩn hoàn toàn:** Tab Project, Terminal, Chat, Skills.

### 1.2 Adapters (Trình kết nối AI)
Chỉ giữ lại **3 adapter** trong `adapters/index.js`:
1. `chatgpt.js`
2. `claude.js`
3. `fallback.js`

> **Loại bỏ:** Gemini, DeepSeek, Qwen, Z.ai, Kimi, HuggingFace, Ptero, Duck, Arena, AI Studio.

### 1.3 Backend Python (`runctx/`)
Giữ nguyên **toàn bộ** vì backend là nền tảng chung:
- `watchctx.py`, `runctx_core.py`
- `runctx/bridge.py` (RPC Server)
- `runctx/handlers.py` (4 tool: shell, read, replace, write)
- `runctx/readonly.py` (10 tool đọc: git, list, tree, search...)
- `runctx/history.py`

### 1.4 Prompts
Chỉ giữ lại **1 prompt nền tảng**:
- `prompts/agentctx.txt`

> **Loại bỏ:** Toàn bộ skill prompts (`dev.txt`, `reviewer.txt`, `*-skill.txt`, v.v.).

### 1.5 Tính năng đặc biệt
- **Bridge RPC:** Giữ lại (cần cho Tab Project ở Pro và các script tự động hóa).
- **@Mention File:** Tạm ẩn hoặc chỉ hỗ trợ cơ bản nếu không làm phức tạp core.
- **Sub-run Manager:** Giữ lại (nằm trong backend CLI).

---

## 2. Chiến lược Tách Logic Files (Refactoring Structure)

Thay vì xóa file Pro sau khi clone, chúng ta sẽ tái cấu trúc repo private hiện tại thành 3 phần rõ ràng:

```
sonsery-flow/ (Private Repo)
├── core/                       # [FREE] Mã nguồn mở, dùng chung
│   ├── runctx/                 # Backend Python (MIT)
│   ├── runctx-extension/       # Extension Free
│   │   ├── adapters/           # chatgpt, claude, fallback
│   │   ├── services/           # payload-detector, rpc-client, watchers
│   │   ├── popup/              # flow, stats, settings, history, base UI
│   │   ├── manifest.json       # Chỉ 2 host permissions
│   │   └── popup.html          # Chỉ 4 tab Free
│   └── prompts/                # agentctx.txt
│
├── pro/                        # [PRO] Overlay riêng biệt
│   ├── adapters/               # 10 adapter còn lại
│   ├── popup/                  # project, terminal, chat, skills
│   ├── services/               # license.js, diff-preview-modal.js
│   ├── mention/                # @mention feature đầy đủ
│   └── prompts/                # dev, reviewer, skills...
│
└── scripts/                    # Build tools
    ├── build-free.sh           # Copy core/ → dist-free/
    ├── build-pro.sh            # Merge core/ + pro/ → dist-pro/
    └── sync-public.sh          # Sync core/ sang repo GitHub public
```

### Lợi ích:
1. **Rõ ràng:** File nào thuộc Free nằm gọn trong `core/`, file nào thuộc Pro nằm gọn trong `pro/`.
2. **Build nhanh:** Script chỉ việc copy folder, không cần parse hay merge code phức tạp.
3. **Test dễ dàng:** Chạy script build tương ứng và load vào Chrome để kiểm tra từng phiên bản.
4. **An toàn:** Khi push lên GitHub public, chỉ cần đảm bảo script `sync-public.sh` chỉ lấy nội dung từ `core/`.

---

## 3. Quy trình Refactor & Test (Investigate → Execute → Verify)

### Pha 1: Phân loại và Di chuyển File (Execute)
- [ ] Tạo folder `core/` và `pro/` ở root.
- [ ] Di chuyển toàn bộ `runctx/`, `scripts/`, `prompts/agentctx.txt` vào `core/`.
- [ ] Di chuyển `runctx-extension/` vào `core/` và bắt đầu lọc:
    - Giữ lại: `adapters/chatgpt|claude|fallback`, `services/payload-*|rpc-client`, `popup/flow|stats|settings|history`.
    - Cắt sang `pro/`: 10 adapter còn lại, `popup/project|terminal|chat|skills`, `services/license|diff-preview`, `mention/`.
- [ ] Tách `manifest.json` thành `core/manifest.json` và `pro/manifest-patch.json`.
- [ ] Tách `popup.html` thành `core/popup.html` (4 tab) và `pro/popup-fragment.html` (4 tab Pro).

### Pha 2: Viết Build Scripts (Execute)
- [ ] `scripts/build-free.sh`: Copy `core/runctx-extension` → `dist-free/`, inject `window.__RUNCTX_PLAN__ = 'free'`.
- [ ] `scripts/build-pro.sh`: Copy `core/` + overlay `pro/` → `dist-pro/`, inject `window.__RUNCTX_PLAN__ = 'pro'`.
- [ ] `scripts/sync-public.sh`: Tự động hóa việc đẩy `core/` sang repo GitHub public.

### Pha 3: Kiểm thử (Verify)
- [ ] **Test Free:** Load `dist-free/` → Chỉ thấy 4 tab → ChatGPT/Claude chạy loop OK → Không có file Pro trong source.
- [ ] **Test Pro:** Load `dist-pro/` → Thấy 8 tab → Nhập key valid → 13 adapter hoạt động → Multi-agent chạy OK.
- [ ] **Test Gate:** Xóa key ở bản Pro → Tab Pro ẩn đi → Về trạng thái giống bản Free.

---

## 4. Kết luận

Việc refactor này giúp đại ca:
1. Giữ được sự đơn giản của mô hình monolithic (code 1 chỗ).
2. Dễ dàng public source Free mà không lo lộ code Pro.
3. Có quy trình build và test rõ ràng cho cả 2 phiên bản.
4. Sẵn sàng cho việc bán Pro $39 với license gate chặt chẽ nhưng không làm phiền user Free.
