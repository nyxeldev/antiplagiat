"""Extract text only; never execute document code or resolve external resources."""
import base64
import re
import zipfile
from pathlib import Path

from defusedxml import ElementTree
from pptx import Presentation
from pypdf import PdfReader
from pypdf.errors import DependencyError

from .policy import (
    ComparisonError, MAX_FILE_BYTES, MAX_OCR_PAGES, MAX_PAGES, MAX_TEXT_CHARS,
    MAX_XML_BYTES, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES,
)

WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SKIP_WORD = {WORD + tag for tag in ("drawing", "pict", "object", "txbxContent", "del")}
# OCR render DPI -- bounded so a page image stays a reasonable Vision API
# upload size; this is a rendering resolution, not a text-quality knob.
OCR_RENDER_DPI = 150


def paragraphs(element):
    if element.tag in SKIP_WORD:
        return
    if element.tag == WORD + "p":
        yield element
        return
    for child in element:
        yield from paragraphs(child)


def paragraph_text(element):
    if element.tag in SKIP_WORD:
        return
    if element.tag == WORD + "t":
        yield element.text or ""
    elif element.tag in (WORD + "br", WORD + "cr"):
        yield "\n"
    elif element.tag == WORD + "tab":
        yield "\t"
    else:
        for child in element:
            if child.tag != WORD + "p":
                yield from paragraph_text(child)


def assemble(parts, kind):
    text, segments, size = [], [], 0
    for number, part in enumerate(parts, 1):
        if size + len(part) > MAX_TEXT_CHARS:
            raise ComparisonError("text_limit", "Ajratilgan matn 200 000 belgidan oshdi.")
        segments.append({"kind": kind, "number": number, "start": size, "end": size + len(part)})
        text.append(part)
        size += len(part) + 2
    return {"text": "\n\n".join(text), "segments": segments}


def ooxml_entries(archive, kind):
    """Shared zip-bomb/corruption guard for DOCX and PPTX (both OOXML zip
    packages) -- entry count/size, encryption, duplicate names, the
    mandatory [Content_Types].xml, and a macro-project check."""
    entries = archive.infolist()
    if len(entries) > MAX_ZIP_ENTRIES or sum(item.file_size for item in entries) > MAX_ZIP_BYTES:
        raise ComparisonError("archive_limit", f"{kind} arxivi ochilganda 200 MiB yoki 1000 element chegarasidan oshadi.")
    if any(item.flag_bits & 1 for item in entries):
        raise ComparisonError("encrypted", f"Shifrlangan {kind} qo‘llanmaydi.")
    names = [item.filename for item in entries]
    if len(names) != len(set(names)) or "[Content_Types].xml" not in names:
        raise ComparisonError("corrupt", f"{kind} tuzilishi noto‘g‘ri.")
    if any(name.lower().endswith("vbaproject.bin") for name in names):
        raise ComparisonError("unsupported", f"Makrosli {kind} fayli qo‘llanmaydi.")
    return names


def docx_parts(path):
    with path.open("rb") as stream:
        if stream.read(8) == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
            raise ComparisonError("encrypted", "Shifrlangan yoki eski Word formati qo‘llanmaydi.")
    with zipfile.ZipFile(path) as archive:
        ooxml_entries(archive, "DOCX")
        info = archive.getinfo("word/document.xml")
        if info.file_size > MAX_XML_BYTES:
            raise ComparisonError("archive_limit", "DOCX asosiy XML matni 16 MiB dan oshdi.")
        with archive.open(info) as stream:
            xml = stream.read(MAX_XML_BYTES + 1)
        if len(xml) > MAX_XML_BYTES:
            raise ComparisonError("archive_limit", "DOCX XML hajmi chegaradan oshdi.")
        root = ElementTree.fromstring(xml, forbid_dtd=True)
        body = root.find(WORD + "body")
        if root.tag != WORD + "document" or body is None:
            raise ComparisonError("unsupported", "Bu DOCX XML turi qo‘llanmaydi.")
        for paragraph in paragraphs(body):
            yield "".join(paragraph_text(paragraph))


def pptx_parts(path):
    with zipfile.ZipFile(path) as archive:
        names = ooxml_entries(archive, "PPTX")
        if not any(name.startswith("ppt/slides/slide") for name in names):
            raise ComparisonError("unsupported", "Bu PPTX tuzilishida slaydlar topilmadi.")
    # Archive already validated above; python-pptx does its own (smaller,
    # already-bounded) zip reads on top of that.
    presentation = Presentation(path)
    for slide in presentation.slides:
        parts = []
        for shape in slide.shapes:
            if not shape.has_text_frame:
                continue
            for paragraph in shape.text_frame.paragraphs:
                parts.append("".join(run.text for run in paragraph.runs))
        yield "\n".join(parts)


def render_page_image(path, page_index, dpi=OCR_RENDER_DPI):
    """Render one PDF page to a PNG for OCR -- rendering is compute, not a
    network call, so this stays inside the sandboxed worker; the actual
    OCR API call happens later, in the main process (see backend/ocr.py)."""
    import fitz
    with fitz.open(path) as doc:
        zoom = dpi / 72
        pixmap = doc[page_index].get_pixmap(matrix=fitz.Matrix(zoom, zoom))
        return pixmap.tobytes("png")


