#!/usr/bin/env python3
"""Loyihaning kunlik holatini o'lchab `docs/snapshot.md` ga yozadi.

Maqsad: BMI hisoboti va roadmap uchun loyiha qanday o'sayotganini qo'lda
sanamasdan kuzatish. Har kuni GitHub Actions (`.github/workflows/daily-snapshot.yml`)
ishga tushiradi, lekin lokalda ham xuddi shunday ishlaydi:

    python scripts/project_snapshot.py

Faqat standart kutubxona ishlatiladi -- workflow'da hech narsa o'rnatish
kerak emas va tashqi paket yangilanishi bu skriptni buzmaydi.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "snapshot.md"

# Sanab o'tiladigan papkalarda umuman qaramaydigan nomlar.
SKIP_DIRS = {
    ".git",
    ".github",
    ".next",
    ".venv",
    "__pycache__",
    "node_modules",
    "venv",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
}

ROUTE_RE = re.compile(r"^\s*@(?:app|router)\.(get|post|put|patch|delete)\(", re.M)
TEST_FN_RE = re.compile(r"^\s*def (test_\w+)", re.M)
TEST_CLASS_RE = re.compile(r"^class (\w*Test\w*)\(", re.M)
TODO_RE = re.compile(r"\b(TODO|FIXME|XXX|HACK)\b")
REACT_COMPONENT_RE = re.compile(
    r"^\s*(?:export\s+)?(?:default\s+)?function ([A-Z]\w*)", re.M
)
HOOK_RE = re.compile(r"\buse(?:State|Effect|Memo|Callback|Ref|Reducer|Context)\s*[(<]")


@dataclass
class Bucket:
    """Bitta til/qatlam bo'yicha yig'ilgan o'lchovlar."""

    label: str
    files: int = 0
    lines: int = 0
    blank: int = 0
    comment: int = 0
    extras: dict[str, int] = field(default_factory=dict)
    # Markdown uchun "kod satri" ko'rsatkichi ma'nosiz, shuning uchun yashiriladi.
    is_prose: bool = False

    @property
    def code(self) -> int:
        return self.lines - self.blank - self.comment

    def bump(self, key: str, by: int = 1) -> None:
        self.extras[key] = self.extras.get(key, 0) + by


def walk(base: Path, suffixes: tuple[str, ...]) -> list[Path]:
    """`base` ostidagi mos kengaytmali fayllarni SKIP_DIRS'ni chetlab o'tib yig'adi."""
    if not base.exists():
        return []
    found: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if name.endswith(suffixes):
                found.append(Path(dirpath) / name)
    return sorted(found)


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return ""


def measure_python(base: Path, label: str) -> Bucket:
    bucket = Bucket(label)
    for path in walk(base, (".py",)):
        text = read(path)
        if not text:
            continue
        lines = text.splitlines()
        bucket.files += 1
        bucket.lines += len(lines)
        bucket.blank += sum(1 for line in lines if not line.strip())
        bucket.comment += sum(1 for line in lines if line.lstrip().startswith("#"))
        bucket.bump("HTTP endpoint", len(ROUTE_RE.findall(text)))
        # Bu skriptning o'zida TODO_RE naqshi matn sifatida yozilgan, shuning
        # uchun o'zini sanab, ko'rsatkichni soxta ko'taradi -- chetlab o'tiladi.
        if path.resolve() != Path(__file__).resolve():
            bucket.bump("TODO/FIXME", len(TODO_RE.findall(text)))
        if "tests" in path.parts or path.name.startswith("test_"):
            bucket.bump("test funksiya", len(TEST_FN_RE.findall(text)))
            bucket.bump("test klass", len(TEST_CLASS_RE.findall(text)))
    return bucket


def measure_frontend(base: Path, label: str) -> Bucket:
    bucket = Bucket(label)
    for path in walk(base, (".ts", ".tsx")):
        text = read(path)
        if not text:
            continue
        lines = text.splitlines()
        bucket.files += 1
        bucket.lines += len(lines)
        bucket.blank += sum(1 for line in lines if not line.strip())
        bucket.comment += sum(
            1
            for line in lines
            if line.lstrip().startswith("//") or line.lstrip().startswith("*")
        )
        if path.name == "page.tsx":
            bucket.bump("App Router sahifa")
        if path.suffix == ".tsx":
            bucket.bump("React komponent", len(REACT_COMPONENT_RE.findall(text)))
        bucket.bump("hook chaqiruvi", len(HOOK_RE.findall(text)))
        bucket.bump("TODO/FIXME", len(TODO_RE.findall(text)))
    return bucket


