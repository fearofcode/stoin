"""Compile Stoin's original grammar into an optional one-stroke TW/SK dictionary."""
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
CLASSES = ('TW', 'TW+U', 'SK', 'SK+U')
CONFIG_PREFIXES = {0: 'basic-', 1: 'tw-only-', 3: ''}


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
        left, right = 'STKPWHR', '-FRPBLGTSDZ'
        names = [left, right, 'A', 'O', 'AO', '*', 'E', 'U', '-F', '-D', '-T', '-Z', 'TW', 'SK']
        names += [key for _, key, _ in all_rows]
        for values in spec.values():
            names.extend(values.values())
        for bank in (iv['stems'], iv['tails'], fv['starters'], fv['enders']):
            names.extend(row['stroke'] for row in bank)
        names.extend(spec['forms'])
        b = self.bits = parse(probe, names)
        self.left, self.right = b[left], b[right]
        self.tail_mask = (self.right ^ b['-D']) | b['O']
        self.operators = b['A'] | b['O'] | b['*'] | b['E']
        self.end_mask = self.right ^ b['-D'] ^ b['-F']

        self.codes = {name: {key: b[stroke] for key, stroke in table.items()}
                      for name, table in spec.items()}
        for table in ('starters', 'initial', 'short_aliases'):
            for stroke in self.codes[table].values():
                if stroke & ~(self.left | b['U']):
                    raise ValueError(f'Unexpected key in {table}')
                self.group(stroke)
        self.starters = {b[r['stroke']]: self.codes['starters'][r['id']] for r in fv['starters']}
        self.initial = {b[r['stroke']]: self.codes['initial'][r['forms'][0]['text']] for r in iv['stems']}
        self.forms = {b[key]: value for key, value in self.codes['forms'].items()}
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
        else:
            raise ValueError('Missing TW or SK marker')
        return index + bool(bits & b['U'])

    def tail(self, text):
        if text.endswith(' the'):
            return combine(self.codes['tails'][text[:-4]], self.codes['tails']['the'])
        return self.codes['tails'][text]

    def remap(self, layer, old):
        b = self.bits
        left = old & self.left
        if layer == '1':  # Verb first. O belongs to the tail.
            return combine(self.initial[left], self.forms[old & ~(self.left | self.tail_mask)],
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
    """Retain the complete original TW trial, including like and verb + object combinations."""
    subjects = ('I', 'you', 'he', 'she', 'it', 'we', 'they')
    objects = ('', 'the', 'a', 'an', 'it', 'her', 'you')
    tails = objects[1:] + ('she', 'he', 'I', 'we', 'they')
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
    for verb, tail, past in product(('have', 'be'), tails, (False, True)):
        yield (combine(b['TW'], codes['verbs'][verb], layout.tail(tail), b['-D'] if past else 0),
               finite(tail if tail in subjects else 'it', verb, past) + ' ' + tail)
    for word in ('if', 'at', 'in', 'for'):
        starter = codes['short_aliases'].get(word, codes['starters'][word])
        for tail in tails if word == 'if' else objects[1:]:
            yield combine(starter, layout.tail(tail)), word + ' ' + tail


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
    _, reserved = reservations(probe, dictionaries)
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
    print(f'{len(table):,} strokes for {len(coverage):,} distinct texts including the TW trial')


def write_files(output, probe, layout, table, dictionaries):
    output.mkdir(parents=True, exist_ok=True)
    names = format_strokes(probe, sorted(table))
    paths = []
    for i, slug in enumerate(('tw', 'tw-u', 'sk', 'sk-u')):
        path = output / (slug + '.json')
        save(path, {name: table[k] for k, name in names.items() if layout.group(k) == i})
        paths.append(str(path))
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
    parser.add_argument('--phoenix', type=Path, required=True)
    parser.add_argument('--extra', type=Path, action='append', default=[])
    args = parser.parse_args()
    dictionaries = [args.phoenix, *args.extra, 'lapwing-commands.json', 'stoin-custom.json']
    layout, table, coverage = compile_layout(args.probe, args.engine)
    reserved = validate(args.probe, table, dictionaries)
    summary(layout, table, coverage, combinations(args.engine, False), reserved)
    output = Path('build/tw')
    write_files(output, args.probe, layout, table, dictionaries)
    print(f'No conflicts. Use --config {output}/config.json to try all classes.')


if __name__ == '__main__':
    main()
