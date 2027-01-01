"""Compile the bundled TW/SK/WH dictionaries from Stoin's phrase grammar."""
import argparse
from collections import Counter
from itertools import product
import json
from pathlib import Path
import subprocess

from dictionary_probe import format_strokes, reservations, save

HERE = Path(__file__).resolve().parent
GRAMMAR = HERE / 'phrasing.json'
LAYOUT = HERE / 'tw.json'
CLASSES = ('TW', 'TW+U', 'SK', 'SK+U', 'WH', 'WH+U')
CONFIG_PREFIXES = {0: 'basic-', 1: 'tw-only-', 5: ''}
BUNDLE = Path('stoin-phrases.json')
EXTRA = Path('stoin-phrases-extra.json')
LAPWING = ['lapwing-base.json', 'lapwing-commands.json']


def parse(probe, outlines):
    names = sorted(set(outlines) - {''})
    data = subprocess.check_output([probe, '--parse'], input=''.join(s+'\n' for s in names), text=True)
    values = list(map(int, data.splitlines()))
    if len(values) != len(names):
        raise ValueError('Incomplete stroke data from the C parser')
    return {'': 0, **dict(zip(names, values))}


def combinations(engine, all_outlines=True):
    command = [engine] + (['--all'] if all_outlines else []) + [GRAMMAR]
    data = subprocess.check_output(command).decode('utf-8').split('\0')
    if data.pop() or len(data) % 3:
        raise ValueError('Invalid grammar export')
    return list(zip(data[::3], data[1::3], data[2::3]))


def combine(*parts):
    bits = 0
    for part in parts:
        if bits & part:
            raise ValueError(f'Overlapping fields in {parts}')
        bits |= part
    return bits


class Layout:
    def __init__(self, probe, all_rows):
        src = json.loads(GRAMMAR.read_text())
        spec = json.loads(LAYOUT.read_text())
        fv, iv = src['final_verbs'], src['initial_verbs']
        self.verb_tails = [row['text'] for row in iv['tails'] if row['text']]
        left, right = 'STKPWHR', '-FRPBLGTSDZ'
        names = [left, right, 'A', 'O', 'AO', '*', 'E', 'U', '-F', '-S', '-D', '-T', '-Z', 'TW', 'SK', 'WH']
        names += [key for _, key, _ in all_rows]
        for values in spec.values():
            names.extend(values.values())
        for bank in (iv['stems'], iv['tails'], fv['starters'], fv['enders']):
            names.extend(row['stroke'] for row in bank)
        # The C export uses the original form keys. Translate them by role.
        # In the be row the unmodified form is "are", and E supplies "be".
        forms = {'AE': '', '': '-S', '-D': '-D', '*': 'E', '*E': 'AE', 'A': 'A', 'A-D': 'A-D'}
        be_forms = {**forms, 'A*E': '', 'E-D': '-D', '-D': '-SD', 'AE': 'E'}
        for mapping in (forms, be_forms):
            names.extend(mapping)
            names.extend(mapping.values())
        b = self.bits = parse(probe, names)
        self.left, self.right = b[left], b[right]
        self.tail_mask = (self.right ^ b['-D']) | b['O']
        self.operators = b['A'] | b['O'] | b['*'] | b['E']
        self.end_mask = self.right ^ b['-D'] ^ b['-F']

        self.codes = {name: {key: b[stroke] for key, stroke in table.items()}
                      for name, table in spec.items()}
        # Allocate complete verb rows before sharing any endings with the
        # other families. A subject owns its prefix with and without star.
        subjects = set(self.codes['starters'].values())
        for stroke in subjects:
            if stroke & ~(self.left | b['U']):
                raise ValueError('Unexpected key in subject starter')
            self.group(stroke)
        for verb, stem in self.codes['initial'].items():
            if (stem & b['TW'] != b['TW'] or not stem & (self.left ^ b['TW'])
                    or stem & ~(self.left | b['U'] | b['*'])):
                raise ValueError(f'Expected TW and a left-hand verb in {verb!r}')
            if stem & ~b['*'] in subjects:
                raise ValueError(f'Verb and subject share the starter for {verb!r}')
        allowed_tail = (self.right | b['O']) & ~(b['-S'] | b['-D'])
        for word, tail in self.codes['tails'].items():
            if tail & ~allowed_tail:
                raise ValueError(f'Unexpected key in ending {word!r}')
        self.initial_forms = {}
        for stem in iv['stems']:
            base = next(f['text'] for f in stem['forms'] if f['stroke'] == 'AE')
            mapping = be_forms if base == 'be' else forms
            for form in stem['forms']:
                old = combine(b[stem['stroke']], b[form['stroke']])
                self.initial_forms[old] = combine(self.codes['initial'][base], b[mapping[form['stroke']]])
        self.starters = {b[r['stroke']]: self.codes['starters'][r['id']] for r in fv['starters']}
        self.tails = {b[r['stroke']]: self.tail(r['text']) for r in iv['tails']}
        self.enders = {}
        for row in fv['enders']:
            if not row['past']:
                self.enders[b[row['stroke']]] = combine(
                    self.codes['verbs'][row.get('verb', 'aux')], self.tail(row.get('suffix', '')))

    def group(self, bits):
        b = self.bits
        if bits & b['TW'] == b['TW']:
            index = 0
        elif bits & b['SK'] == b['SK']:
            index = 2
        elif bits & b['WH'] == b['WH']:
            index = 4
        else:
            raise ValueError('Missing TW, SK or WH marker')
        return index + bool(bits & b['U'])

    def tail(self, text):
        if text.endswith(' the'):
            return combine(self.codes['tails'][text[:-4]], self.codes['tails']['the'])
        return self.codes['tails'][text]

    def remap(self, layer, old):
        b = self.bits
        left = old & self.left
        if layer == '1':  # Verb first. O belongs to the tail.
            return combine(self.initial_forms[old & ~self.tail_mask],
                           self.tails[old & self.tail_mask])
        if layer == '2':  # Verb last. U now selects a starter bank, F is available for "have".
            return combine(self.starters[left], old & self.operators, old & b['-D'],
                           b['-Z'] if old & b['-F'] else 0, self.enders[old & self.end_mask])
        if layer == '3':  # Same starter as verb last, same tail as verb first.
            return combine(self.starters[left], self.tails[old & self.tail_mask])
        raise ValueError(f'Unknown grammar layer {layer}')


