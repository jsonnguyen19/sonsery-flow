"""Output normalization helpers."""

from __future__ import annotations


def normalize_output(text: str, limit: int | None = None) -> str:
    """Tra nguyen output. Giu tham so `limit` chi de backward-compat voi cac
    caller cu; neu limit=None (mac dinh) thi khong cat gi ca.

    Tool local: khong can cat output, cu tra het.
    """
    if limit is None or len(text) <= limit:
        return text
    return "\n".join(
        [
            f"... output truncated to last {limit} chars ...",
            text[-limit:],
        ]
    )


# Ky tu bao hieu day KHONG phai van xuoi (path, JSON, code, URL, ...).
# Neu gap truoc chu cai dau -> khong ha chu thuong.
_NON_PROSE_PREFIX = set("/\\.,={}[]()<>:;#@$%|&*,!?'`~^+")


def lowercase_first(text: str) -> str:
    r"""Ha chu cai dau cua 1 dong log van xuoi xuong chu thuong.

    An toan voi:
    - ANSI escape codes (bo qua, khong tinh la ky tu).
    - Icon unicode / box drawing / khoang trang o dau dong (bo qua).
    - Duong dan file (vd: `/home/File.txt`) -> giu nguyen.
    - ACRONYM / identifier / file name (vd: README, RUNCTX, OK) -> giu nguyen.
    - JSON / code / URL bat dau bang non-prose sat alpha (vd: `{a`, `[x`, `/path`) -> giu nguyen.
    - Version string / prefix co so + dau cau roi space (vd: `v1.2.3 Release`) -> van ha chu.

    Chi ha khi:
    1. Ky tu alpha dau tien la UPPERCASE.
    2. Ky tu alpha thu hai (neu co) la lowercase -> la Capitalized word
       (khong phai ACRONYM/identifier).
    3. Ky tu ngay TRUOC alpha dau tien khong phai non-prose (khong co
       path separator / dau cau dinh lien truoc alpha). Neu co space xen giua
       thi van coi la van xuoi (vd: `- Release` -> ha).
    """
    if not text:
        return text
    i = 0
    n = len(text)
    first_alpha_idx: int | None = None
    # True neu ky tu ngay truoc first alpha (khong ke ANSI) la non-prose.
    prev_non_prose_adjacent = False
    while i < n:
        c = text[i]
        # Bo qua ANSI escape sequence: ESC [ ... <letter>
        if c == "\x1b":
            j = i + 1
            while j < n and not text[j].isalpha():
                j += 1
            i = j + 1 if j < n else n
            continue
        if c.isalpha():
            first_alpha_idx = i
            break
        if c.isspace():
            # Space xen giua -> reset co "dinh lien".
            prev_non_prose_adjacent = False
        elif c in _NON_PROSE_PREFIX:
            # Non-prose sat -> danh dau, nhung van tiep tuc scan;
            # chi bail out khi gap alpha ngay sau do (khong co space).
            prev_non_prose_adjacent = True
        else:
            # Ky tu khac (digit, emoji, box-drawing, ...) -> khong tinh la non-prose.
            prev_non_prose_adjacent = False
        i += 1

    if first_alpha_idx is None:
        return text

    # Neu non-prose nam NGAY TRUOC alpha (khong co space xen giua) -> bail out.
    if prev_non_prose_adjacent:
        return text

    first = text[first_alpha_idx]
    if not first.isupper():
        return text

    # Tim ky tu alpha ke tiep (bo qua non-alpha, ANSI).
    j = first_alpha_idx + 1
    while j < n:
        cj = text[j]
        if cj == "\x1b":
            k = j + 1
            while k < n and not text[k].isalpha():
                k += 1
            j = k + 1 if k < n else n
            continue
        if cj.isalpha():
            if cj.islower():
                # Capitalized word -> ha chu dau.
                return text[:first_alpha_idx] + first.lower() + text[first_alpha_idx + 1 :]
            # Upper theo sau upper -> ACRONYM -> giu nguyen.
            return text
        # Ky tu khong phai alpha xen giua -> khong phai 1 tu lien mach,
        # coi nhu ACRONYM/identifier roi -> giu nguyen.
        return text

    # Chi co 1 ky tu alpha duy nhat (vd: "A") -> khong chac la van xuoi, giu nguyen.
    return text
