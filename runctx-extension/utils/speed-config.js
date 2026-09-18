// ============================================================
// SPEED CONFIG — SINGLE SOURCE OF TRUTH
// ============================================================
// ⚠️ ĐÂY LÀ NGUỒN DUY NHẤT định nghĩa speed factors.
// Mọi nơi (content script, popup, background/service worker) đều đọc
// từ window.__RUNCTX_SPEED__ thay vì hardcode bản sao riêng.
//
// Ý nghĩa: hệ số nhân thời gian (ms multiplier).
//   slow     = 3.0  -> chậm gấp 2 lần normal
//   normal   = 1.5  -> baseline
//   fast     = 0.5  -> nhanh gấp 3 lần normal
//   veryFast = 0    -> BYPASS speed, bỏ mọi delay, send ngay
//
// LƯU Ý: veryFast = 0 là sentinel đặc biệt. Mọi logic dùng SPEED_FACTORS
// phải tôn trọng giá trị 0 (không được fallback về default vì 0 là falsy).
// Nếu muốn đổi, CHỈ sửa file này.

(function (global) {
  const SPEED_FACTORS = {
    slow: 3.0,
    normal: 1.5,
    fast: 0.5,
    veryFast: 0,
  };

  const DEFAULT_SPEED_MODE = "normal";

  function normalizeSpeedMode(mode) {
    // Dùng hasOwnProperty để không bị nhầm bởi giá trị falsy (0).
    return Object.prototype.hasOwnProperty.call(SPEED_FACTORS, mode) ? mode : DEFAULT_SPEED_MODE;
  }

  function getSpeedFactorFromMode(mode) {
    return SPEED_FACTORS[normalizeSpeedMode(mode)];
  }

  // True nếu mode là bypass (không áp dụng speed, bỏ mọi delay).
  function isBypass(mode) {
    return getSpeedFactorFromMode(mode) === 0;
  }

  // Base delay (ms) giữa result inject xong và auto-send, trước khi scale.
  // Dùng để giãn nhịp gửi request, giảm rate limit.
  const RESULT_TO_SEND_BASE_MS = 800;

  global.__RUNCTX_SPEED__ = {
    SPEED_FACTORS,
    DEFAULT_SPEED_MODE,
    normalizeSpeedMode,
    getSpeedFactorFromMode,
    isBypass,
    RESULT_TO_SEND_BASE_MS,
  };
})(typeof window !== "undefined" ? window : self);