def finite(subject, verb, past):
    if verb == 'be':
        plural = subject in ('we', 'you', 'they')
        if past:
            return 'were' if plural else 'was'
        return 'are' if plural else 'am' if subject == 'I' else 'is'
    if past:
        return {'have': 'had', 'like': 'liked'}[verb]
    if subject in ('he', 'she', 'it'):
        return {'have': 'has', 'like': 'likes'}[verb]
    return verb


def short_forms(layout):
    """Extra subject-verb-object phrases and inversions with I."""
    subjects = ('I', 'you', 'he', 'she', 'it', 'we', 'they')
    objects = ('', 'the', 'a', 'an', 'it', 'her', 'you')
    b, codes = layout.bits, layout.codes
    modals = {'': ('', ''), 'A': ('can', 'could'), 'O': ('should',), 'AO': ('will', 'would')}
    for subject, verb, obj, op, negative in product(subjects, ('have', 'be', 'like'), objects, modals, (False, True)):
        for past, modal in enumerate(modals[op]):
            if modal:
                aux = ('cannot' if modal == 'can' else modal + ' not') if negative else modal
                predicate = aux + ' ' + verb
            elif negative and verb != 'be':
                aux = 'did' if past else 'does' if subject in ('he', 'she', 'it') else 'do'
                predicate = aux + ' not ' + verb
            else:
                predicate = finite(subject, verb, past) + (' not' if negative else '')
            yield (combine(codes['starters'][subject.lower()], b[op], b['*'] if negative else 0,
                           codes['verbs'][verb], layout.tail(obj), b['-D'] if past else 0),
                   (subject + ' ' + predicate + ' ' + obj).strip())
    # The original tail bank omits "I". Keep the extra inversions on
    # their regular verb rows, including the agreement in "am I".
    for verb, present, past in [('have', 'have', 'had'), ('do', 'do', 'did'), ('be', 'am', 'was')]:
        bits = combine(codes['initial'][verb], layout.tail('I'))
        yield bits, present + ' I'
        yield combine(bits, b['-D'], b['-S'] if verb == 'be' else 0), past + ' I'
    yield combine(codes['starters']['if'], layout.tail('I')), 'if I'


def compile_layout(probe, engine):
    rows = combinations(engine)
    layout = Layout(probe, rows)
    table, coverage = {}, {}

    def add(bits, text):
        if bool(bits & layout.bits['-T']) != ('the' in text.split()):
            raise ValueError(f'Inconsistent -T in {text!r}')
        if table.setdefault(bits, text) != text:
            stroke = format_strokes(probe, [bits])[bits]
            raise ValueError(f'{stroke} gives both {table[bits]!r} and {text!r}')
        coverage[text] = min(coverage.get(text, len(CLASSES)), layout.group(bits))

    for layer, stroke, text in rows:
        if ' ' in text:
            add(layout.remap(layer, layout.bits[stroke]), text)
    for bits, text in short_forms(layout):
        add(bits, text)
    return layout, table, coverage


