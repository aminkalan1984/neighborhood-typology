"""
نرمال‌سازی متن فارسی — معادل دقیق server/neighborhood/text.ts::normalizeFa و matchKey.

هر تغییر در یکی از دو پیاده‌سازی باید در دیگری هم اعمال شود؛ برابری با بردارهای مشترک
kernel/tests/fa_vectors.json آزموده می‌شود (Python: kernel/tests/test_text_fa.py،
TS: server/neighborhood/textParity.test.ts).

نکته: نرمال‌سازی فقط برای «کلید تطبیق» است؛ نام نمایشی همیشه جدا نگه داشته می‌شود
(GazetteerEntry.nameFa)، چون نیم‌فاصله اینجا به فاصله تبدیل می‌شود.
"""
import re
import unicodedata

_PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
_ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩"
# همان مجموعهٔ فاصلهٔ \s در JavaScript (نه str.isspace پایتون) تا خروجی دو زبان بایت‌به‌بایت یکی باشد
_JS_WS = "\t\n\u000b\u000c\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_WS_RUN = re.compile(f"[{_JS_WS}]+")
_PUNCT = re.compile(r"""[()\[\]{}،,؛;:_/\\.\-–—«»"']+""")
_PREFIXES = re.compile(f"^(محله|محلهٔ|کوی|شهرک|برزن|ناحیه|منطقه)[{_JS_WS}]+")


def _js_trim(s: str) -> str:
    return re.sub(f"^[{_JS_WS}]+|[{_JS_WS}]+$", "", s)


def normalize_fa(value) -> str:
    s = unicodedata.normalize("NFKC", "" if value is None else str(value))
    s = re.sub("[يى]", "ی", s)
    s = s.replace("ك", "ک")
    s = re.sub("[ۀة]", "ه", s)
    s = s.replace("ؤ", "و")
    s = re.sub("[إأآ]", "ا", s)
    s = re.sub("[\u064B-\u065F\u0670]", "", s)
    s = re.sub("[\u200c\u200d\u200e\u200f]", " ", s)
    s = re.sub("[۰-۹]", lambda m: str(_PERSIAN_DIGITS.index(m.group(0))), s)
    s = re.sub("[٠-٩]", lambda m: str(_ARABIC_DIGITS.index(m.group(0))), s)
    s = _PUNCT.sub(" ", s)
    s = _WS_RUN.sub(" ", s)
    s = _js_trim(s)
    return s.lower()


def match_key(value) -> str:
    """کلید تطبیق: بدون پیشوند (محله/کوی/شهرک/…)، بدون فاصله."""
    return _WS_RUN.sub("", _PREFIXES.sub("", normalize_fa(value)))
