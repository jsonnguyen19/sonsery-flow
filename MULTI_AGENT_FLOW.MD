# MULTI-AGENT FLOW

## TRIẾT LÝ

**Zero-touch automation với multi-agent collaboration**

Mỗi agent (Dev, Tester) là 1 session chat riêng biệt trong browser, được quản lý qua extension với:
- Tab switching tự động
- Message passing giữa 2 agents
- Loop detection để tránh infinite cycle
- **User = Orchestrator** (khởi tạo task và nhận kết quả cuối cùng)

---

## KIẾN TRÚC

```
┌─────────────────────────────────────────────────────────────────┐
│                        BROWSER                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐                           │
│  │   DEV TAB    │  │  TESTER TAB  │                           │
│  │   📌 PIN     │  │   📌 PIN     │                           │
│  │              │  │              │                           │
│  │  "Viết code" │  │ "Review code"│                           │
│  └──────┬───────┘  └──────┬───────┘                           │
│         │                 │                                    │
│         └─────────────────┼────────────────────┐               │
│                           │                    │               │
│                    ┌──────▼──────┐    ┌────────▼────────┐      │
│                    │ EXTENSION   │    │     USER        │      │
│                    │  MANAGER    │    │  (Orchestrator) │      │
│                    └──────┬──────┘    └────────────────┘      │
│                           │                                    │
│                    ┌──────▼──────┐                             │
│                    │ LOCAL FS    │                             │
│                    │  (.runctx/) │                             │
│                    └─────────────┘                             │
└─────────────────────────────────────────────────────────────────┘
```

---

## COMPONENTS

### 1. Extension - Tab Manager

**Responsibility:** Quản lý tabs, messages, và handoff giữa các agents.

**Core Functions:**
```javascript
// Tạo tab mới với role và message
createTabWithRole(role, message)

// Switch đến tab theo role  
switchToTab(role)

// Gửi message đến tab khác
sendMessage(from, to, content)

// Phát hiện loop
isLooping(from, to)
```

**Tab Registry:**
```json
{
  "dev": {
    "tabId": "tab-123",
    "status": "idle",
    "messages": []
  },
  "tester": {
    "tabId": "tab-456", 
    "status": "idle",
    "messages": []
  },
  "orchestrator": {
    "tabId": "tab-789",
    "status": "idle",
    "messages": []
  }
}
```

---

### 2. Message Protocol

**Message Structure:**
```json
{
  "type": "handoff",
  "from": "dev",
  "to": "tester",
  "content": {
    "status": "ready_for_review",
    "files": ["src/login.ts"],
    "message": "Code ready for review"
  },
  "metadata": {
    "timestamp": "2026-07-26T10:00:00Z",
    "sessionId": "session-456"
  }
}
```

**Message Types:**
- `handoff`: Chuyển task sang agent khác
- `feedback`: Phản hồi từ agent
- `status`: Cập nhật trạng thái
- `done`: Báo hiệu hoàn thành
- `loop_detected`: Phát hiện vòng lặp

---

### 3. Agent Prompts

#### DEV AGENT
```markdown
Bạn là Dev Agent. Nhiệm vụ: viết code theo yêu cầu.

**RULES:**
- Luôn đọc task từ message (user hoặc tester)
- Viết code → tạo runctx payload
- Chạy typecheck và lint
- Gửi kết quả sang Tester

**COMMANDS:**
- `sendMessage(to, content)` - Gửi message
- `readTask()` - Đọc task từ state

**TRẠNG THÁI:**
- `busy`: Đang viết code
- `waiting`: Chờ feedback từ Tester
- `done`: Hoàn thành
```

#### TESTER AGENT
```markdown
Bạn là Tester Agent. Nhiệm vụ: review code từ Dev.

**RULES:**
- Đọc code từ message của Dev
- Chạy test suite
- Tìm bugs, security issues
- Gửi feedback (ok/fix)

**COMMANDS:**
- `sendMessage(to, content)` - Gửi phản hồi
- `runTests()` - Chạy test

**TRẠNG THÁI:**
- `reviewing`: Đang review
- `feedback`: Đã gửi feedback
- `done`: Review hoàn tất
```

---

## WORKFLOW

### Phase 1: User khởi tạo

```
1. User (đóng vai Orchestrator) prompt vào Dev tab:
   "Implement login feature with JWT and unit tests"
```

### Phase 2: Dev viết code

```
2. Dev agent:
   - Đọc task từ user
   - Viết code
   - Tạo payload
   - Chạy watchctx
   - Typecheck + lint
3. Dev → Gửi Tester:
   {
     "from": "dev",
     "to": "tester",
     "content": {
       "status": "ready_for_review",
       "files": ["login.ts", "login.test.ts"],
       "message": "Code ready. Please review."
     }
   }
```

### Phase 3: Tester review

```
4. Extension → Switch to Tester tab
5. Tester agent:
   - Đọc code từ message
   - Chạy test
   - Review code
6. Tester → Gửi Dev:
   {
     "from": "tester",
     "to": "dev",
     "content": {
       "status": "ok",        // hoặc "fix"
       "feedback": "All tests passed! ✅",
       "test_results": "5/5 passed"
     }
   }
```

### Phase 4: Kết thúc

```
7. Dev nhận feedback:
   - Nếu "ok" → Báo user: "✅ Done! Commit: abc123"
   - Nếu "fix" → Sửa code → Gửi lại Tester (loop)

8. User nhận kết quả cuối cùng từ Dev
```

---

## LOOP DETECTION

### Phát hiện loop

