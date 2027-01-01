# Searching for final-verb strokes

This offline experiment compares final-verb (FV) layouts for regular strokes.
For Stoin's active phrasing system, see [the phrasing guide](../../docs/phrasing-reference.md).

The search can change the subject on the left,
the verb on the right, or both. It keeps the `U` marker, operators, structures,
agreement and past-tense `-D` rule.

## Try a layout

Run this from the Stoin repository root with Python 3, Make and a C compiler.
The script builds its helpers using the project Makefile. It uses only the
Python standard library. Supply your own Phoenix dictionary.

```sh
python3 tools/phrase-search/search.py \
  --phoenix "$HOME/Downloads/phoenix.json" \
  --keep-starter he,she,you,so,someone,also \
  --max-right 6 --max-pinky 3 \
  --out build/phrase-search/both
```

Read `report.md` in the output directory for the new chords, example phrases
and collision counts. `conflicts.tsv` lists individual strokes. Rerunning with
the same output directory replaces those files and `candidate.json`.

Use `candidate.json` as input to a later search with `--phrasing`.
The app itself loads ordinary dictionaries.

## Change the tradeoff

- The default `--mode both` rejects FV conflicts with either Phoenix or the
  enabled word and command dictionaries in [stoin-config.json](../../stoin-config.json). The two
  dictionaries are checked separately. Repeat `--lapwing FILE` to specify a
  different comparison stack in load order.
- `--mode phoenix` keeps Phoenix as a hard constraint and charges a penalty for
  each Lapwing conflict. Increase `--lapwing-weight` from its default of 5 to
  put more weight on Lapwing.
- `--keep-starter he,she` fixes those subjects. Include `empty` to keep
  starterless phrases free of left-hand keys. `--keep-ender be,go+to` fixes
  both tenses of those endings. Include `aux` to keep the auxiliary-only slot
  empty. Pins can make the problem infeasible. Use the IDs in the report.
- `--max-left` and `--max-right` limit the size of a starter or present-tense
  ender. `--max-pinky` counts right-hand T, S, D and Z including the extra D
  in the past tense. These limits do not measure reach or comfort.
- `--phrasing FILE` selects a different source layout in Stoin's shared-bank
  format. The default is [`phrasing.json`](phrasing.json) in this directory.

For example, to keep more familiar assignments at the cost of some Lapwing
conflicts, run the same search with Phoenix priority.

```sh
python3 tools/phrase-search/search.py --mode phoenix \
  --keep-starter he,she,you,so,someone,also \
  --max-right 6 --max-pinky 3 \
  --out build/phrase-search/phoenix
```

## What the report means

The C helper loads each dictionary through Stoin. A direct entry, including a
command, occupies its stroke. It also checks automatic suffix translations
with the engine. For example, a dictionary entry for `HUBL` plus a plural
suffix can take `HUBLS` even if the latter has no entry. The tool conservatively
reserves components of longer outlines and strokes that can complete one
with a folded suffix. Each hit is counted once, with direct matches first.

The search checks all valid FV combinations, including alternate ways to
write the same phrase. The restricted starter and auxiliary-only ender keep
their grammar rules even if the search assigns keys to them. Each verb with
a suffix, such as “go to”, has its own ender. The search favors retaining
the original relationship to the base verb.

Nonverb (NV) prefixes follow their shared starters. The tool penalizes and
reports NV conflicts, but they can remain. Initial verbs and the shared
IV/NV tails are unchanged. The engine loads each candidate and verifies that
the set of phrase texts is unchanged before the tool publishes the files.

## How the search works

Each possible left chord has a set of compatible right chords. Several greedy
starting layouts trade off retaining current starters against retaining
enders. For each start, the solver alternates between hands. With one hand
fixed it uses the Hungarian algorithm to assign unique chords on the other.
A final pass holds the base verbs fixed and fits the suffixed forms.

Moving an assignment costs 400 points. Dropping an old key costs 10, adding
one costs 4, and each key in a changed chord costs 3. Breaking a suffix rule
costs 50 plus 10 per missing base key. NV hits add one point for Phoenix and
half a point for Lapwing, rounded down per starter. These are heuristics.
More `--starts` or a different `--seed` may find a better layout. A failed
search does not prove that no solution exists.

Run `make test-phrase-search` for the tool tests. They use local fixtures
and do not require Phoenix.
