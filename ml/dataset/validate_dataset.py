#!/usr/bin/env python3
"""
Strict dataset validator for honeybeeAI QLoRA training corpus.
Verifies JSONL integrity, ChatML schema, paired <think>...</think> reasoning traces,
Proof Mode zero-code-block invariant, and balanced category coverage.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

DATASET_PATH = Path(__file__).resolve().parent / "honeybee_train.jsonl"

VALID_MODES = {"lyric", "proof"}
VALID_CATEGORIES = {"lyric", "proof", "beginner_youtube", "crossover", "redirect"}
VALID_ROLES = {"system", "user", "assistant"}

MIN_TOTAL_EXAMPLES = 75
RECOMMENDED_TOTAL_EXAMPLES = 80
MIN_CATEGORY_COUNTS = {
    "lyric": 20,
    "proof": 22,
    "beginner_youtube": 8,
    "crossover": 6,
    "redirect": 6,
}

FENCED_CODE_RE = re.compile(r"```|~~~")
THINK_BLOCK_RE = re.compile(r"^\s*<think>([\s\S]*?)</think>([\s\S]*)$")


def validate_assistant_message(
    content: str,
    mode: str,
    category: str,
    line_no: int,
    msg_idx: int,
) -> list[str]:
    errors: list[str] = []

    if content.count("<think>") != 1 or content.count("</think>") != 1:
        errors.append(
            f"Line {line_no} message[{msg_idx}]: assistant must contain exactly one <think> and one </think> tag."
        )
        return errors

    match = THINK_BLOCK_RE.match(content)
    if not match:
        errors.append(
            f"Line {line_no} message[{msg_idx}]: assistant response must start with <think>...</think> followed by final text."
        )
        return errors

    thinking = match.group(1).strip()
    answer = match.group(2).strip()

    if len(thinking) < 30:
        errors.append(
            f"Line {line_no} message[{msg_idx}]: <think> trace too short ({len(thinking)} chars; minimum 30)."
        )
    if len(answer) < 40:
        errors.append(
            f"Line {line_no} message[{msg_idx}]: final answer too short ({len(answer)} chars; minimum 40)."
        )

    if mode == "proof" or category in {"proof", "beginner_youtube"}:
        if FENCED_CODE_RE.search(content):
            errors.append(
                f"Line {line_no} message[{msg_idx}]: Proof Mode / beginner_youtube example MUST NOT contain fenced code blocks (``` or ~~~)."
            )

    return errors


def validate_dataset(path: Path = DATASET_PATH) -> tuple[bool, list[str], dict]:
    errors: list[str] = []
    category_counts: Counter[str] = Counter()
    mode_counts: Counter[str] = Counter()
    seen_ids: set[str] = set()
    total_examples = 0
    multi_turn_count = 0

    if not path.exists():
        return False, [f"Dataset file not found: {path}"], {}

    raw_lines = path.read_text(encoding="utf-8").splitlines()
    for line_no, raw in enumerate(raw_lines, start=1):
        stripped = raw.strip()
        if not stripped:
            errors.append(f"Line {line_no}: empty blank line is not allowed in JSONL.")
            continue

        try:
            row = json.loads(stripped)
        except json.JSONDecodeError as exc:
            errors.append(f"Line {line_no}: invalid JSON ({exc}).")
            continue

        if not isinstance(row, dict):
            errors.append(f"Line {line_no}: JSON root must be an object.")
            continue

        total_examples += 1
        ex_id = row.get("id")
        category = row.get("category")
        mode = row.get("mode")
        messages = row.get("messages")

        if not isinstance(ex_id, str) or not ex_id.strip():
            errors.append(f"Line {line_no}: missing non-empty string 'id'.")
        elif ex_id in seen_ids:
            errors.append(f"Line {line_no}: duplicate id '{ex_id}'.")
        else:
            seen_ids.add(ex_id)

        if category not in VALID_CATEGORIES:
            errors.append(
                f"Line {line_no}: invalid category '{category}'. Expected one of {sorted(VALID_CATEGORIES)}."
            )
        else:
            category_counts[category] += 1

        if mode not in VALID_MODES:
            errors.append(
                f"Line {line_no}: invalid mode '{mode}'. Expected one of {sorted(VALID_MODES)}."
            )
        else:
            mode_counts[mode] += 1

        if not isinstance(messages, list) or len(messages) < 3:
            errors.append(
                f"Line {line_no}: 'messages' must be a list of at least 3 turns (system, user, assistant)."
            )
            continue

        if len(messages) >= 5:
            multi_turn_count += 1

        if messages[0].get("role") != "system":
            errors.append(f"Line {line_no}: messages[0] must have role='system'.")

        if messages[-1].get("role") != "assistant":
            errors.append(f"Line {line_no}: final message must have role='assistant'.")

        has_assistant = False
        prev_role: str | None = None
        for idx, msg in enumerate(messages):
            if not isinstance(msg, dict):
                errors.append(f"Line {line_no} message[{idx}]: must be an object.")
                continue
            role = msg.get("role")
            content = msg.get("content")
            if role not in VALID_ROLES:
                errors.append(f"Line {line_no} message[{idx}]: invalid role '{role}'.")
                continue
            if not isinstance(content, str) or not content.strip():
                errors.append(f"Line {line_no} message[{idx}]: content must be non-empty string.")
                continue
            if idx > 0 and role == "system":
                errors.append(f"Line {line_no} message[{idx}]: system role only allowed at index 0.")
            if prev_role == role and role in {"user", "assistant"}:
                errors.append(
                    f"Line {line_no} message[{idx}]: consecutive '{role}' turns should be merged for clean ChatML alternation."
                )
            prev_role = role

            if role == "assistant":
                has_assistant = True
                errors.extend(
                    validate_assistant_message(
                        content=content,
                        mode=str(mode),
                        category=str(category),
                        line_no=line_no,
                        msg_idx=idx,
                    )
                )

        if not has_assistant:
            errors.append(f"Line {line_no}: conversation contains zero assistant turns.")

    if total_examples < MIN_TOTAL_EXAMPLES:
        errors.append(
            f"Dataset has only {total_examples} examples; minimum required is {MIN_TOTAL_EXAMPLES}."
        )

    for cat, min_count in MIN_CATEGORY_COUNTS.items():
        if category_counts[cat] < min_count:
            errors.append(
                f"Category '{cat}' has {category_counts[cat]} examples; minimum required is {min_count}."
            )

    summary = {
        "total_examples": total_examples,
        "recommended_target": RECOMMENDED_TOTAL_EXAMPLES,
        "multi_turn_examples": multi_turn_count,
        "categories": dict(category_counts),
        "modes": dict(mode_counts),
    }
    return len(errors) == 0, errors, summary


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else DATASET_PATH
    ok, errors, summary = validate_dataset(target)

    print("=== honeybeeAI Dataset Validation ===")
    print(f"File: {target}")
    print(json.dumps(summary, indent=2))

    if not ok:
        print(f"\nFAILED with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("\nPASSED: All schema, <think> pairing, balance, and Proof Mode zero-code checks succeeded.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())