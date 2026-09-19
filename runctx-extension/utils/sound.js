window.__RUNCTX__ = window.__RUNCTX__ || {};

// Path trong extension → resolve thành chrome-extension://<id>/assets/sounds/ding.wav
const RESULT_SOUND_PATH = "assets/sounds/ding.wav";

// Cache 1 Audio instance để tránh tạo mới mỗi lần phát (giảm GC + cho phép replay).
let _resultAudio = null;

function getResultAudio() {
  if (_resultAudio) return _resultAudio;
  try {
    const url = chrome.runtime.getURL(RESULT_SOUND_PATH);
    _resultAudio = new Audio(url);
    _resultAudio.preload = "auto";
    _resultAudio.addEventListener("error", () => {
      console.warn("[sound] failed to load", RESULT_SOUND_PATH);
    });
  } catch (e) {
    console.warn("[sound] cannot create Audio:", e);
    _resultAudio = null;
  }
  return _resultAudio;
}

window.__RUNCTX__.shouldPlayResultSound = async function () {
  const state = await chrome.storage.local.get(["playResultSound"]);
  return state.playResultSound === true;
};

window.__RUNCTX__.playResultSound = async function () {
  try {
    if (!(await window.__RUNCTX__.shouldPlayResultSound())) return;
    const audio = getResultAudio();
    if (!audio) return;
    // Reset để phát lại được ngay cả khi đang phát dở.
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch((err) => {
        // AbortError là expected khi lần play() trước bị interrupt bởi
        // lần play() mới (result về liên tiếp) -> bỏ qua, không warn.
        if (err && err.name === "AbortError") return;
        console.warn("[sound] play rejected:", err);
      });
    }
  } catch (e) {
    console.warn("[sound] playResultSound failed:", e);
  }
};
