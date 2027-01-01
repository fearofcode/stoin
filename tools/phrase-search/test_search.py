import contextlib
import io
import itertools
import json
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from layout import Layout, Occupancy, past
from optimize import Search, assignment, INF
from search import options, run


class PhraseSearchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.layout = Layout(json.loads(Path(__file__).with_name("phrasing.json").read_text()))
        cls.free = Occupancy(cls.layout, [])

    def test_assignment_against_brute_force(self):
        rng = random.Random(101)
        for _ in range(40):
            costs = [[rng.choice([0, 1, 3, INF]) for _ in range(5)] for _ in range(4)]
            def score(choice):
                return sum(row[j] for row, j in zip(costs, choice))
            expected = min(map(score, itertools.permutations(range(5), 4)))
            result = assignment(costs)
            if expected >= INF:
                self.assertIsNone(result)
            else:
                self.assertEqual(len(set(result)), len(costs))
                self.assertEqual(score(result), expected)

    def test_probe(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.json"
            path.write_text(json.dumps({"HU-B": "hub", "-S": "{^s}", "-G": "{^ing}",
                                        "SHUB/KU": "long", "TE": "=command", "#WE": "number"}))
            rows = subprocess.check_output([PROBE, path], text=True).splitlines()
            found = dict(s.split() for s in rows)
            self.assertEqual(found["HUB"], "direct")
            self.assertEqual(found["HUBS"], "suffix")
            self.assertEqual(found["HUBDZ"], "suffix")
            self.assertEqual(found["TE"], "direct")
            self.assertNotIn("WE", found)
            for code in ("SHUB", "KU", "KUS"):
                self.assertEqual(found[code], "multi")

    def test_special_slots(self):
        # A nonempty code for a starterless phrase still requires a modal
        # or negative. Empty auxiliary slots cannot make bare positive FV.
        rows = Occupancy(self.layout, ["HUB direct", "H*UBD suffix", "HAUB multi",
                                       "SHU direct", "SHEU direct", "SH*UD direct"])
        hits = list(rows.collisions({"empty": "H", "subject": "SH"}, {"aux": "", "verb": "B"}))
        self.assertEqual({hit[2] for hit in hits}, {"H*UBD", "HAUB", "SHEU", "SH*UD"})
        self.assertEqual(rows.counts[1]["H", "B"], 2)
        self.assertEqual(rows.counts[2]["SH", ""], 2)
        self.assertEqual(past("GZ"), "GDZ")

    def test_uncontested_layout_is_stable(self):
        t = self.layout
        left, right = Search(t, self.free, self.free, True).solve(2)
        self.assertEqual(t.render(left, right), t.data)

    def test_trial_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.json"
            path.write_text('{"HUB":"hub", "-S":"{^s}"}')
            args = options(["--phoenix", str(path), "--lapwing", str(path), "--starts", "2",
                            "--out", tmp, "--max-pinky", "2", "--keep-starter", "he,she"])
            with contextlib.redirect_stdout(io.StringIO()):
                run(args, PROBE, ENGINE)
            data = json.loads((Path(tmp) / "candidate.json").read_text())
            trial = Layout(data)
            for name in ("he", "she"):
                self.assertEqual(trial.left[name], self.layout.left[name])
            for row in data["final_verbs"]["enders"]:
                self.assertLessEqual(len(set(row["stroke"]) & set("TSDZ")), 2)
            self.assertTrue((Path(tmp) / "report.md").is_file())
            conflicts = (Path(tmp) / "conflicts.tsv").read_text()
            self.assertNotIn("Candidate\tFV", conflicts)

    def test_search_both_directions_and_reject_incompatible_pins(self):
        t = self.layout
        l_name = next(k for k in t.left if k != "empty")
        r_name = next(k for k in t.right if k != "aux")
        l, r = t.left[l_name], t.right[r_name]
        hit = Occupancy(t, [l + "U" + past(r) + " suffix"])
        for keep_left, keep_right in [([l_name], []), ([], [r_name])]:
            solver = Search(t, hit, self.free, True, keep_left, keep_right)
            left, right = solver.solve(2)
            self.assertEqual(left[l_name] == l, bool(keep_left))
            self.assertEqual(right[r_name] == r, bool(keep_right))
            self.assertFalse(list(hit.collisions(left, right)))
            self.assertEqual(len(set(left.values())), len(left))
            self.assertEqual(len(set(right.values())), len(right))
            result = t.render(left, right)
            self.assertEqual(result["initial_verbs"], t.data["initial_verbs"])
            self.assertEqual([s["stroke"] for s in result["nonverbs"]["prefixes"]],
                             [s["stroke"] for s in result["final_verbs"]["starters"] if s.get("shared", True)])
            Layout(result)
        with self.assertRaisesRegex(ValueError, "No compatible"):
            Search(t, self.free, hit, True, [l_name], [r_name]).solve(1)
        self.assertEqual(Search(t, self.free, hit, False, [l_name], [r_name]).solve(1), (t.left, t.right))


if __name__ == "__main__":
    PROBE = sys.argv.pop(1)
    ENGINE = sys.argv.pop(1)
    unittest.main()
