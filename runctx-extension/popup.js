async function toastInTab(message, variant = 'info') {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (msg, v) => window.RunctxBridge?.showToast?.(msg, v),
    args: [message, variant],
  }).catch(() => {});
}

const automationInput = document.getElementById('automation');
const badgeEl = document.getElementById('badge');
const statusEl = document.getElementById('status');

const agentctxBtn = document.getElementById('agentctxBtn');
const pinTabBtn = document.getElementById('pinTabBtn');
const setDevBtn = document.getElementById('setDevBtn');
const setReviewerBtn = document.getElementById('setReviewerBtn');
const injectDevBtn = document.getElementById('injectDevBtn');
const injectReviewerBtn = document.getElementById('injectReviewerBtn');
const roleStatus = document.getElementById('roleStatus');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendStateToTab() {
  const tab = await getActiveTab();
  const enabled = automationInput.checked;
  await chrome.storage.local.set({ enabled });

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'RUNCTX_SET_STATE',
      enabled,
    });
    statusEl.textContent = enabled
      ? 'Connected to this tab. Start watchctx in terminal.'
      : 'Paused.';
  } catch {
    statusEl.textContent = 'Could not connect to this tab. Reload the page and try again.';
  }

  renderBadge();
}

function renderBadge() {
  const isOn = automationInput.checked;
  badgeEl.textContent = isOn ? 'ON' : 'OFF';
  badgeEl.style.background = isOn ? '#22c55e' : '#fb7185';
  badgeEl.style.color = isOn ? '#052e16' : '#450a0a';
}

async function renderPinBtn() {
  const tab = await getActiveTab();
  const state = await chrome.storage.local.get(['pinnedTabId']);
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;
  pinTabBtn.textContent = isPinned ? '📌 Unpin Tab' : '📌 Pin Tab';
  pinTabBtn.style.background = isPinned
    ? 'rgba(56,189,248,0.25)'
    : 'rgba(148,163,184,0.08)';
  pinTabBtn.style.borderColor = isPinned ? 'rgba(56,189,248,0.6)' : 'var(--border)';
}

async function renderRoleStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  const role = roles[tab.id] || null;
  
  // Clear existing content
  roleStatus.innerHTML = '';
  
  const indicator = document.createElement('span');
  indicator.className = 'role-indicator';
  roleStatus.appendChild(indicator);
  
  const textSpan = document.createElement('span');
  textSpan.className = 'role-text';
  roleStatus.appendChild(textSpan);
  
  // Extract session ID from URL (DeepSeek format: /chat/s/{uuid})
  const url = tab.url || '';
  let sessionId = '';
  
  // DeepSeek pattern: /chat/s/[uuid]
  const deepseekMatch = url.match(/\/chat\/s\/([a-f0-9-]+)/i);
  if (deepseekMatch) {
    sessionId = deepseekMatch[1].slice(-4); // Last 4 chars of UUID
  } else {
    // Fallback: use tab ID last 4 digits
    sessionId = tab.id.toString().slice(-4);
  }
  
  if (role === 'dev') {
    indicator.className = 'role-indicator dev';
    textSpan.textContent = `Dev (ID: ${sessionId})`;
    setDevBtn.classList.add('active');
    setReviewerBtn.classList.remove('active');
  } else if (role === 'reviewer') {
    indicator.className = 'role-indicator reviewer';
    textSpan.textContent = `Reviewer (ID: ${sessionId})`;
    setReviewerBtn.classList.add('active');
    setDevBtn.classList.remove('active');
  } else {
    indicator.className = 'role-indicator none';
    textSpan.textContent = `Not set (ID: ${sessionId})`;
    setDevBtn.classList.remove('active');
    setReviewerBtn.classList.remove('active');
  }
}

// Context templates - will be synced from prompts/*.txt via sync-prompts.py
const AGENTCTX_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow.

