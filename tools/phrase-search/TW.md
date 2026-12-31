# TW and SK phrase trial

This is an optional one-stroke dictionary. The vocabulary and inflections come
from [Stoin's original grammar](phrasing.json). [The new assignments](tw.json)
specify starters, verb chords, tails and form changes. They do not require a
Magnum dictionary. Phoenix is used to check for conflicts.

## Try it

From the repository root, run `make tw` with your own Phoenix dictionary.
The default is `~/Downloads/phoenix.json`. To use augmentations too, run

```sh
make release
make tw AUGMENTATIONS="$HOME/Downloads/phoenix-augmentations.json"
./build/macos/release/stoin --config build/tw/config.json --lookup STWHFTD
```

The lookup should print `STWHFTD -> she had the`. Stop any current capture
session before trying the dictionary on a machine.

```sh
./build/macos/release/stoin --config build/tw/config.json --no-hint-index --print-suggestions
```

Drop the trial flags on your next launch to return to your normal setup.
The three configurations under `build/tw/` let you learn the classes in stages.

| Config | Included classes | Phrases from the old grammar |
| --- | --- | ---: |
| `basic-config.json` | TW | 90,609 |
| `tw-only-config.json` | TW and TW with U | 171,201 |
| `config.json` | Both TW classes plus SK and SK with U | 234,292 |

The corresponding `basic-trainer.json`, `tw-only-trainer.json` and
`trainer.json` contain only the phrase dictionaries. With the dictionary-based
web trainer, use these to keep Phoenix briefs out of pasted drills.

```sh
go run ./cmd/stoin-srs-web -addr 127.0.0.1:8081 -db :memory: -hint-index= -config build/tw/trainer.json
```

Open [the trainer](http://127.0.0.1:8081/phrasing) and select a pasted list.
Try these in order with hints on.

```text
he has
he had
she had
she had the
she had a
had she
had the
if the
at the
someone had
with the
up the
```

## Reading a chord

Each starter has one assigned class. Read the TW keys first if the chord
contains both left T and W. Otherwise it belongs to SK. U selects another
set of starters within either class. You learn the starter once and use it
across the row. There is no need to guess which marker avoids a collision
for an individual phrase.

| Class | Example starter | Example stroke | Text |
| --- | --- | --- | --- |
| TW | `STWH` she | `STWHFD` | she had |
| TW with U | `STWU` someone | `STWUFD` | someone had |
| SK | `SKWH` with | `SKWH-T` | with the |
| SK with U | `SKPRU` up | `SKPRUT` | up the |

The starter table gives the **whole** starter, including the marker.
For example, `STW` is “I” and `STWU` is “someone”. Adding the same verb
`-F` and past `-D` produces `STWFD` and `STWUFD`. When a vowel is present
the written hyphen can disappear.

### Shared endings

In every generated phrase, right T is present exactly when the word “the”
is present. The generated phrases preserve these common ending assignments.

| the | a | an | it | she | he | you | her |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `-T` | `-B` | `-PB` | `-P` | `-RB` | `-RPB` | `-RP` | `-R` |

For “of the”, “up the” and “all the”, add `-T` to the ending for “of”,
“up” or “all”. When an old verb has a suffix, it uses the same tail
as the other classes. For instance, “know” takes `-FPS` and “that”
takes `-BG`, giving `TWHFPS` for “he knows” and `TWHFPBGS` for “he knows that”.

### Subject then verb

| I | you | he | she | it | we | they |
| --- | --- | --- | --- | --- | --- | --- |
| `STW` | `TKWH` | `TWH` | `STWH` | `TPW` | `TWR` | `STWR` |

Add a verb such as `-F` have, `-S` be or `-L` like. Use `-D` for past tense,
`*` for a negative, A for can, O for should and AO for will. Adding D
changes can to could and will to would. E gives the progressive and
`-Z` gives the perfect. The auxiliary-only slot is `-FS`. For example,
`STWHAOERPGZ` is “she will have been working”.

The original trial also supplies short forms with a basic object after
have, be or like. Its `TW` plus `-F` or `-S` can put the verb first.
`TWFRBD` is “had she”, and `STWHFD` is “she had”.
Use `STPWR` for “for” throughout. The trial's shorter `TPWR` also works
with “the”, “a”, “an”, “it”, “her” and “you”.

### Other forms

A nonverb combines the starter and a tail directly. For example, `STPW-T`
is “if the” and `TWHR-T` is “at the”. The larger verb-first class uses its
own stem table and the same tails. E marks the basic finite form, ED the
past, AE the base form, star the participle, star with E the infinitive,
A the can form and AD the could form. The verb “be” also has separate
“are” and “were” forms. A phrase can have several regular outlines when
the original rules and the short forms overlap.

**The roles matter.** A chord cluster has a fixed meaning in its slot.
For instance, `TWH` starts “he” in subject-first phrases and is the
verb-first stem for “has”. Star marks negation in the subject-first
class and a participle in the verb-first class. The stricter right-T rule
holds across all classes. Normal Phoenix entries keep their own behavior.

## What the coverage measures

The C grammar enumerates every valid outline, including alternate outlines.
Coverage counts distinct texts containing a space, once each, credited to
the first class that supplies one. The baseline adds TW to each text's
preferred old outline and counts only unblocked chords with a single meaning.
The old grammar generates fragments
and awkward combinations as well as common phrases. This measure does
not estimate how often a phrase occurs in dictation or how comfortable
its stroke will be.

The compiler uses fixed assignments. It rejects ambiguous assignments or
a conflict with a protected stroke instead of silently moving an individual
phrase. Checks cover direct entries, parts of longer entries, automatic
suffixes and the bases that could change an existing suffix reading. Rerun
the build after changing your dictionaries. A failed check leaves the last
successful build in place.

Run `make test-tw` for tests without private dictionaries. The versioned
inputs are the grammar, the assignment table and the compiler, including its
short-form rules. Local configurations and generated dictionaries go under
`build/tw/`, which Git ignores and `make clean` removes.