def pdf_parts(path, ocr_requested=False):
    """Returns (texts, pending) where texts[i] is page i's extracted text,
    or None for a page with no text layer when ocr_requested -- the caller
    (extract()) decides whether that yields a complete result or one with
    pending_ocr_pages still to be resolved by the main process."""
    with path.open("rb") as stream:
        if stream.read(5) != b"%PDF-":
            raise ComparisonError("corrupt", "PDF sarlavhasi noto‘g‘ri.")
        try:
            reader = PdfReader(stream, strict=True)
        except DependencyError:
            # AES-encrypted PDFs can request a crypto extra while opening.
            raise ComparisonError("encrypted", "Shifrlangan PDF qo‘llanmaydi. Parolsiz nusxa kerak.") from None
        if reader.is_encrypted:
            raise ComparisonError("encrypted", "Shifrlangan PDF qo‘llanmaydi. Parolsiz nusxa kerak.")
        if len(reader.pages) > MAX_PAGES:
            raise ComparisonError("page_limit", "PDF 200 sahifadan oshmasligi kerak.")
        if not reader.pages:
            raise ComparisonError("empty", "PDFda sahifalar yo‘q.")
        texts, pending = [], []
        for index, page in enumerate(reader.pages):
            text = page.extract_text() or ""
            if text.strip():
                texts.append(text)
            elif ocr_requested:
                pending.append(index)
                texts.append(None)
            else:
                raise ComparisonError("no_text_layer", "PDFda matnsiz sahifa bor: skan yoki bo‘sh sahifa. OCR so‘ralmagan.")
        if len(pending) > MAX_OCR_PAGES:
            raise ComparisonError("ocr_page_limit", f"OCR uchun skan sahifalar soni {MAX_OCR_PAGES} tadan oshdi.")
        images = [{"page": index, "image_b64": base64.b64encode(render_page_image(path, index)).decode("ascii")}
                  for index in pending]
        return texts, images


def extract(path, name, ocr_requested=False):
    path = Path(path)
    suffix = Path(name).suffix.lower()
    try:
        if suffix not in (".txt", ".docx", ".pdf", ".pptx"):
            raise ComparisonError("unsupported", "Faqat UTF-8 TXT, DOCX, PPTX va matn qatlamli PDF qabul qilinadi.")
        if path.stat().st_size > MAX_FILE_BYTES:
            raise ComparisonError("file_limit", "Bitta fayl 100 MiB dan oshmasligi kerak.", 413)
        if not path.stat().st_size:
            raise ComparisonError("empty", "Fayl bo‘sh.")
        if suffix == ".txt":
            raw = path.read_bytes()
            if raw.startswith((b"%PDF-", b"PK\x03\x04", b"\xd0\xcf\x11\xe0")):
                raise ComparisonError("type_mismatch", "Fayl mazmuni TXT turiga mos emas.")
            text = raw.decode("utf-8-sig")
            if "\x00" in text or any(ord(c) < 32 and c not in "\r\n\t\f" for c in text):
                raise ComparisonError("invalid_text", "TXT faylda ikkilik yoki boshqaruv belgilar bor.")
            if len(text) > MAX_TEXT_CHARS:
                raise ComparisonError("text_limit", "Ajratilgan matn 200 000 belgidan oshdi.")
            segments = [{"kind": "paragraph", "number": i, "start": m.start(), "end": m.end()}
                        for i, m in enumerate(re.finditer(r"[^\r\n]+", text), 1)]
            result = {"text": text, "segments": segments}
        elif suffix == ".docx":
            result = assemble(docx_parts(path), "paragraph")
        elif suffix == ".pptx":
            result = assemble(pptx_parts(path), "slide")
        else:
            texts, pending_ocr_pages = pdf_parts(path, ocr_requested=ocr_requested)
            if pending_ocr_pages:
                # Can't assemble final text yet: some pages still need an OCR
                # call the sandboxed worker is never allowed to make itself
                # (see backend/comparison/runner.py). The caller (main
                # process) resolves these via backend/ocr.py, then finishes
                # assembly with assemble_pdf_pages() below.
                result = {"pending_ocr_pages": pending_ocr_pages, "page_texts": texts}
                result.update(name=name, format=suffix[1:])
                return result
            result = assemble(texts, "page")
        if not result["text"].strip():
            raise ComparisonError("empty", "Fayldan o‘qiladigan matn topilmadi.")
        result.update(name=name, format=suffix[1:])
        return result
    except ComparisonError as error:
        error.file = name
        raise
    except UnicodeError:
        raise ComparisonError("encoding", "TXT fayl UTF-8 kodlashida bo‘lishi kerak.", file=name) from None
    except MemoryError:
        raise ComparisonError("resource_limit", "Parser xotira chegarasiga yetdi.", file=name) from None
    except Exception:
        raise ComparisonError("corrupt", "Fayl buzilgan yoki ushbu parser bilan o‘qib bo‘lmaydi.", file=name) from None


def assemble_pdf_pages(page_texts, name):
    """Finish a PDF whose pending_ocr_pages have now been resolved (main
    process spliced OCR text into page_texts) -- same validation as the
    normal, no-OCR path (assemble()'s MAX_TEXT_CHARS check, empty-text check)."""
    if any(text is None for text in page_texts):
        raise ComparisonError("corrupt", "OCR natijalari to‘liq emas.", file=name)
    result = assemble(page_texts, "page")
    if not result["text"].strip():
        raise ComparisonError("empty", "Fayldan o‘qiladigan matn topilmadi.", file=name)
    result.update(name=name, format="pdf")
    return result