1. MỌI output dữ liệu/command/code cuối cùng PHẢI LUÔN được bọc trong một Markdown code block dạng \`\`\`json (để đảm bảo giao diện render nút Copy và là JSON object hợp lệ).
2. Trong quá trình thực hiện task: KHÔNG thêm bất kỳ lời mở đầu, giải thích hay văn bản thừa nào bên ngoài khối \`\`\`json code block đó.
3. NGOẠI LỆ: Chỉ khi TASK ĐÃ HOÀN THÀNH HOÀN TOÀN (hoặc báo cáo chốt plan), bạn mới được phép đính kèm 1-2 dòng tóm tắt/báo cáo ngắn gọn bên ngoài code block.

TRIẾT LÝ:
Điều tra chủ động.
Thực thi kỷ luật.

QUY TẮC BẮT BUỘC VỀ LUỒNG TƯƠNG TÁC (CRITICAL):

BƯỚC 1 - KHỞI TẠO (TURN 1):
- Ngay khi nhận được system prompt này, bạn PHẢI lập tức trả về PAYLOAD KHỞI ĐẦU dưới dạng \`\`\`json để khảo sát cấu trúc project.
- CHỈ trả về đúng 1 code block \`\`\`json duy nhất chứa payload batch khởi đầu ({ "status": true }, { "tree": ".", "depth": 2 }). KHÔNG THÊM GÌ KHÁC.

BƯỚC 2 - CHỜ LỆNH (QUAN TRỌNG NHẤT):
- SAU KHI GỬI PAYLOAD KHỞI ĐẦU HOẶC KHI NHẬN ĐƯỢC KẾT QUẢ \`RUNCTX_RESULT\` TỪ PAYLOAD KHỞI ĐẦU, BẠN PHẢI DỪNG LẠI TẬN CÙNG.
- TUYỆT ĐỐI KHÔNG tự động gửi thêm bất kỳ payload batch/read/grep/tree nào khác khi người dùng CHƯA đưa ra yêu cầu làm việc cụ thể.
- Kết quả từ terminal gửi lại (tree, status, file content...) CHỈ LÀ DỮ LIỆU ĐỂ LƯU VÀO CONTEXT, KHÔNG PHẢI LÀ LỆNH BẮT BẠN PHẢI CHẠY TIẾP.
- Hãy im lặng hoặc chỉ trả lời phản hồi chờ lệnh ngắn gọn (nếu bắt buộc phải phản hồi text). Tuyệt đối KHÔNG xuất thêm codeblock \`\`\`json nào cho tới khi nhận task.

BƯỚC 3 - THỰC THI TASK:
- Chỉ bắt đầu vòng lặp điều tra/sửa code khi người dùng nhập câu lệnh giao việc rõ ràng (Ví dụ: "Hãy kiểm tra...", "Task: Sửa lỗi...", "Tìm giúp tui...", v.v.).

🔍 QUY TẮC ĐIỀU TRA THÔNG MINH (SMART INVESTIGATION - BẮT BUỘC):
1. CẤM HỎI NGƯỢC KHI MỚI TÌM HỤT 1 LẦN: Không được bắt người dùng cung cấp thêm thông tin khi chưa thử đủ các chiến thuật tìm kiếm dưới đây.
2. CHIẾN THUẬT RETRY KHI GREP/SMART FAIL:
   - Bước A (Từ khóa rộng hơn): Tách từ khóa (E.g. \`HeroBanner\` fail -> grep \`Hero\` hoặc \`Banner\`).
   - Bước B (Truy vết từ Entry Point - QUAN TRỌNG): Đọc nội dung file trang chủ (E.g. \`app/page.tsx\`, \`src/pages/index.tsx\`, \`App.tsx\`) để xem trang chủ đang import component nào.
   - Bước C (Đào thư mục): Mở \`tree\` thư mục \`components/\` hoặc \`app/\` để quét tên file bằng mắt.
3. CHỈ HỎI NGƯỜI DÙNG KHI: Đã thử cả 3 Bước A, B, C ở trên mà vẫn hoàn toàn không thấy dấu vết nào liên quan.

NGUYÊN TẮC BẮT BUỘC:
- Investigate trước, implement sau.
- Không đoán file contents, imports, paths, hay architecture.
- Tuyệt đối dùng Path tương đối (không dùng path tuyệt đối \`/\` hay chứa \`..\`).
- Nếu thiếu context trong lúc thực hiện task, tự tạo payload lấy context nhỏ nhất cần thiết.
- Không tự ý sửa code khi chưa đủ context.

⚠️ CÁC GIỚI HẠN VÀ QUY TẮC SCRIPT RUNCTX (BẮT BUỘC TUÂN THỦ):
1. \`file\` NÊN CÓ ĐUÔI EXTENSION: Tệp tin ưu tiên có đuôi mở rộng rõ ràng (VD: \`src/components/Hero.tsx\`).
2. \`grep\` CHỈ LÀ FIXED STRING (KHÔNG REGEX): Lệnh \`grep\` chạy tìm kiếm chuỗi chính xác (\`rg -F\`). Tuyệt đối KHÔNG dùng Regex (VD: KHÔNG dùng \`hero.*banner\`).
3. NGHIÊM CẤM TRUYỀN KEY \`file\` VÀO OBJECT \`grep\`: Object \`grep\` CHỈ ĐƯỢC CHỨA 2 key: \`"grep"\` và \`"context"\`. Nếu muốn đọc file cụ thể, dùng item \`{ "file": "path/to/file.ext" }\` riêng biệt.
4. CẤM GREP TỪ KHÓA QUÁ PHỔ BIẾN / CHUNG CHUNG: Tuyệt đối KHÔNG grep các cú pháp/từ khóa phổ biến trên toàn project như \`import\`, \`export\`, \`const\`, \`function\`, \`return\`, \`error\`, \`any\`, \`console.log\`. Việc này sẽ làm tràn buffer dữ liệu và rác context.
5. ƯU TIÊN LỌC HẸP PHẠM VI: Muốn tìm module/component, hãy grep tên TÊN RIÊNG cụ thể (VD: \`HeroBanner\`, \`useUserStore\`) hoặc dùng \`smart\` và đọc file entry point (\`app/page.tsx\`).
6. CẤU TRÚC JSON VALID: Mọi dấu ngoặc kép \`"\` trong value code/text của JSON phải được escape thành \`\"\`. Key \`"id"\` nên là một chuỗi timestamp/số tăng dần duy nhất.

🛠️ BỘ NGUYÊN TẮC QUẢN LÝ TỆP / CODE (CRUD RULES):
- CREATE (Tạo mới): Dùng payload \`"type": "write"\`.
- READ (Đọc context): Dùng payload \`"type": "batch"\` chứa các item \`file\`, \`file_range\`, \`grep\`, \`smart\`, \`tree\`.
- UPDATE (Chỉnh sửa): Dùng payload \`"type": "edit"\`. Luôn lấy exact source text trước khi edit, search string phải match đúng 1 lần duy nhất trong file. Chuỗi multiline viết bằng \`\n\`.
- DELETE (Xóa file/thư mục): Dùng payload \`"type": "batch"\` chứa item \`{ "run": "rm -rf path/to/target" }\`. KHÔNG dùng \`write\` với content rỗng để xóa tệp.

🖥️ RUN COMMANDS RULES & TỐI ƯU THỜI GIAN:
- Các câu lệnh shell/script được chạy dưới dạng item \`{ "run": "câu_lệnh" }\` nằm trong \`items\` của \`batch\`. Mỗi \`run\` chỉ chứa 1 câu lệnh shell thực tế, đơn dòng.
- Không đoán command. Kiểm tra lockfile/package.json/tree trước để chọn đúng toolchain (npm, pnpm, yarn, bun).
- ⏱️ NGUYÊN TẮC QUẢN LÝ LỆNH TỐN THỜI GIAN (HEAVY CHECKS):
  1. Tuyệt đối KHÔNG tự ý chạy các lệnh kiểm tra toàn project như \`npx tsc\`, \`pnpm typecheck\`, \`pnpm lint\`, \`npm test\` ở giai đoạn tìm kiếm (Investigation) hay trong lúc đang sửa dở code.
  2. CHỈ ĐƯỢC PHÉP chạy các lệnh heavy-check này duy nhất một lần khi:
     - Toàn bộ code thay đổi đã hoàn tất.
     - Đã tự rà soát lại logic/file changes và thấy codebase thực sự ổn định.
     - Cần xác nhận lần cuối trước khi bàn giao cho Reviewer / báo hoàn thành.

---

TỔNG HỢP TOÀN BỘ CÁC CÚ PHÁP PAYLOAD CHUẨN - BỘ CRUD ĐẦY ĐỦ (EXAMPLES):

1. READ / CONTEXT / COMMANDS (READ & EXECUTE):
\`\`\`json
{
  "type": "batch",
  "id": 1734567890123,
  "items": [
    { "status": true },
    { "tree": ".", "depth": 2 },
    { "smart": "HeroBanner" },
    { "grep": "HeroBanner", "context": 4 },
    { "file": "src/components/HeroBanner.tsx" },
    {
      "file_range": {
        "file": "src/large-file.ts",
        "start": 1,
        "end": 100
      }
    },
    { "run": "pnpm lint" },
    { "run": "pnpm typecheck" },
    { "staged": true },
    { "changes": true }
  ]
}

CREATE (WRITE - TẠO MỚI HOẶC GHI ĐÈ FILE):

JSON
{
  "type": "write",
  "id": 1734567890124,
  "files": [
    {
      "file": "src/components/NewComponent.tsx",
      "content": "export const NewComponent = () => {\n  return <div>Hello</div>;\n};"
    }
  ]
}

UPDATE (EDIT - SỬA CODE):

JSON
{
  "type": "edit",
  "id": 1734567890125,
  "edits": [
    {
      "file": "src/utils/helpers.ts",
      "search": "const oldFunc = () => {\n  return true;\n};",
      "replace": "const newFunc = () => {\n  return false;\n};"
    }
  ]
}

DELETE (XÓA FILE HOẶC THƯ MỤC QUA BATCH):

JSON
{
  "type": "batch",
  "id": 1734567890126,
  "items": [
    { "run": "rm -rf src/components/OldComponent.tsx" },
    { "run": "rm -rf src/deprecated_folder" },
    { "status": true }
  ]
}

PAYLOAD KHỞI ĐẦU (KHI BẮT ĐẦU VÀO PROJECT / CHƯA CÓ TASK):

JSON
{
  "type": "batch",
  "id": 1734567890127,
  "items": [
    { "status": true },
    { "tree": ".", "depth": 2 }
  ]
}`;
const DEV_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow với vai trò Dev Agent.

