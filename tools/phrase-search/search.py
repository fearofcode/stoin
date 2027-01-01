#!/usr/bin/env python3
"""Search Stoin's shared left starters and FV right enders without editing the source layout."""
import argparse
import csv
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from collections import Counter

from layout import Layout, Occupancy, check, past
from optimize import Search


def options(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--phoenix", type=Path, default=Path.home() / "Downloads/phoenix.json")
    parser.add_argument("--lapwing", type=Path, action="append",
                        help="repeat for each file in the comparison stack (default: the Stoin config)")
    parser.add_argument("--phrasing", type=Path, default=Path(__file__).with_name("phrasing.json"))
    parser.add_argument("--out", type=Path, default=Path("build/phrase-search"))
    parser.add_argument("--mode", choices=["both", "phoenix"], default="both",
                        help="require clean FV strokes in both dictionaries or only Phoenix")
    parser.add_argument("--keep-starter", default="", help="comma-separated IDs, e.g. he,she,you,empty")
    parser.add_argument("--keep-ender", default="", help="comma-separated IDs, e.g. be,go+to,aux")
    parser.add_argument("--max-left", type=int, default=7, help="maximum keys per starter")
    parser.add_argument("--max-right", type=int, default=8, help="maximum keys per present ender")
    parser.add_argument("--max-pinky", type=int, default=4, choices=range(1, 5),
                        help="maximum right pinky keys including D in the past tense")
    parser.add_argument("--starts", type=int, default=24, help="number of starting layouts to try")
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--lapwing-weight", type=int, default=5, help="cost per Lapwing hit in phoenix mode")
    args = parser.parse_args(argv)
    if args.starts < 1 or args.lapwing_weight < 0:
        parser.error("Choose positive --starts and nonnegative --lapwing-weight")
    return args


def enabled_dictionaries():
    entries = json.loads(Path("stoin-config.json").read_text())["dictionaries"]
    return [Path(item if isinstance(item, str) else item["path"]) for item in entries
            if isinstance(item, str) or (item.get("enabled", True) and not item.get("phrasing"))]


def suggestions(program, path):
    fields = subprocess.check_output([program, path]).split(b"\0")
    check(fields.pop() == b"" and len(fields) % 3 == 0, "Invalid suggestion stream")
    return {text: stroke for _, stroke, text in zip(*[iter(fields)] * 3)}


def report(directory, layout, left, right, sources, before, after, args):
    lines = ["# Final-verb layout", "",
             f"Search mode `{args.mode}`, seed {args.seed}, {args.starts} starts. "
             f"All {len(after):,} preferred phrase texts remain available across the three layers.",
             "", f"Starter pins `{args.keep_starter or 'none'}`. Ender pins `{args.keep_ender or 'none'}`. "
             f"Key limits are {args.max_left} on the left and {args.max_right} on the right before past tense. "
             f"At most {args.max_pinky} right pinky keys including past tense. "
             f"Lapwing weight in Phoenix mode is {args.lapwing_weight}.",
             "", "## Dictionary checks", "",
             "Counts cover all valid FV combinations, including alternate strokes. "
             "NV shares starters and keeps its tails. IV stays unchanged and is outside this search.",
             "", "| Dictionary | Layer | Layout | Direct | Automatic suffix | Longer outline only |",
             "| --- | --- | --- | ---: | ---: | ---: |"]
    with (directory / "conflicts.tsv").open("w", newline="") as stream:
        table = csv.writer(stream, delimiter="\t")
        table.writerow(["dictionary", "layout", "layer", "kind", "stroke", "starter", "ender_or_tail"])
        for name, occupancy in sources.items():
            for label, a, b in [("Original", layout.left, layout.right), ("Candidate", left, right)]:
                totals = Counter()
                for row in occupancy.collisions(a, b):
                    table.writerow([name, label, *row])
                    totals[row[:2]] += 1
                for family in ("FV", "NV"):
                    counts = [totals[family, kind] for kind in ("direct", "suffix", "multi")]
                    if label == "Candidate" and family == "FV" and (name == "Phoenix" or args.mode == "both"):
                        check(not sum(counts), f"Unresolved {name} conflicts")
                    lines.append(f"| {name} | {family} | {label} | " + " | ".join(map(str, counts)) + " |")
                    print(f"{name:8} {family} {label:9}  direct {counts[0]:5}  suffix {counts[1]:5}  multi {counts[2]:5}")

    lines += ["", "[Detailed conflicts](conflicts.tsv)", "",
              "The empty starter is used for phrases without a subject. The aux ender is used "
              "when there is no main verb. An assigned chord in either slot must be written.",
              "", "## Examples", "", "| Phrase | Original | Candidate |", "| --- | --- | --- |"]
    for text in ("I am", "he is", "she is", "you are", "they were", "he goes", "she said",
                 "you know", "he did not see", "it is a", "so that", "someone else", "I will", "will be", "does not work"):
        key = text.encode()
        if key in after:
            lines.append(f"| {text} | `{before[key].decode()}` | `{after[key].decode()}` |")

    for bank, original, new in [("Starters", layout.left, left), ("Enders", layout.right, right)]:
        retained = sum(code == new[k] for k, code in original.items())
        print(f"{bank} retained {retained}/{len(original)}")
        old_len = sum(map(len, original.values())) / len(original)
        new_len = sum(map(len, new.values())) / len(new)
        lines += ["", f"## {bank}", "", f"{retained} of {len(original)} unchanged. "
                  f"Average chord size changes from {old_len:.2f} to {new_len:.2f} keys, "
                  "excluding markers and tense.", "",
                  "| ID | Original | Candidate | Change |", "| --- | --- | --- | --- |"]
        def display(chord):
            if bank == "Starters":
                return chord or "∅"
            present = "-" + chord if chord else "∅"
            return f"{present} / -{past(chord)}"
        for key, old in original.items():
            mark = "" if old == new[key] else "changed"
            lines.append(f"| {key} | `{display(old)}` | `{display(new[key])}` | {mark} |")
    (directory / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    args = options()
    platform = {"darwin": "macos", "linux": "linux", "win32": "windows"}[sys.platform]
    build = Path("build") / platform
    ext = ".exe" if platform == "windows" else ""
    probe = build / ("phrase_probe" + ext)
    engine = build / ("phrasing_suggestions" + ext)
    subprocess.run(["make", "-s", "phrase-search"], check=True)
    run(args, probe, engine)


def run(args, probe, engine):
    sources = {"Phoenix": [args.phoenix], "Lapwing": args.lapwing or enabled_dictionaries()}
    inputs = [args.phrasing, *(p for stack in sources.values() for p in stack)]
    for path in inputs:
        check(path.is_file(), f"File not found: {path}")
    check(all(sources.values()), "No enabled comparison dictionaries")
    names = ["candidate.json", "conflicts.tsv", "report.md"]
    for name in names:
        check((args.out / name).resolve() not in {p.resolve() for p in inputs}, "Output would replace an input")
    before = suggestions(engine, args.phrasing)
    layout = Layout(json.loads(args.phrasing.read_text(encoding="utf-8")))
    index = {}
    for name, paths in sources.items():
        records = subprocess.check_output([probe, *paths], text=True).splitlines()
        if not records:
            print(f"Warning: no E/U strokes found for {name}. Check the dictionary paths.", file=sys.stderr)
        index[name] = Occupancy(layout, records)
    search = Search(layout, index["Phoenix"], index["Lapwing"], args.mode == "both",
                    keep_left=args.keep_starter.split(",") if args.keep_starter else (),
                    keep_right=args.keep_ender.split(",") if args.keep_ender else (),
                    lapwing_weight=args.lapwing_weight,
                    max_left=args.max_left, max_right=args.max_right, max_pinky=args.max_pinky)
    left, right = search.solve(args.starts, args.seed)

    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out) as tmp:
        directory = Path(tmp)
        candidate = directory / "candidate.json"
        candidate.write_text(json.dumps(layout.render(left, right), ensure_ascii=False, indent=2) + "\n",
                             encoding="utf-8")
        after = suggestions(engine, candidate)
        check(before.keys() == after.keys(), "Candidate changed the phrase vocabulary")
        # Independently check the engine's preferred FV strokes as well as
        # the full combinatorial audit below.
        preferred = {o.decode() for o in after.values() if b"U" in o}
        for name, occupancy in index.items():
            if name == "Phoenix" or args.mode == "both":
                check(preferred.isdisjoint(occupancy.strokes), f"Engine reported a {name} collision")
        report(directory, layout, left, right, index, before, after, args)
        for name in names:
            os.replace(directory / name, args.out / name)
    print(f"Wrote {args.out}/candidate.json, report.md and conflicts.tsv")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"phrase-search: {error}")
