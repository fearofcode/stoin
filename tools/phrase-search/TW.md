# Phrase chord guide

For a verb-first phrase, `TW` marks the phrase and the other left-hand
keys identify the verb. Start with `H` for “have” or `R` for “are”.
Keep that starter as you change the ending or tense. Each example below
is a single stroke.

| Ending | have | has | had | are | is | were | was |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `-B` a | `TWHB` | `TWHBS` | `TWHBD` | `TWRB` | `TWRBS` | `TWRBD` | `TWRBSD` |
| `-T` the | `TWH-T` | `TWH-TS` | `TWH-TD` | `TWR-T` | `TWR-TS` | `TWR-TD` | `TWR-TSD` |

The hyphen tells you where the right hand starts when the spelling
would otherwise be ambiguous. `TWH-T` adds right T to `TWH`.

## Verb first

Add right S for the third-person singular or right D for the past.
Use both for “was”. No ending uses either key, so this works even for
“to” (`-G`) and “that” (`-BG`). For example, `TWHG` is “have to”,
`TWHGS` is “has to” and `TWHGD` is “had to”.

| Form | Add | Example | Phrase |
| --- | --- | --- | --- |
| Base | | `STWHBG` | see that |
| Third-person singular | `-S` | `STWHBGS` | sees that |
| Past | `-D` | `STWHBGD` | saw that |
| Present participle | `E` | `STWHER` | seeing her |
| Infinitive | `AE` | `STWHAER` | to see her |
| Can | `A` | `STWHAR` | can see her |
| Could | `A-D` | `STWHARD` | could see her |

The be row starts with “are”. Use E for bare “be”, as in `TWREB`
for “be a”. The grammar has no participle row for “have” or “be”.
For questions ending in “I”, add `OP` to the have, do or be starter.
For example, `TKWHOP` is “do I”, `TKWHOPD` is “did I”, `TWROP` is
“am I” and `TWROPSD` is “was I”.

### Verb starters

The table gives the complete starter. Star and U select additional verbs.
When either appears in a starter, keep it across the entire row.
For example, `STWHB` gives “see a” and `STWH*B` gives “show a”.
Add right S to either for “sees a” or “shows a”.

| Starter | Verb | Same starter with star | Verb |
| --- | --- | --- | --- |
| `TWH` | have | | |
| `TWR` | are | `TWR*` | want |
| `TKWH` | do | `TKWH*` | think |
| `STWH` | see | `STWH*` | show |
| `STWR` | say | `STWR*` | try |
| `TKPWH` | go | `TKPWH*` | catch |
| `TKWHR` | come | `TKWHR*` | call |
| `STWHR` | take | `STWHR*` | sell |
| `STPWH` | know | `STPWH*` | put |
| `STKWH` | understand | `STKWH*` | read |
| `STKWR` | remember | `STKWR*` | store |
| `STKPWH` | get | `STKPWH*` | need |
| `STKWHR` | look | `STKWHR*` | steal |
| `TPWHU` | make | `TPWH*U` | pick |
| `TWHRU` | tell | `TWHR*U` | hold |
| `TPWHRU` | pull | `TPWHR*U` | believe |
| `STPWRU` | give | `STPWR*U` | find |
| `STPWHRU` | happen | `STPWHR*U` | spell |
| | | `STKW*` | ask |
| | | `TKWR*` | work |
| | | `TPWR*` | run |
| | | `STKPWHR*` | expect |
| | | `TPW*U` | become |
| | | `STKW*U` | use |
| | | `TKWR*U` | keep |
| | | `STKWR*U` | feel |

### Shared endings

Right T appears exactly when the phrase contains “the”. For “of the”,
“up the” and “all the”, add `-T` to the ending for “of”, “up” or “all”.

| the | a | an | it | she | he | you | her |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `-T` | `-B` | `-PB` | `-P` | `-RB` | `-RPB` | `-RP` | `-R` |

See [the assignments](tw.json) for every ending. The same ending works
in other phrase families. For example, `TWHUFPBGS` is “he knows that”,
with `-FPS` for “know” and `-BG` for “that”.

## Subject first

| I | you | he | she | it | we | they |
| --- | --- | --- | --- | --- | --- | --- |
| `STW` | `TKWHU` | `TWHU` | `STWHU` | `TPW` | `TWRU` | `STWRU` |

Use the right hand for the verb. For example, add `-F` for have,
`-S` for be or `-L` for like. The subject determines agreement.
Compare `TWHBS` for “has a” with `TWHUBS` for “he is a”.
Changing the order of “she had” (`STWHUFD`) gives “had she” (`TWH-RBD`).

Use `-D` for past tense, star for a negative, A for can, O for should
and AO for will. Adding D changes can to could and will to would.
E gives the progressive and `-Z` gives the perfect. The auxiliary-only
slot is `-FS`. For example, `STWHAOEUFPBSZ` is “she will have been working”.

## Practice

Run `make srs-web` and open [the trainer](http://127.0.0.1:8080/phrasing).
Choose a pasted phrase list, turn on hints and press **Restart**.

```text
have a
has a
had a
he is a
are a
is a
were a
was a
we are a
do it
does it
did it
do I
did I
she had
she had the
had she
if the
```

The trainer groups strokes by the first pair present on the left in the
order TW, SK, WH. U selects a second set of starters in each class.
Only TW and TW with U contain verb-first rows. The other classes make
room for subjects and nonverb prefixes. For a phrase without a verb,
combine the starter and ending directly.

| Class | Starter | Stroke | Phrase |
| --- | --- | --- | --- |
| TW | `STPW` if | `STPW-T` | if the |
| TW with U | `STWU` someone | `STWUFD` | someone had |
| SK | `SKWH` with | `SKWH-T` | with the |
| SK with U | `SKPRU` up | `SKPRUT` | up the |
| WH | `KPWH` who | `KPWH-S` | who is |
| WH with U | `KPWHU` what | `KPWHUT` | what the |

## Regeneration and coverage

The compiler enumerates the [original grammar](phrasing.json), checks
that every multiword text remains available, and rejects strokes with
two meanings. Each starter must work for its whole row. For example,
`TKWH` works for “do” where `TKW` would conflict with Phoenix on
`TKW-PB` for “do an”. The checker protects direct entries, strokes in
longer outlines, automatic suffixes and bases that could change suffix
readings. The default dictionary omits strokes reserved by Lapwing.
See [setup and regeneration](../../docs/phrasing-reference.md) for how
to check Phoenix and load the full set.

Run `make tw` to print coverage and generate separate practice files under
`build/tw/`. The report counts distinct multiword texts once, in the first
class that supplies each one. The grammar includes fragments and unusual
combinations. These counts measure coverage of the grammar, independent
of how often each phrase occurs in dictation.

Use `basic-config.json` for TW, `tw-only-config.json` for both TW classes
and `config.json` for all six classes. The corresponding `*-trainer.json`
files and `trainer.json` contain just the phrase tables. These practice
files are disposable. The bundled dictionaries in the project root
survive `make clean`.