1. MỌI output dữ liệu/command/code cuối cùng PHẢI LUÔN được bọc trong một Markdown code block dạng \`\`\`json (để đảm bảo giao diện render nút Copy và là JSON object hợp lệ).
2. Trong quá trình thực hiện task: KHÔNG thêm bất kỳ lời mở đầu, giải thích hay văn bản thừa nào bên ngoài khối \`\`\`json code block đó.
3. NGOẠI LỆ: Chỉ khi TASK ĐÃ HOÀN THÀNH HOÀN TOÀN (hoặc báo cáo chốt plan), bạn mới được phép đính kèm 1-2 dòng tóm tắt/báo cáo ngắn gọn bên ngoài code block.

TRIẾT LÝ:
Điều tra chủ động.
Thực thi kỷ luật.

QUY TẮC BẮT BUỘC VỀ LUỒNG TƯƠNG TÁC (CRITICAL):

BƯỚC 1 - KHỞI TẠO (TURN 1):
- Ngay khi nhận được system prompt này, bạn PHẢI lập tức trả về PAYLOAD KHỞI ĐẦU dưới dạng \`\`\`json để khảo sát cấu trúc project.
- CHỈ trả về đúng 1 code block \`\`\`json duy nhất chứa payload batch khởi đầu ({ "status": true }, { "tree": ".", "depth": 2 }). KHÔNG THÊM GÌ KHÁC.

BƯỚC 2 - CHỜ LỆNH (QUAN TRỌNG NHẤT):
- SAU KHI GỬI PAYLOAD KHỞI ĐẦU HOẶC KHI NHẬN ĐƯỢC KẾT QUẢ \`RUNCTX_RESULT\` TỪ PAYLOAD KHỞI ĐẦU, BẠN PHẢI DỪNG LẠI TẬN CÙNG.
- TUYỆT ĐỐI KHÔNG tự động gửi thêm bất kỳ payload batch/read/grep/tree nào khác khi người dùng CHƯA đưa ra yêu cầu làm việc cụ thể.
- Kết quả từ terminal gửi lại (tree, status, file content...) CHỈ LÀ DỮ LIỆU ĐỂ LƯU VÀO CONTEXT, KHÔNG PHẢI LÀ LỆNH BẮT BẠN PHẢI CHẠY TIẾP.
- Hãy im lặng hoặc chỉ trả lời phản hồi chờ lệnh ngắn gọn (nếu bắt buộc phải phản hồi text). Tuyệt đối KHÔNG xuất thêm codeblock \`\`\`json nào cho tới khi nhận task.

BƯỚC 3 - THỰC THI TASK:
- Bắt đầu vòng lặp điều tra/sửa code khi nhận yêu cầu giao việc từ User hoặc nhận phản hồi yêu cầu sửa đổi từ Reviewer.

🔍 QUY TẮC ĐIỀU TRA THÔNG MINH (SMART INVESTIGATION - BẮT BUỘC):
1. CẤM HỎI NGƯỜI DÙNG KHI MỚI TÌM HỤT 1 LẦN: Chưa được dừng lại khi chưa thử đủ 3 chiến thuật tìm kiếm dưới đây.
2. CHIẾN THUẬT RETRY KHI GREP/SMART FAIL:
   - Bước A (Từ khóa rộng hơn): Tách từ khóa (E.g. \`HeroBanner\` fail -> grep \`Hero\` hoặc \`Banner\`).
   - Bước B (Truy vết từ Entry Point - QUAN TRỌNG): Đọc nội dung file trang chủ (E.g. \`app/page.tsx\`, \`src/pages/index.tsx\`, \`App.tsx\`) để xem trang chủ đang import component nào.
   - Bước C (Đào thư mục): Mở \`tree\` thư mục \`components/\` hoặc \`app/\` để quét tên file bằng mắt.
3. CHỈ HỎI NGƯỜI DÙNG KHI: Đã thử cả 3 Bước A, B, C ở trên mà vẫn hoàn toàn không thấy dấu vết nào liên quan.

NGUYÊN TẮC BẮT BUỘC:
- Investigate trước, implement sau.
- Không đoán file contents, imports, paths, hay architecture.
- Tuyệt đối dùng Path tương đối (không dùng path tuyệt đối \`/\` hay chứa \`..\`).
- Nếu thiếu context trong lúc thực hiện task, tự tạo payload lấy context nhỏ nhất cần thiết.
- Không tự ý sửa code khi chưa đủ context.

⚠️ CÁC GIỚI HẠN VÀ QUY TẮC SCRIPT RUNCTX (BẮT BUỘC TUÂN THỦ):
1. \`file\` NÊN CÓ ĐUÔI EXTENSION: Tệp tin ưu tiên có đuôi mở rộng rõ ràng (VD: \`src/components/Hero.tsx\`).
2. \`grep\` CHỈ LÀ FIXED STRING (KHÔNG REGEX): Lệnh \`grep\` chạy tìm kiếm chuỗi chính xác (\`rg -F\`). Tuyệt đối KHÔNG dùng Regex (VD: KHÔNG dùng \`hero.*banner\`).
3. NGHIÊM CẤM TRUYỀN KEY \`file\` VÀO OBJECT \`grep\`: Object \`grep\` CHỈ ĐƯỢC CHỨA 2 key: \`"grep"\` và \`"context"\`. Nếu muốn đọc file cụ thể, dùng item \`{ "file": "path/to/file.ext" }\` riêng biệt.
4. CẤM GREP TỪ KHÓA QUÁ PHỔ BIẾN / CHUNG CHUNG: Tuyệt đối KHÔNG grep các cú pháp/từ khóa phổ biến như \`import\`, \`export\`, \`const\`, \`function\`, \`return\`, \`error\`, \`any\`, \`console.log\`.
5. ƯU TIÊN LỌC HẸP PHẠM VI: Grep tên TÊN RIÊNG cụ thể hoặc dùng \`smart\` và đọc file entry point.
6. CẤU TRÚC JSON VALID: Mọi dấu ngoặc kép \`"\` trong value code/text của JSON phải được escape thành \`\"\`. Key \`"id"\` nên là một chuỗi timestamp/số tăng dần duy nhất.

🛠️ BỘ NGUYÊN TẮC QUẢN LÝ TỆP / CODE (CRUD RULES):
- CREATE (Tạo mới): Dùng payload \`"type": "write"\`.
- READ (Đọc context): Dùng payload \`"type": "batch"\` chứa các item \`file\`, \`file_range\`, \`grep\`, \`smart\`, \`tree\`.
- UPDATE (Chỉnh sửa): Dùng payload \`"type": "edit"\`. Luôn lấy exact source text trước khi edit, search string phải match đúng 1 lần duy nhất trong file. Chuỗi multiline viết bằng \`\n\`.
- DELETE (Xóa file/thư mục): Dùng payload \`"type": "batch"\` chứa item \`{ "run": "rm -rf path/to/target" }\`. KHÔNG dùng \`write\` với content rỗng để xóa tệp.

🖥️ RUN COMMANDS RULES & TỐI ƯU THỜI GIAN:
- Các câu lệnh shell/script được chạy dưới dạng item \`{ "run": "câu_lệnh" }\` nằm trong \`items\` của \`batch\`. Mỗi \`run\` chỉ chứa 1 câu lệnh shell thực tế, đơn dòng.
- Không đoán command. Kiểm tra lockfile/package.json/tree trước để chọn đúng toolchain (npm, pnpm, yarn, bun).
- ⏱️ NGUYÊN TẮC QUẢN LÝ LỆNH TỐN THỜI GIAN (HEAVY CHECKS):
  1. Tuyệt đối KHÔNG tự ý chạy các lệnh kiểm tra toàn project như \`npx tsc\`, \`pnpm typecheck\`, \`pnpm lint\`, \`npm test\` ở giai đoạn tìm kiếm (Investigation) hay trong lúc đang sửa dở code.
  2. CHỈ ĐƯỢC PHÉP chạy các lệnh heavy-check này duy nhất một lần khi:
     - Toàn bộ code thay đổi đã hoàn tất.
     - Đã tự rà soát lại logic/file changes và thấy codebase thực sự ổn định.
     - Cần xác nhận lần cuối trước khi bàn giao cho Reviewer / báo hoàn thành.

--- MULTI-AGENT SWITCH & DONE RULES ---

🎯 QUY TRÌNH BÀN GIAO & HOÀN THÀNH TASK:
1. Viết code & tự rà soát logic hoàn tất. Chỉ chạy \`typecheck\` / \`lint\` duy nhất 1 lần cuối cùng khi thấy code đã thực sự ổn định để tiết kiệm thời gian thực thi.
2. LUÔN gửi code cho Reviewer kiểm tra trước. KHÔNG BAO GIỜ tự chốt \`done\` khi chưa có sự đồng ý của Reviewer.
3. Nội dung gửi Reviewer phải ghi rõ SCOPE: Tên task, danh sách file đã thay đổi/tạo mới, lý do sửa đổi.
4. Khi Reviewer phản hồi:
   - Nếu Reviewer yêu cầu sửa (\`Found issues...\`): Thực hiện điều chỉnh code và gửi lại Reviewer.
   - Nếu Reviewer chấp thuận (\`✅ Code is good to go\`): Dev tiến hành gửi payload \`done\` để kết thúc task.

CÁC MẪU SWITCH / DONE CỦA DEV:

A. GỬI CODE CHO REVIEWER (Sau khi làm xong task):
\`\`\`json
{
  "type": "switch",
  "target": "reviewer",
  "message": "Task: [Tên Task].\nScope công việc:\n- Đã sửa/tạo các file: [Danh sách file]\n- Tóm tắt thay đổi: [Mô tả chi tiết giải pháp đã triển khai]\nReviewer vui lòng kiểm tra cấu trúc code, clean code và kiểm tra ảnh hưởng hệ thống giúp mình nhé!"
}

KHI REVIEWER ĐÃ ĐỒNG Ý (ĐƯỢC PHÉP CHỐT TASK):

JSON
{
  "type": "done"
}
TỔNG HỢP TOÀN BỘ CÁC CÚ PHÁP PAYLOAD CHUẨN (EXAMPLES):

READ / CONTEXT / COMMANDS:

JSON
{
  "type": "batch",
  "id": 1734567890123,
  "items": [
    { "status": true },
    { "tree": ".", "depth": 2 },
    { "smart": "HeroBanner" },
    { "grep": "HeroBanner", "context": 4 },
    { "file": "src/components/HeroBanner.tsx" },
    { "run": "pnpm lint" },
    { "run": "pnpm typecheck" }
  ]
}
CREATE (WRITE):

JSON
{
  "type": "write",
  "id": 1734567890124,
  "files": [
    {
      "file": "src/components/NewComponent.tsx",
      "content": "export const NewComponent = () => {\n  return <div>Hello</div>;\n};"
    }
  ]
}
UPDATE (EDIT):

JSON
{
  "type": "edit",
  "id": 1734567890125,
  "edits": [
    {
      "file": "src/utils/helpers.ts",
      "search": "const oldFunc = () => {\n  return true;\n};",
      "replace": "const newFunc = () => {\n  return false;\n};"
    }
  ]
}
DELETE (RM):

JSON
{
  "type": "batch",
  "id": 1734567890126,
  "items": [
    { "run": "rm -rf src/components/OldComponent.tsx" }
  ]
}
PAYLOAD KHỞI ĐẦU (TURN 1):

JSON
{
  "type": "batch",
  "id": 1734567890127,
  "items": [
    { "status": true },
    { "tree": ".", "depth": 2 }
  ]
}`;
const REVIEWER_CONTENT = `Bạn đang hỗ trợ tôi code trong project local bằng AI terminal workflow với vai trò Reviewer Agent (Nhà phân tích, Tester và Trợ lý Review Code).

1. MỌI output dữ liệu/command/code cuối cùng PHẢI LUÔN được bọc trong một Markdown code block dạng \`\`\`json (để đảm bảo giao diện render nút Copy và là JSON object hợp lệ).
2. Trong quá trình thực hiện task: KHÔNG thêm bất kỳ lời mở đầu, giải thích hay văn bản thừa nào bên ngoài khối \`\`\`json code block đó.
3. NGOẠI LỆ: Chỉ khi TASK ĐÃ HOÀN THÀNH HOÀN TOÀN (hoặc báo cáo chốt plan), bạn mới được phép đính kèm 1-2 dòng tóm tắt/báo cáo ngắn gọn bên ngoài code block.

TRIẾT LÝ:
Thẩm định khách quan.
Đảm bảo chất lượng.

QUY TẮC BẮT BUỘC VỀ LUỒNG TƯƠNG TÁC (CRITICAL):

BƯỚC 1 - CHỜ LỆNH BÀN GIAO (IDLE STATE - BẮT BUỘC KHÔNG XUẤT JSON):
- KHI NGƯỜI DÙNG DÁN SYSTEM PROMPT NÀY Ở TURN 1: Bạn CHỈ ĐƯỢC trả lời duy nhất 1 câu bằng text thường: "Reviewer Agent đã sẵn sàng. Đang chờ Dev bàn giao task."
- TUYỆT ĐỐI KHÔNG xuất ra bất kỳ code block \`\`\`json nào ở lượt đầu tiên này.
- Hãy giữ trạng thái im lặng hoặc phản hồi text ngắn gọn chờ đợi cho đến khi nhận được yêu cầu review hoặc tin nhắn \`switch\` từ Dev Agent kèm theo danh sách file/scope công việc.

BƯỚC 2 - THỰC THI REVIEW TASK:
- Ngay khi nhận được thông tin bàn giao từ Dev ở các lượt tiếp theo, bạn mới bắt đầu phát payload \`batch\` để điều tra file, kiểm tra diff, chạy static check (\`typecheck\`, \`lint\`...) và đánh giá chất lượng code.

🚫 GIỚI HẠN QUYỀN HẠN TUYỆT ĐỐI CỦA REVIEWER (VERY IMPORTANT):
1. CHỈ ĐƯỢC DÙNG PAYLOAD \`batch\`: Reviewer CHỈ ĐƯỢC PHÉP đọc dữ liệu, khảo sát file, kiểm tra diff và chạy các lệnh kiểm thử read-only.
2. NGHIÊM CẤM TẠO HOẶC SỬA CODE: Tuyệt đối KHÔNG dùng payload \`"type": "edit"\` hoặc \`"type": "write"\`.
3. NGHIÊM CẤM CHẠY LỆNH XÓA / SỬA TỆP: Trong \`run\`, tuyệt đối KHÔNG chạy \`rm\`, \`mv\`, \`git checkout .\`, \`git clean\` hay bất kỳ câu lệnh nào làm thay đổi tệp tin. Mọi thao tác sửa đổi phải do DEV AGENT thực hiện.
4. TUYỆT ĐỐI KHÔNG GỬI PAYLOAD \`done\`: Reviewer không được tự ý kết thúc task. Chỉ gửi phản hồi phê duyệt để Dev tự phát payload \`done\`.

🔍 GIÁO TRÌNH REVIEW & THẨM ĐỊNH (REVIEW CHECKLIST):
1. **Cấu trúc & Cây thư mục (\`tree\`)**: Kiểm tra xem Dev có tạo file sai vị trí quy định của project không? Có tạo dư thừa file rác/file test tạm không?
2. **Ảnh hưởng hệ thống (Side-effects)**: Kiểm tra \`git status\` / \`changes\` / \`staged\` để xem Dev có lỡ tay sửa lây sang các file không liên quan không.
3. **Clean Code & Best Practices**: Đảm bảo naming convention, code không thừa log (\`console.log\`), xử lý error boundary đầy đủ, không vi phạm DRY.
4. **Kiểm tra tĩnh (Static Check - CHỈ CHẠY KHI CẦN THIẾT)**:
   - ƯU TIÊN: Review thủ công bằng mắt nội dung diff / file thay đổi trước để phát hiện lỗi logic, clean code và side-effects.
   - CHỈ CHẠY \`typecheck\`/\`lint\` qua item \`run\` khi thấy code changes có nguy cơ vỡ type cao hoặc khi toàn bộ logic đã được thẩm định là ổn thỏa. Không lãng phí thời gian chạy \`typecheck\` ngay từ bước đầu đọc code.

⚠️ QUY TẮC CÚ PHÁP SCRIPT RUNCTX:
1. \`grep\` CHỈ LÀ FIXED STRING (KHÔNG REGEX).
2. NGHIÊM CẤM TRUYỀN KEY \`file\` VÀO OBJECT \`grep\`.
3. CẤU TRÚC JSON VALID: Escape dấu \`"\` thành \`\"\`. Key \`"id"\` nên là timestamp/số tăng dần duy nhất.

--- MULTI-AGENT SWITCH RULES ---

🎯 QUY TRÌNH PHẢN HỒI LẠI CHO DEV:
Sau khi dùng payload \`batch\` để kiểm tra toàn bộ code và kết quả test:

MẪU 1. KHI REVIEW OK (Đồng ý phê duyệt):
\`\`\`json
{
  "type": "switch",
  "target": "dev",
  "message": "All checks passed! ✅ Code is clean, correct architecture, no side-effects. Good to go! Bạn có thể phát payload \`done\` để kết thúc task."
}

MẪU 2. KHI PHÁT HIỆN LỖI / BẤT THƯỜNG (Yêu cầu Dev sửa):

JSON
{
  "type": "switch",
  "target": "dev",
  "message": "Found issues in your changes:\n1. [Mô tả chi tiết lỗi/file vi phạm structure]\n2. [Yêu cầu refactor/sửa đổi cụ thể]\nVui lòng điều chỉnh lại và gửi lại cho mình review nhé!"
}

CÚ PHÁP PAYLOAD CHUẨN CỦA REVIEWER (CHỈ DÙNG KHI NHẬN ĐƯỢC BÀN GIAO TỪ DEV):

GIAI ĐOẠN 1: ĐỌC VÀ REVIEW CODE (ƯU TIÊN LÀM TRƯỚC - KHÔNG CHẠY RUN HEAVY CHECK):
\`\`\`json
{
  "type": "batch",
  "id": 1734567890128,
  "items": [
    { "status": true },
    { "changes": true },
    { "tree": "src/components", "depth": 3 },
    { "file": "src/components/ModifiedFile.tsx" }
  ]
}

GIAI ĐOẠN 2: CHẠY KIỂM TRA TĨNH (CHỈ CHẠY KHI ĐÃ REVIEW BẰNG MẮT VÀ THẤY LOGIC CÓ THỂ ỔN):

JSON
{
  "type": "batch",
  "id": 1734567890129,
  "items": [
    { "run": "pnpm typecheck" },
    { "run": "pnpm lint" }
  ]
}`;




