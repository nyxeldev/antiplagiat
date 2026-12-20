MIB = 1024 * 1024
# MAX_TOTAL_BYTES stays 3x MAX_FILE_BYTES, same ratio as before this raise,
# so a document plus two full-size manual sources always fits (see
# backend/tests/test_comparison.py's test_actual_file_and_total_boundaries).
MAX_FILE_BYTES = 100 * MIB
MAX_TOTAL_BYTES = 300 * MIB
MAX_BODY_BYTES = MAX_TOTAL_BYTES + 64 * 1024
MAX_TEXT_CHARS = 200_000
MAX_TOKENS = 30_000
MAX_ZIP_BYTES = 200 * MIB
MAX_XML_BYTES = 16 * MIB
MAX_ZIP_ENTRIES = 1000
MAX_PAGES = 200
MAX_MATCHES = 500
MAX_OPERATIONS = 300_000
MAX_RESULT_BYTES = 12 * MIB
WORKER_SECONDS = 90
UPLOAD_SECONDS = 180
MEMORY_BYTES = 1024 * MIB
SHINGLE_SIZE = 5
# Bulutli OCR (docs/decisions.md) -- bitta so'rovda OCR qilinadigan maksimal
# sahifa soni (xarajat/vaqtni cheklash) va bir vaqtda ketadigan Vision API
# so'rovlari soni (gate lock ushlab turilgan paytda ketma-ket emas, parallel).
MAX_OCR_PAGES = 30
OCR_CONCURRENCY = 5


class ComparisonError(Exception):
    def __init__(self, code, message, status=422, file=None):
        super().__init__(message)
        self.code, self.message, self.status, self.file = code, message, status, file

    def payload(self):
        return {"error": {"code": self.code, "message": self.message, "file": self.file}}
