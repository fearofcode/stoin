"""Synthetic and old-grammar checks. No commercial dictionaries required."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

from tw import (BUNDLE, CLASSES, EXTRA, GRAMMAR, bundled_tables, combinations, compile_layout,
                parse, phrase_file, short_forms, validate, write_files)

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
            'TWHB': 'have a', 'TWHBS': 'has a', 'TWHBD': 'had a', 'TWH-T': 'have the',
            'TWRB': 'are a', 'TWRBS': 'is a', 'TWRBD': 'were a', 'TWRBSD': 'was a',
            'TWREB': 'be a', 'TKWH-P': 'do it', 'TKWH-PS': 'does it', 'TKWH-PD': 'did it',
            'TKWHOP': 'do I', 'TKWHOPD': 'did I', 'TWROP': 'am I', 'TWROPSD': 'was I',
            'TWHUS': 'he is', 'TWHUBS': 'he is a', 'TWRUBS': 'we are a',
            'STWHUFD': 'she had', 'STWHUFTD': 'she had the', 'TWH-RBD': 'had she',
            'STPW-T': 'if the', 'TWHR-T': 'at the', 'STPW-P': 'if it',
            'STWUS': 'someone is', 'SKWH-T': 'with the', 'SKPRUT': 'up the',
            'KPWH-S': 'who is', 'KPWHUT': 'what the',
            'STWHAOEUFPBSZ': 'she will have been working',
        }
        for name, bits in parse(PROBE, examples).items():
            if name:
                self.assertEqual(self.table[bits], examples[name])
        self.assertEqual(len(dict(short_forms(self.layout))), 2065)

    def test_verb_first_modifiers(self):
        b = self.layout.bits
        initial = self.layout.codes['initial']
        subjects = set(self.layout.codes['starters'].values())
        self.assertEqual(len(initial), len(set(initial.values())))
        for row in json.loads(GRAMMAR.read_text())['initial_verbs']['stems']:
            words = {f['stroke']: f['text'] for f in row['forms']}
            base = words['AE']
            stem = initial[base]
            self.assertEqual(stem & b['TW'], b['TW'])
            self.assertTrue(stem & self.layout.left & ~b['TW'])
            self.assertFalse(stem & self.layout.right)
            self.assertNotIn(stem & ~b['*'], subjects)
            for tail in self.layout.verb_tails:
                end = self.layout.tail(tail)
                self.assertFalse(end & (b['-S'] | b['-D']))
                chord = stem | end
                self.assertEqual(self.table[chord], ('are' if base == 'be' else base) + ' ' + tail)
                self.assertEqual(self.table[chord | b['-S']], words[''] + ' ' + tail)
                self.assertEqual(self.table[chord | b['-D']],
                                 ('were' if base == 'be' else words['-D']) + ' ' + tail)
                if base == 'be':
                    self.assertEqual(self.table[chord | b['-S'] | b['-D']], 'was ' + tail)
                self.assertEqual(self.table[chord | b['A']], 'can ' + base + ' ' + tail)
                self.assertEqual(self.table[chord | b['A'] | b['-D']], 'could ' + base + ' ' + tail)
                self.assertEqual(self.table[chord | b['AE']], 'to ' + base + ' ' + tail)
                if '*' in words:
                    self.assertEqual(self.table[chord | b['E']], words['*'] + ' ' + tail)

    def test_no_verb_shortcuts(self):
        old = ['TWB', 'TWBS', 'TW*B', 'TWH*B', 'TWFB', 'TWFBD', 'STPWRA*EB', 'TKW*PBG']
        self.assertTrue(self.table.keys().isdisjoint(parse(PROBE, old).values()))

    def test_bundled_dictionaries(self):
        common, extra, _ = bundled_tables(PROBE, self.table)
        for file, expected in [(BUNDLE, common), (EXTRA, extra)]:
            self.assertTrue(json.loads(file.read_text()) == expected,
                            f'{file} is out of date. Run make tw.')
        self.assertEqual(len(common) + len(extra), len(self.table))
        config = json.loads(Path('stoin-config.json').read_text())
        self.assertIn(phrase_file(BUNDLE), config['dictionaries'])
        self.assertNotIn(phrase_file(EXTRA), config['dictionaries'])

    def test_conflict_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / 'base.json'
            db.write_text(json.dumps({'TWH-B':'taken', '-D':'{^ed}', 'TWR-B/T':'longer'}))
            for stroke, bits in parse(PROBE, ['TWHB', 'TWHBD', 'TWRB']).items():
                if not stroke:
                    continue
                with self.assertRaisesRegex(ValueError, 'protected strokes'):
                    validate(PROBE, {bits: self.table[bits]}, [db])

    def test_groups_are_disjoint_and_cumulative(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            names = ['TWHB', 'STWUS', 'SKWH-T', 'SKPRUT', 'KPWH-S', 'KPWHUT']
            bits = parse(PROBE, names)
            write_files(root, PROBE, self.layout, {bits[s]: self.table[bits[s]] for s in names}, ['base'])
            for prefix, count in [('basic-', 1), ('tw-only-', 2), ('', len(CLASSES))]:
                def files(kind):
                    return json.loads((root / (prefix + kind + '.json')).read_text())['dictionaries']
                paths = files('trainer')
                self.assertEqual(files('config'), paths + ['base'])
                self.assertEqual([key for f in paths for key in json.loads(Path(f['path']).read_text())],
                                 names[:count])


if __name__ == '__main__':
    unittest.main()