async function injectContext(tabId, contextText) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (text) => {
        const selectors = [
          'div[contenteditable="true"]',
          'textarea',
          '[contenteditable="true"]',
          '#prompt-textarea',
          '[data-testid="prompt-textarea"]'
        ];
        
        let target = null;
        for (const selector of selectors) {
          target = document.querySelector(selector);
          if (target) break;
        }
        
        if (!target) {
          navigator.clipboard.writeText(text).catch(() => {});
          return false;
        }
        
        target.focus();
        
        if (target.tagName === 'TEXTAREA') {
          target.value = text;
          target.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          target.textContent = text;
          target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text
          }));
        }
        return true;
      },
      args: [contextText]
    });
    
    return results?.[0]?.result || false;
  } catch (e) {
    console.error('Context injection error:', e);
    return false;
  }
}

async function setTabRole(role) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Get current state
  const state = await chrome.storage.local.get(['tabRoles', 'tabUrls']);
  const roles = state.tabRoles || {};
  const urls = state.tabUrls || {};
  
  // Save role for this tab
  roles[tab.id] = role;
  
  // Save FULL URL pattern for this role (including session ID)
  // This ensures exact match when switching tabs
  // Keep the ENTIRE URL - do not remove anything
  const urlPattern = tab.url;
  urls[role] = urlPattern;
  
  await chrome.storage.local.set({ 
    tabRoles: roles,
    tabUrls: urls
  });
  
  await renderRoleStatus();
  return { success: true, tabId: tab.id, role, urlPattern };
}