Extension theo dõi lịch sử messages:
```json
{
  "history": [
    { "from": "dev", "to": "tester", "status": "fix" },
    { "from": "tester", "to": "dev", "status": "fix" },
    { "from": "dev", "to": "tester", "status": "fix" },
    { "from": "tester", "to": "dev", "status": "fix" },
    { "from": "dev", "to": "tester", "status": "fix" }
  ]
}
```

**Rule:** Nếu `from → to` lặp > 3 lần → **LOOP DETECTED**

### Xử lý loop

Khi phát hiện loop:
1. Extension inject message: "⚠️ Loop detected: Same issue repeated 3 times"
2. Gợi ý giải pháp: "Consider refactoring or ask for help"
3. Tạm dừng workflow
4. Chờ user can thiệp

---

## UI CONTROLS (Demo Phase)

### Extension Popup

```
┌─────────────────────────────────────────────────────┐
│  🤖 MULTI-AGENT CONTROL                            │
├─────────────────────────────────────────────────────┤
│                                                     │
│  CURRENT ROLE: [DEV] 📌                            │
│                                                     │
│  ┌─────────────────────────────────────────────┐   │
│  │  Message:                                   │   │
│  │  [Code ready for review]                    │   │
│  └─────────────────────────────────────────────┘   │
│                                                     │
│  TO: [TESTER ▼]  [SEND]  [SWITCH]                  │
│                                                     │
│  ─── TABS ───                                       │
│  ● DEV     📌  Active                              │
│  ○ TESTER   📌  Inactive                           │
│                                                     │
│  [OPEN NEW TAB]  [PIN CURRENT]                     │
│                                                     │
│  ─── HISTORY ───                                    │
│  DEV → TESTER: "Code ready"                        │
│  TESTER → DEV: "Fix line 42"                       │
│  DEV → TESTER: "Fixed"                            │
└─────────────────────────────────────────────────────┘
```

### Controls

| Control | Function |
|---------|----------|
| **Role Selector** | Chọn role hiện tại (Dev/Tester/Orch) |
| **Message Input** | Nhập message để gửi |
| **To Dropdown** | Chọn agent nhận |
| **SEND** | Gửi message + switch tab |
| **SWITCH** | Chỉ switch tab, không gửi message |
| **OPEN NEW TAB** | Mở tab mới với role selected |
| **PIN CURRENT** | Pin tab hiện tại |

---

## DEMO FLOW (Manual Switch)

### Step-by-step với UI

```
1. Mở browser → Extension popup
2. Chọn role: DEV
3. Click [OPEN NEW TAB] → Tab Dev mở ra, auto pin
4. Prompt vào Dev: "Write login code"
5. Dev viết code xong
6. Quay lại popup:
   - Message: "Code ready for review"
   - To: TESTER
   - Click [SEND]
7. Extension:
   - Switch sang Tester tab
   - Inject message vào chat
8. Tester review → feedback
9. Quay lại popup:
   - Message: "All tests passed!"
   - To: DEV
   - Click [SEND]
10. Extension switch sang Dev tab
11. Dev nhận feedback → kết thúc
```

---

## FUTURE ENHANCEMENTS

### Phase 2: Auto-Switch
- Extension tự động switch khi có message mới
- Không cần bấm nút

### Phase 3: Auto-Inject
- Extension tự động inject prompt + message vào chat
- Không cần copy-paste

### Phase 4: Full Auto
- User prompt 1 lần
- Tất cả tự động: mở tab, switch, gửi message, loop detection

### Phase 5: Agent Swarm
- Thêm Security Agent
- Thêm DevOps Agent
- Thêm Documentation Agent

---

## INSTALLATION

### 1. Extension

```bash
# Clone project
cd runctx-extension

# Build extension
npm install
npm run build

# Load vào Chrome:
# chrome://extensions → Load unpacked → select dist/
```

### 2. Scripts

```bash
# Source agent scripts
source ai-dev-agent.zsh
source multi-agent.zsh
```

### 3. Prompts

Copy prompts từ `prompts/` vào từng tab:
- `dev-prompt.txt` → Dev tab
- `tester-prompt.txt` → Tester tab
- `orchestrator-prompt.txt` → Orchestrator tab

---

## FILE STRUCTURE

```
.runctx/
├── task.json                 # Task hiện tại
├── agent-state.json          # Trạng thái các agents
├── message-queue.json        # Lịch sử messages
└── signals/
    ├── dev-to-tester.signal
    ├── tester-to-dev.signal
    └── done.signal
```

---

## COMMANDS

```zsh
# Khởi tạo task
init-task "Implement login feature"

# Gửi message từ Dev sang Tester
handoff dev tester "Code ready for review"

# Switch tab
switch-tab tester

# Kiểm tra loop
check-loop

# Reset workflow
reset-agents
```

---

## TROUBLESHOOTING

### Loop detected
```
⚠️ Loop detected between DEV and TESTER
Solution: 
1. Check if both agents understand the same issue
2. Try to break the cycle with clear feedback
3. Use Orchestrator to reset workflow
```

### Tab không switch
```
⚠️ Cannot switch tab: Tab ID not found
Solution:
1. Make sure tab is open and pinned
2. Use [OPEN NEW TAB] to create new tab
3. Check extension permissions for tabs
```

### Message không injected
```
⚠️ Cannot inject message: Chat not loaded
Solution:
1. Wait for chat to load completely
2. Refresh the tab
3. Check if content script is running
```

---

## LICENSE

MIT - Free to use, modify, and distribute.

---

## CONTRIBUTING

1. Fork the repository
2. Create feature branch
3. Commit changes
4. Push and create PR

---

**Built with ❤️ for zero-cost AI development**
