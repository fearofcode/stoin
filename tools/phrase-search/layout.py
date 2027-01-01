"""Stoin's shared starters and paired final-verb endings."""
import copy
import itertools
import re
from collections import Counter

LEFT = "STKPWHR"
RIGHT = "RPBLGTSZ"  # F is structural, D is tense.
FV = re.compile(r"([STKPWHR]*)(A?O?\*?E?UF?)([RPBLGTS]*)(D?)(Z?)")
NV = re.compile(r"([STKPWHR]*)(O?)E([FRPBLGTSDZ]*)")


def chords(keys):
    return ["".join(c) for n in range(len(keys) + 1)
            for c in itertools.combinations(keys, n)]


def past(chord):
    return chord.rstrip("Z") + "D" + ("Z" if chord.endswith("Z") else "")


def ender_id(row):
    return row.get("verb", "aux") + ("+" + row["suffix"] if row.get("suffix") else "")


def check(condition, message):
    if not condition:
        raise ValueError(message)


class Layout:
    """Only accept the grammar modeled by the search. Stoin validates it too."""

    def __init__(self, data):
        self.data = data
        fv = data["final_verbs"]
        rows = fv["starters"]
        self.left = {s["id"]: s["stroke"] for s in rows}
        check(len(self.left) == len(rows) and "empty" in self.left, "Expected unique starter IDs and 'empty'")
        check(data.get("shared_banks") and all(
            s.get("shared", True) == (s["id"] != "empty") and
            s.get("requires_modal", False) == (s["id"] == "empty") for s in rows),
            "Expected shared starters and one FV-only modal starter")
        for name, chord in self.left.items():
            check(chord in LEFT_CHORDS and (chord or name == "empty"), f"Unsupported starter {name}")

        self.right = {}
        past_rows = {}
        for row in fv["enders"]:
            name = ender_id(row)
            bank = past_rows if row["past"] else self.right
            check(name not in bank, f"Duplicate ender {name}")
            bank[name] = row["stroke"].lstrip("-")
        check("aux" in self.right and self.right.keys() == past_rows.keys(), "Expected paired enders and aux")
        for name, chord in self.right.items():
            check(chord in RIGHT_CHORDS and (chord or name == "aux") and past(chord) == past_rows[name],
                  f"Expected a right-hand chord and matching -D past for {name}")

        self.middle = set()
        self.restricted = set()
        self.no_verb = set()
        empty = next(row for row in rows if row["id"] == "empty")
        for op, form in itertools.product(fv["operators"], fv["structures"]):
            check(op["stroke"] in ("", "A", "O", "AO", "*", "A*", "O*", "AO*") and
                  form["stroke"] in ("", "E", "-F", "E-F"), "Unexpected operator or structure keys")
            middle = op["stroke"] + form["stroke"].replace("-F", "") + "U"
            if "F" in form["stroke"]:
                middle += "F"
            self.middle.add(middle)
            if op["modal"] != "none" or (empty.get("allow_negative_without_modal") and op["negative"]):
                self.restricted.add(middle)
            if op["modal"] != "none" or op["negative"] or form["kind"] != "simple":
                self.no_verb.add(middle)

        self.tails = {t["stroke"].lstrip("-") for t in data["nonverbs"]["tails"]}
        check(all(re.fullmatch("O?[FRPBLGTSDZ]*", s) for s in self.tails), "Unsupported NV tail")

    def render(self, left, right):
        data = copy.deepcopy(self.data)
        prefixes = iter(data["nonverbs"]["prefixes"])
        for row in data["final_verbs"]["starters"]:
            row["stroke"] = left[row["id"]]
            if row.get("shared", True):
                next(prefixes)["stroke"] = row["stroke"]
        for row in data["final_verbs"]["enders"]:
            code = right[ender_id(row)]
            if row["past"]:
                code = past(code)
            row["stroke"] = "-" + code if code else ""
        return data


LEFT_CHORDS = chords(LEFT)
RIGHT_CHORDS = chords(RIGHT)


class Occupancy:
    """Count every valid FV stroke, including nonpreferred and synonymous forms."""

    def __init__(self, layout, records):
        self.rows = []
        self.strokes = set()
        self.nv = Counter()
        # Separate counts for the restricted starter and auxiliary-only ender.
        self.counts = [Counter() for _ in range(4)]
        for line in records:
            outline, kind = line.split()
            self.strokes.add(outline)
            match = FV.fullmatch(outline)
            if match:
                l, middle, base, _, z = match.groups()
                if middle not in layout.middle:
                    continue
                r = base + z
                allowed = (1 if middle in layout.restricted else 0) | (2 if middle in layout.no_verb else 0)
                for mask in range(4):
                    if mask & allowed == mask:
                        self.counts[mask][l, r] += 1
                self.rows.append((outline, kind, l, r, allowed))
            else:
                match = NV.fullmatch(outline)
                if match:
                    l, o, tail = match.groups()
                    if o + tail in layout.tails:
                        self.nv[l] += 1
                        self.rows.append((outline, kind, l, o + tail, None))

    def collisions(self, left, right):
        starters = {s: name for name, s in left.items()}
        enders = {s: name for name, s in right.items()}
        for stroke, kind, l, r, allowed in self.rows:
            if l not in starters:
                continue
            start = starters[l]
            if allowed is None:
                if start != "empty":
                    yield "NV", kind, stroke, start, r
            elif r in enders:
                mask = int(start == "empty") + 2 * int(enders[r] == "aux")
                if mask & allowed == mask:
                    yield "FV", kind, stroke, start, enders[r]