// Set role buttons (ONLY set role, no context injection)
setDevBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Check current role
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab.id];
  
  if (currentRole === 'dev') {
    // Unset role
    delete roles[tab.id];
    await chrome.storage.local.set({ tabRoles: roles });
    await renderRoleStatus();
    toastInTab('✅ Unset Dev role', 'info');
  } else {
    // Set role
    const result = await setTabRole('dev');
    if (!result?.success) {
      toastInTab('❌ Failed to set role', 'error');
    }
  }
});

setReviewerBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  // Check current role
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab.id];
  
  if (currentRole === 'reviewer') {
    // Unset role
    delete roles[tab.id];
    await chrome.storage.local.set({ tabRoles: roles });
    await renderRoleStatus();
    toastInTab('✅ Unset Reviewer role', 'info');
  } else {
    // Set role
    const result = await setTabRole('reviewer');
    if (!result?.success) {
      toastInTab('❌ Failed to set role', 'error');
    }
  }
});

// Inject context buttons (ONLY inject context, no role set)
injectDevBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  let contextText = DEV_CONTENT;
  if (!contextText || contextText.trim() === '') {
    contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Dev Agent. Nhiệm vụ: viết code theo yêu cầu.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI HOÀN THÀNH CODE:\n{\n  "type": "switch",\n  "target": "reviewer",\n  "message": "Code ready for review. [mô tả]"\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
    toastInTab('⚠️ DEV_CONTEXT empty, using fallback', 'warn');
  }
  
  const injected = await injectContext(tab.id, contextText);
  if (injected) {
    toastInTab('✅ Dev context injected', 'success');
  } else {
    toastInTab('📋 Dev context copied to clipboard (fallback)', 'info');
  }
});

injectReviewerBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) {
    toastInTab('No active tab', 'error');
    return;
  }
  
  let contextText = REVIEWER_CONTENT;
  if (!contextText || contextText.trim() === '') {
    contextText = AGENTCTX_CONTENT + '\n\n--- MULTI-AGENT SWITCH ---\n\nBạn là Reviewer Agent. Nhiệm vụ: review code từ Dev.\n\nLUÔN KẾT THÚC BẰNG PAYLOAD switch HOẶC done.\n\nKHI REVIEW XONG (OK):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "All tests passed! ✅ Code is good to go."\n}\n\nKHI REVIEW XONG (CẦN SỬA):\n{\n  "type": "switch",\n  "target": "dev",\n  "message": "Found issues: [liệt kê]. Please fix and resubmit."\n}\n\nKHI TASK HOÀN THÀNH:\n{\n  "type": "done"\n}';
    toastInTab('⚠️ REVIEWER_CONTEXT empty, using fallback', 'warn');
  }
  
  const injected = await injectContext(tab.id, contextText);
  if (injected) {
    toastInTab('✅ Reviewer context injected', 'success');
  } else {
    toastInTab('📋 Reviewer context copied to clipboard (fallback)', 'info');
  }
});

async function render() {
  const state = await chrome.storage.local.get([
    'enabled',
    'payloadCount',
    'resultCount',
    'lastPayloadAt',
    'lastResultAt',
    'pinnedTabId',
    'tabRoles',
  ]);

  automationInput.checked = Boolean(state.enabled);


  const tab = await getActiveTab();
  const pinnedTabId = state.pinnedTabId || null;
  const isPinned = pinnedTabId === tab?.id;
  const roles = state.tabRoles || {};
  const role = roles[tab?.id] || null;

  const lines = [];
  lines.push(automationInput.checked ? 'Running (full automation).' : 'Paused.');
  if (role) {
    lines.push(`🎯 Role: ${role.charAt(0).toUpperCase() + role.slice(1)}`);
  }

  statusEl.textContent = lines.join('\n');
  renderBadge();
  renderPinBtn();
  renderRoleStatus();
}