def measure_docs(base: Path, label: str) -> Bucket:
    bucket = Bucket(label, is_prose=True)
    for path in walk(base, (".md",)):
        text = read(path)
        if not text:
            continue
        lines = text.splitlines()
        bucket.files += 1
        bucket.lines += len(lines)
        bucket.blank += sum(1 for line in lines if not line.strip())
        bucket.bump("sarlavha", sum(1 for line in lines if line.startswith("#")))
    return bucket


def count_backend_deps() -> int:
    path = ROOT / "backend" / "requirements.txt"
    if not path.exists():
        return 0
    return sum(
        1
        for line in read(path).splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    )


def count_frontend_deps() -> tuple[int, int]:
    path = ROOT / "frontend" / "package.json"
    if not path.exists():
        return 0, 0
    try:
        data = json.loads(read(path))
    except json.JSONDecodeError:
        return 0, 0
    return len(data.get("dependencies") or {}), len(data.get("devDependencies") or {})


def git(*args: str) -> str:
    try:
        out = subprocess.run(
            ("git", *args),
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    return out.stdout.strip() if out.returncode == 0 else ""


def git_facts() -> dict[str, str]:
    """Shallow clone'da ham xato bermaydigan git ma'lumotlari."""
    commits = git("rev-list", "--count", "HEAD")
    return {
        "Tarmoq": git("rev-parse", "--abbrev-ref", "HEAD") or "aniqlanmadi",
        "Oxirgi commit": git("log", "-1", "--format=%h - %s") or "aniqlanmadi",
        "Oxirgi commit sanasi": git("log", "-1", "--format=%cs") or "aniqlanmadi",
        "Commitlar (shu klonda ko'rinadigan)": commits or "aniqlanmadi",
    }


def table(rows: list[tuple[str, str]], headers: tuple[str, str]) -> list[str]:
    lines = [f"| {headers[0]} | {headers[1]} |", "| --- | --- |"]
    lines += [f"| {left} | {right} |" for left, right in rows]
    return lines


def render(buckets: list[Bucket]) -> str:
    now = dt.datetime.now().astimezone()
    out: list[str] = []
    out.append("# Loyiha snapshot")
    out.append("")
    out.append(
        "Bu fayl `scripts/project_snapshot.py` tomonidan avtomatik yoziladi -- "
        "qo'lda tahrirlamang, o'zgarish keyingi ishga tushishda yo'qoladi."
    )
    out.append("")
    out.append(f"**Yangilangan:** {now.strftime('%Y-%m-%d %H:%M %z')}")
    out.append("")

    out.append("## Kod hajmi")
    out.append("")
    size_rows = [
        (
            b.label,
            f"{b.files} fayl · {b.lines} satr"
            + ("" if b.is_prose else f" · {b.code} kod satri"),
        )
        for b in buckets
    ]
    total_files = sum(b.files for b in buckets)
    total_lines = sum(b.lines for b in buckets)
    size_rows.append(("**Jami**", f"**{total_files} fayl · {total_lines} satr**"))
    out += table(size_rows, ("Qatlam", "Hajm"))
    out.append("")

    out.append("## Qatlam tafsilotlari")
    out.append("")
    for bucket in buckets:
        meaningful = {k: v for k, v in bucket.extras.items() if v}
        if not meaningful:
            continue
        out.append(f"### {bucket.label}")
        out.append("")
        out += table(
            [(k, str(v)) for k, v in sorted(meaningful.items())],
            ("Ko'rsatkich", "Soni"),
        )
        out.append("")

    runtime_deps, dev_deps = count_frontend_deps()
    out.append("## Bog'liqliklar")
    out.append("")
    out += table(
        [
            ("Backend (requirements.txt)", str(count_backend_deps())),
            ("Frontend dependencies", str(runtime_deps)),
            ("Frontend devDependencies", str(dev_deps)),
        ],
        ("Manba", "Paket soni"),
    )
    out.append("")

    out.append("## Git holati")
    out.append("")
    out += table(list(git_facts().items()), ("Ko'rsatkich", "Qiymat"))
    out.append("")

    return "\n".join(out) + "\n"


def main() -> int:
    buckets = [
        measure_python(ROOT / "backend", "Backend (Python)"),
        measure_frontend(ROOT / "frontend", "Frontend (TypeScript)"),
        measure_python(ROOT / "scripts", "Skriptlar (Python)"),
        measure_docs(ROOT / "docs", "Hujjatlar (Markdown)"),
        measure_docs(ROOT / "devlog", "Devlog (Markdown)"),
    ]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(render(buckets), encoding="utf-8")
    print(f"yozildi: {OUT.relative_to(ROOT)}")
    for bucket in buckets:
        print(f"  {bucket.label}: {bucket.files} fayl, {bucket.lines} satr")
    return 0


if __name__ == "__main__":
    sys.exit(main())
