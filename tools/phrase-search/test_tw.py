"""Synthetic and old-grammar checks. No commercial dictionaries required."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

from tw import CLASSES, combinations, compile_layout, parse, short_forms, validate, write_files

PROBE, ENGINE = map(Path, sys.argv[1:3])
del sys.argv[1:3]


class TrialTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.layout, cls.table, cls.coverage = compile_layout(PROBE, ENGINE)
        cls.old = {text for _, _, text in combinations(ENGINE, False) if ' ' in text}

    def test_full_grammar(self):
        self.assertTrue(self.old <= self.coverage.keys())
        self.assertEqual(set(range(len(CLASSES))), {self.coverage[t] for t in self.old})
        # Exercise every exported outline, not only one suggestion per text.
        for layer, stroke, text in combinations(ENGINE):
            if ' ' in text:
                new = self.layout.remap(layer, self.layout.bits[stroke])
                self.assertEqual(self.table[new], text)
        self.assertTrue(all(bool(k & self.layout.bits['-T']) == ('the' in text.split())
                            for k, text in self.table.items()))

    def test_core_and_extended_forms(self):
        examples = {
            'TWH-S': 'he is', 'STWH-S': 'she is', 'STWHFD': 'she had',
            'STWHFTD': 'she had the', 'TWFRBD': 'had she', 'TWFBD': 'had a',
            'STPW-T': 'if the', 'TWHR-T': 'at the', 'STPW-P': 'if it',
            'STWUS': 'someone is', 'SKWH-T': 'with the', 'SKPRUT': 'up the',
            'STWHAOERPGZ': 'she will have been working',
        }
        for name, bits in parse(PROBE, examples).items():
            if name:
                self.assertEqual(self.table[bits], examples[name])
        self.assertEqual(len(dict(short_forms(self.layout))), 2131)

    def test_conflict_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / 'base.json'
            db.write_text(json.dumps({'STWH-F':'taken', '-D':'{^ed}', 'TWH-S/T':'longer'}))
            for stroke, bits in parse(PROBE, ['STWHF','STWHFD','TWH-S']).items():
                if not stroke:
                    continue
                with self.assertRaisesRegex(ValueError, 'protected strokes'):
                    validate(PROBE, {bits: self.table[bits]}, [db])

    def test_groups_are_disjoint_and_cumulative(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            names = ['STWHFD', 'STWUS', 'SKWH-T', 'SKPRUT']
            bits = parse(PROBE, names)
            write_files(root, PROBE, self.layout, {bits[s]: self.table[bits[s]] for s in names}, ['base'])
            for prefix, count in [('basic-', 1), ('tw-only-', 2), ('', 4)]:
                def files(kind):
                    return json.loads((root / (prefix + kind + '.json')).read_text())['dictionaries']
                paths = files('trainer')
                self.assertEqual(files('config'), paths + ['base'])
                self.assertEqual([key for f in paths for key in json.loads(Path(f).read_text())],
                                 names[:count])


if __name__ == '__main__':
    unittest.main()