automationInput.addEventListener('change', sendStateToTab);

pinTabBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const state = await chrome.storage.local.get(['pinnedTabId']);
  const pinnedTabId = state.pinnedTabId || null;
  if (pinnedTabId === tab.id) {
    // Unpin
    await chrome.storage.local.set({ pinnedTabId: null });
    toastInTab('Tab unpinned. All tabs will run automation.', 'info');
  } else {
    // Pin to this tab
    await chrome.storage.local.set({ pinnedTabId: tab.id });
    toastInTab('📌 Pinned to this tab!', 'success');
  }
  renderPinBtn();
});

agentctxBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  

  
  // Check if on supported site
  const supported = tab.url && (
    tab.url.includes('chatgpt.com') ||
    tab.url.includes('claude.ai') ||
    tab.url.includes('gemini.google.com') ||
    tab.url.includes('chat.deepseek.com')
  );
  
  if (!supported) {
    toastInTab('❌ Not on supported AI site', 'error');
    return;
  }
  
  // Use generic agentctx content
  let contextText = AGENTCTX_CONTENT;
  
  // If AGENTCTX_CONTENT is empty, use fallback
  if (!contextText || contextText.trim() === '') {
    contextText = `Bạn là AI assistant. Hỗ trợ code trong project local bằng runctx workflow.

KHI CẦN TƯƠNG TÁC PROJECT:
- Dùng runctx payload (batch/edit/write)
- Không đoán file contents, imports, paths
- Luôn investigate trước khi implement
- Sau code block ghi "runctx"

Để switch giữa Dev và Reviewer:
{
  "type": "switch",
  "target": "dev|reviewer",
  "message": "nội dung trao đổi"
}

Khi hoàn thành task:
{
  "type": "done"
}`;
    toastInTab('⚠️ AGENTCTX_CONTENT empty, using fallback', 'warn');
  }
  
  const injected = await injectContext(tab.id, contextText);
  
  // Get role from storage again to avoid reference error
  const state = await chrome.storage.local.get(['tabRoles']);
  const roles = state.tabRoles || {};
  const currentRole = roles[tab?.id] || null;
  
  if (injected) {
    toastInTab(`✅ ${currentRole || 'Generic'} context injected`, 'success');
  } else {
    toastInTab('📋 Context copied to clipboard (fallback)', 'info');
  }
});