def validate(probe, table, dictionaries):
    reserved = reservations(probe, dictionaries)
    collisions = sorted(reserved.intersection(table))
    if collisions:
        examples = format_strokes(probe, collisions[:6])
        preview = ', '.join(f'{name} ({table[k]})' for k, name in examples.items())
        raise ValueError(f'{len(collisions)} protected strokes including {preview}. No files written.')
    return reserved


def summary(layout, table, coverage, preferred, reserved):
    legacy = {text for _, _, text in preferred if ' ' in text}
    if not legacy <= coverage.keys():
        raise ValueError('The new dictionary lost texts from the original grammar')
    print(f'{len(legacy):,} distinct multiword texts from the original grammar')
    # Baseline without reassigning any keys. Adding TW can merge distinct starters.
    marked = Counter(layout.bits[stroke] | layout.bits['TW']
                     for _, stroke, text in preferred if ' ' in text)
    simple = sum(count == 1 and bits not in reserved for bits, count in marked.items())
    print(f'{simple:,} unambiguous, unblocked texts by simply adding TW')
    print('Class   Added     Total     Share')
    total = 0
    for i, group in enumerate(CLASSES):
        count = sum(coverage[t] == i for t in legacy)
        total += count
        print(f'{group:5} {count:7,} {total:9,} {total/len(legacy):9.2%}')
    # Count a text once even if the grammar supplies multiple ways to write it.
    lengths = {}
    for bits, text in table.items():
        if text in legacy:
            lengths[text] = min(lengths.get(text, 23), bin(bits).count('1'))
    for cap in (6, 8, 10, 12):
        print(f'{sum(v <= cap for v in lengths.values()):,} old texts fit in {cap} keys or fewer')
    print(f'{len(table):,} strokes for {len(coverage):,} distinct texts including short forms')


def bundled_tables(probe, table):
    # Split solely against the distributed Lapwing files. A local dictionary
    # must never change the contents of either checked-in file.
    blocked = reservations(probe, LAPWING)
    common, extra = {}, {}
    for bits, stroke in format_strokes(probe, sorted(table)).items():
        target = extra if bits in blocked else common
        target[stroke] = table[bits]
    return common, extra, blocked


def phrase_file(path):
    return {'path': str(path), 'phrasing': True}


def write_files(output, probe, layout, table, dictionaries):
    output.mkdir(parents=True, exist_ok=True)
    names = format_strokes(probe, sorted(table))
    paths = []
    for i, group in enumerate(CLASSES):
        slug = group.lower().replace('+', '-')
        path = output / (slug + '.json')
        save(path, {name: table[k] for k, name in names.items() if layout.group(k) == i})
        paths.append(phrase_file(path))
        if i in CONFIG_PREFIXES:
            prefix = CONFIG_PREFIXES[i]
            save(output / (prefix + 'config.json'), {
                'word_list': 'american_english_words.txt',
                'dictionaries': paths + list(map(str, dictionaries)),
            })
            save(output / (prefix + 'trainer.json'), {'dictionaries': paths})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', type=Path, required=True)
    parser.add_argument('--probe', type=Path, required=True)
    parser.add_argument('--phoenix', type=Path)
    parser.add_argument('--extra', type=Path, action='append', default=[])
    args = parser.parse_args()
    if args.extra and not args.phoenix:
        parser.error('--extra requires --phoenix')
    layout, table, coverage = compile_layout(args.probe, args.engine)
    common, extra, blocked = bundled_tables(args.probe, table)
    if args.phoenix:
        dictionaries = [args.phoenix, *args.extra, 'lapwing-commands.json', 'stoin-custom.json']
        reserved = validate(args.probe, table, dictionaries)
    else:
        dictionaries = [*LAPWING, 'stoin-custom.json']
        reserved = blocked
    print('Full grammar before filtering for Lapwing')
    summary(layout, table, coverage, combinations(args.engine, False), reserved)
    save(BUNDLE, common)
    save(EXTRA, extra)
    print(f'Bundled {len(common):,} Lapwing-compatible strokes. Kept {len(extra):,} separately.')
    output = Path('build/tw')
    if not args.phoenix:
        table = {k: v for k, v in table.items() if k not in blocked}
    write_files(output, args.probe, layout, table, dictionaries)
    if args.phoenix:
        # This config can be copied to the root and survives a clean build.
        save(output / 'phoenix-config.json', {
            'word_list': 'american_english_words.txt',
            'dictionaries': [phrase_file(BUNDLE), phrase_file(EXTRA), *map(str, dictionaries)],
        })
        print(f'Phoenix verified. Use --config {output}/phoenix-config.json to try it.')


if __name__ == '__main__':
    main()
