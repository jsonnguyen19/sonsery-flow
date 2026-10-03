// ============================================================
// MENTION ADAPTER TEMPLATE
// ============================================================
// Copy file nay khi them @mention cho site moi. KHONG nap vao manifest.
//
// Checklist (xem docs/features/mention-files.md §9):
// 1. Xac dinh editor type (contenteditable / ProseMirror / Quill / Lexical).
// 2. Khai getChatInput() — selector CU THE cho site, khong dung fallback chung.
// 3. Test default caret rect — neu sai, override getCaretRect().
// 4. Test default insert — neu sai/lech, override insertText().
// 5. Set supportsMention: true trong adapter that.
// 6. Test manual: @, @@, filter, arrow/enter, Esc, click ngoai, email khong trigger.
//
// Luu y: `@` = file source, `@@` = prompt template source (prompts/*.txt).
// Ca 2 trigger deu do core.js xu ly — adapter KHONG can biet gi them.
//
// Tra ve object de merge vao adapter cua site:
//
//   window.__RUNCTX__.AppAdapters.mySite = {
//     ...window.__RUNCTX__.AppAdapters.mySite,
//     ...window.__RUNCTX__.MentionAdapterTemplate.create({
//       getChatInput: () => document.querySelector('...'),
//     }),
//   };

window.__RUNCTX__ = window.__RUNCTX__ || {};

window.__RUNCTX__.MentionAdapterTemplate = {
  create({ getChatInput, getCaretRect, insertText, onDropdownOpen, onDropdownClose }) {
    const base = {
      supportsMention: true,
      // BAT BUOC: tra composer element.
      getChatInput,
    };
    // Optional — core co default rieng neu khong khai.
    if (getCaretRect) base.getCaretRect = getCaretRect;
    if (insertText) base.insertText = insertText;
    if (onDropdownOpen) base.onDropdownOpen = onDropdownOpen;
    if (onDropdownClose) base.onDropdownClose = onDropdownClose;
    return base;
  },
};