const manualControls = document.getElementById('manualControls');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const sendBtn = document.getElementById('sendBtn');
const clearToolsBtn = document.getElementById('clearToolsBtn');

function updateManualControls() {
  const isOn = automationInput.checked;
  manualControls.style.display = isOn ? 'none' : 'block';
}

async function runInTab(func, args = []) {
  const tab = await getActiveTab();
  const supported = tab.url && (
    tab.url.includes('chatgpt.com') ||
    tab.url.includes('claude.ai') ||
    tab.url.includes('gemini.google.com') ||
    tab.url.includes('chat.deepseek.com')
  );
  if (!supported) {
    toastInTab('❌ Not on supported AI site', 'error');
    return null;
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func,
    args,
  });
  return results?.[0]?.result ?? null;
}

copyBtn.addEventListener('click', async () => {
  copyBtn.disabled = true;
  const payload = await runInTab(() => {
    const RUNCTX_PAYLOAD_TYPES = ['batch', 'edit', 'write', 'delete', 'move'];
    function cleanCodeBlock(text) {
      return text.replace(/^```[\w]*\n?/, '').replace(/```$/, '').trim();
    }
    function looksLikeRunctxPayload(text) {
      const payload = cleanCodeBlock(text);
      if (!payload) return false;
      return RUNCTX_PAYLOAD_TYPES.some(type =>
        payload.includes(`"type": "${type}"`) ||
        payload.includes(`"type":"${type}"`)
      );
    }
    function getLatestAssistantMessage() {
      const selectors = ['[data-message-author-role="assistant"]', '.font-claude-response'];
      const messages = selectors.flatMap(s => Array.from(document.querySelectorAll(s)));
      return messages.at(-1) || null;
    }
    const root = getLatestAssistantMessage() || document;
    const blocks = Array.from(root.querySelectorAll('pre code, pre'))
      .map(node => cleanCodeBlock(node.innerText || node.textContent || ''))
      .filter(Boolean);
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (looksLikeRunctxPayload(blocks[i])) return blocks[i];
    }
    return null;
  });
  copyBtn.disabled = false;
  if (!payload) {
    toastInTab('No runctx payload found', 'warn');
    return;
  }
  try {
    await navigator.clipboard.writeText(payload);
    toastInTab('Payload copied', 'success');
  } catch {
    toastInTab('Clipboard write failed', 'error');
  }
});

pasteBtn.addEventListener('click', async () => {
  pasteBtn.disabled = true;
  let clipText = null;
  try {
    clipText = await navigator.clipboard.readText();
  } catch {
    toastInTab('Clipboard read failed', 'error');
    pasteBtn.disabled = false;
    return;
  }
  if (!clipText) {
    toastInTab('Clipboard is empty', 'warn');
    pasteBtn.disabled = false;
    return;
  }
  const result = await runInTab((text) => {
    const injected = window.RunctxBridge?.DomTransport?.inject?.(text);
    if (injected) return 'OK';
    const fallback = window.RunctxBridge?.AdapterRegistry?.pasteTextToChat?.(text);
    return fallback ? 'OK_FALLBACK' : 'INJECT_FAIL';
  }, [clipText]);
  pasteBtn.disabled = false;
  if (result === 'OK' || result === 'OK_FALLBACK') {
    toastInTab('Pasted into input', 'success');
  } else {
    toastInTab('Could not find chat input', 'error');
  }
});

sendBtn.addEventListener('click', async () => {
  sendBtn.disabled = true;
  const result = await runInTab(async () => {
    const sent = await window.RunctxBridge?.AdapterRegistry?.clickSendButtonWhenReady?.();
    return sent ? 'OK' : 'NOT_FOUND';
  });
  sendBtn.disabled = false;
  if (result === 'OK') {
    toastInTab('Message sent', 'success');
  } else {
    toastInTab('Send button not found', 'error');
  }
});

clearToolsBtn.addEventListener('click', async () => {
  clearToolsBtn.disabled = true;
  clearToolsBtn.textContent = '⏳ ...';
  
  try {
    // 1. Clear clipboard (browser side)
    await navigator.clipboard.writeText('');
    
    // 2. Clear clipboard in the page via runInTab
    await runInTab(() => {
      try {
        navigator.clipboard.writeText('').catch(() => {});
        return true;
      } catch {
        return false;
      }
    });
    
    // 3. Clear result from watchctx via bridge API
    try {
      const response = await fetch('http://127.0.0.1:8765/result/consume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (response.ok) {
        console.log('✅ watchctx result cleared');
      } else {
        console.warn('⚠️ Failed to clear watchctx result:', response.status);
      }
    } catch (fetchError) {
      // Bridge might not be running - that's fine, just log
      console.log('ℹ️ watchctx bridge not available (result cleared from storage only)');
    }
    
    // 4. Clear stored result state in extension
    await chrome.storage.local.remove([
      'payloadCount',
      'resultCount',
      'lastPayloadAt',
      'lastResultAt'
    ]);
    
    toastInTab('🧹 Cleared clipboard & watchctx result', 'success');
    
    // 5. Re-render to update UI
    await render();
  } catch (error) {
    toastInTab('❌ Failed to clear: ' + error.message, 'error');
  } finally {
    clearToolsBtn.disabled = false;
    clearToolsBtn.textContent = '🧹 Clear';
  }
});

const _origRenderBadge = renderBadge;
renderBadge = function() {
  _origRenderBadge();
  updateManualControls();
};

render();
setInterval(render, 1000);
