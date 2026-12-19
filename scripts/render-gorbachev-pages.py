#!/usr/bin/env python3
"""
Render representative pages across all 18 chapters of N. V. Gorbachev's
"Сборник олимпиадных задач по математике" into PNGs + manifest.json.

Book-to-PDF mapping:
  pdf_index = book_page - 2  (0-indexed, 558 pages total)

Usage:
  python scripts/render-gorbachev-pages.py
  python scripts/render-gorbachev-pages.py --out <dir> --dpi 145
"""

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import fitz  # PyMuPDF

DEFAULT_PDF_PATH = Path(r"C:\Users\balgi\OneDrive\Desktop\honeybeeAI\Сборник-олимпиадных-задач.pdf")
DEFAULT_OUT_DIR = Path(
    r"C:\Users\balgi\.gemini\antigravity\brain\6aee247a-8c98-4a9d-8c60-42f3c070cff9\scratch\gorbachev_pages"
)
DEFAULT_DPI = 145
BOOK_TO_PDF_OFFSET = -2  # pdf_index = book_page - 2

# (chapter, topic_ru, topic_en, problem_pages, solution_pages)
# problem_pages / solution_pages entries are (book_page, optional_subsection)
CHAPTER_PLAN: List[
    Tuple[int, str, str, List[Tuple[int, Optional[str]]], List[Tuple[int, Optional[str]]]]
] = [
    (
        1,
        "Сюжетные логические задачи (нахождение соответствия между множествами)",
        "Logic Puzzles & Set Matching",
        [(10, None)],
        [(240, None)],
    ),
    (
        2,
        "Истинные и ложные высказывания. Рыцари, лжецы, хитрецы",
        "Truth-Tellers, Liars & Knights-Knaves",
        [(16, None)],
        [(244, None)],
    ),
    (
        3,
        "Переливание",
        "Liquid Pouring Problems",
        [(25, None)],
        [(248, None)],
    ),
    (
        4,
        "Взвешивание",
        "Balance Scale Weighing Problems",
        [(29, None)],
        [(251, None)],
    ),
    (
        5,
        "Принцип Дирихле",
        "Pigeonhole Principle",
        [(38, "5.1"), (39, "5.2"), (47, "5.3"), (52, "5.4")],
        [(267, "5.1"), (269, "5.2"), (280, "5.3"), (290, "5.4")],
    ),
    (
        6,
        "Графы",
        "Graph Theory",
        [(59, "6.1"), (63, "6.2"), (66, "6.3"), (68, "6.4"), (71, "6.5"), (74, "6.6")],
        [(302, "6.1"), (307, "6.2"), (310, "6.3"), (313, "6.4"), (314, "6.5"), (317, "6.6")],
    ),
    (
        7,
        "Смешанные задачи логического характера",
        "Mixed Logical Problems",
        [(78, None)],
        [(326, None)],
    ),
    (
        8,
        "Чётность (Инвариант)",
        "Parity Invariants",
        [(101, None)],
        [(371, None)],
    ),
    (
        9,
        "Остатки, алгебраическое выражение, раскраска, полуинвариант",
        "Remainders, Algebraic Invariants, Coloring & Monovariants",
        [(111, None)],
        [(383, None)],
    ),
    (
        10,
        "Игры",
        "Combinatorial Games & Winning Strategies",
        [(121, None)],
        [(397, None)],
    ),
    (
        11,
        "Делимость",
        "Divisibility",
        [(135, "11.1"), (143, "11.2"), (148, "11.3"), (152, "11.4")],
        [(416, "11.1"), (425, "11.2"), (430, "11.3"), (434, "11.4")],
    ),
    (
        12,
        "Уравнения и системы уравнений в целых числах",
        "Diophantine Equations & Integer Systems",
        [(160, "12.1"), (162, "12.2"), (166, "12.3")],
        [(442, "12.1"), (445, "12.2"), (447, "12.3")],
    ),
    (
        13,
        "Разные задачи на целые числа. Теоремы Ферма и Эйлера",
        "Integer Problems, Fermat & Euler Theorems",
        [(173, None)],
        [(458, None)],
    ),
    (
        14,
        "Комбинаторика",
        "Combinatorics",
        [
            (184, "14.1"),
            (185, "14.1"),
            (186, "14.2"),
            (187, "14.2"),
            (188, "14.2"),
            (189, "14.2"),
            (190, "14.2"),
            (191, "14.3"),
            (192, "14.3"),
            (193, "14.3"),
            (194, "14.3"),
            (195, "14.3"),
            (196, "14.3"),
        ],
        [
            (476, "14.1"),
            (477, "14.2"),
            (478, "14.2"),
            (479, "14.3"),
            (480, "14.3"),
            (481, "14.3"),
            (482, "14.3"),
            (483, "14.3"),
            (484, "14.3"),
        ],
    ),
    (
        15,
        "Элементы теории вероятностей",
        "Elements of Probability",
        [(205, None)],
        [(496, None)],
    ),
    (
        16,
        "Неравенства",
        "Inequalities",
        [(211, "16.1"), (213, "16.2"), (221, "16.3")],
        [(501, "16.1"), (504, "16.2"), (515, "16.3")],
    ),
    (
        17,
        "Многочлены, уравнения и системы уравнений",
        "Polynomials, Equations & Systems",
        [(224, None)],
        [(524, None)],
    ),
    (
        18,
        "Последовательности и суммы",
        "Sequences & Sums",
        [(233, None)],
        [(544, None)],
    ),
]


def build_render_specs() -> List[Dict]:
    specs: List[Dict] = []
    seen: set = set()
    for chapter, topic_ru, topic_en, prob_pages, sol_pages in CHAPTER_PLAN:
        for section, pages in (("problems", prob_pages), ("solutions", sol_pages)):
            for book_page, subsection in pages:
                key = (section, book_page)
                if key in seen:
                    continue
                seen.add(key)
                pdf_index = book_page + BOOK_TO_PDF_OFFSET
                filename = f"ch{chapter:02d}_{section}_p{book_page:03d}.png"
                entry: Dict = {
                    "chapter": chapter,
                    "topic_ru": topic_ru,
                    "topic_en": topic_en,
                    "section": section,
                    "book_page": book_page,
                    "pdf_index": pdf_index,
                    "filename": filename,
                }
                if subsection:
                    entry["subsection"] = subsection
                specs.append(entry)
    return specs


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Render Gorbachev Olympiad Math PDF pages to PNGs + manifest.json."
    )
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF_PATH, help="Source PDF path")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output folder for PNGs and manifest.json")
    parser.add_argument("--dpi", type=int, default=DEFAULT_DPI, help="Render DPI (default: 145)")
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Re-render PNGs even if they already exist in --out",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    pdf_path: Path = args.pdf
    out_dir: Path = args.out
    dpi: int = max(72, min(args.dpi, 300))

    if not pdf_path.exists():
        print(f"[render-gorbachev] PDF not found: {pdf_path}", file=sys.stderr)
        return 1

    out_dir.mkdir(parents=True, exist_ok=True)
    specs = build_render_specs()

    doc = fitz.open(str(pdf_path))
    try:
        total_pdf_pages = len(doc)
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)

        rendered = 0
        skipped_existing = 0
        out_of_range: List[Dict] = []
        manifest_pages: List[Dict] = []
        total_bytes = 0

        for spec in specs:
            pdf_index = spec["pdf_index"]
            if pdf_index < 0 or pdf_index >= total_pdf_pages:
                out_of_range.append(spec)
                continue

            out_path = out_dir / spec["filename"]
            if out_path.exists() and not args.overwrite:
                skipped_existing += 1
            else:
                page = doc[pdf_index]
                pix = page.get_pixmap(matrix=matrix, colorspace=fitz.csGRAY, alpha=False)
                pix.save(str(out_path))
                rendered += 1

            total_bytes += out_path.stat().st_size
            manifest_pages.append(spec)

        manifest = {
            "source_pdf": str(pdf_path),
            "pdf_page_count": total_pdf_pages,
            "book_to_pdf_offset": BOOK_TO_PDF_OFFSET,
            "dpi": dpi,
            "total_pages_planned": len(specs),
            "total_pages_rendered": len(manifest_pages),
            "chapters_covered": sorted({p["chapter"] for p in manifest_pages}),
            "pages": manifest_pages,
        }

        manifest_path = out_dir / "manifest.json"
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        print(
            json.dumps(
                {
                    "ok": len(out_of_range) == 0,
                    "pdfPageCount": total_pdf_pages,
                    "dpi": dpi,
                    "planned": len(specs),
                    "rendered": rendered,
                    "skippedExisting": skipped_existing,
                    "outOfRange": len(out_of_range),
                    "chaptersCovered": len(manifest["chapters_covered"]),
                    "problemsPages": sum(1 for p in manifest_pages if p["section"] == "problems"),
                    "solutionsPages": sum(1 for p in manifest_pages if p["section"] == "solutions"),
                    "totalMB": round(total_bytes / (1024 * 1024), 2),
                    "manifestPath": str(manifest_path),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        if out_of_range:
            for item in out_of_range:
                print(
                    f"[render-gorbachev] Out of range: ch{item['chapter']} {item['section']} "
                    f"book_page={item['book_page']} pdf_index={item['pdf_index']} (total={total_pdf_pages})",
                    file=sys.stderr,
                )
            return 1
        return 0
    finally:
        doc.close()


if __name__ == "__main__":
    raise SystemExit(main())
