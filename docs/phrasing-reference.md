# One-stroke phrasing

Press all the keys together. For a verb-first phrase, start with `TW`
and the left-hand keys for the verb. Add an ending such as `-B` for “a”,
`-PB` for “an” or `-T` for “the”. Right S marks the third-person singular
and right D marks the past. Only “was” needs both.

| Verb first | a | an | the |
| --- | --- | --- | --- |
| have | `TWHB` | `TWH-PB` | `TWH-T` |
| has | `TWHBS` | `TWH-PBS` | `TWH-TS` |
| had | `TWHBD` | `TWH-PBD` | `TWH-TD` |
| are | `TWRB` | `TWR-PB` | `TWR-T` |
| is | `TWRBS` | `TWR-PBS` | `TWR-TS` |
| were | `TWRBD` | `TWR-PBD` | `TWR-TD` |
| was | `TWRBSD` | `TWR-PBSD` | `TWR-TSD` |
| be | `TWREB` | `TWREPB` | `TWRET` |
| do | `TKWHB` | `TKWH-PB` | `TKWH-T` |
| does | `TKWHBS` | `TKWH-PBS` | `TKWH-TS` |
| did | `TKWHBD` | `TKWH-PBD` | `TKWH-TD` |

The same rule works with other endings. With `-P` for “it”, write
`TKWH-P` for “do it”, `TKWH-PS` for “does it” and `TKWH-PD` for “did it”.
Some verbs include star or U in the starter. Keep those keys for every
form of the verb. The [chord guide](../tools/phrase-search/TW.md) lists
the starters and has a practice list.

## When the subject comes first

Use `TWHU` for “he”, `STWHU` for “she” and `TWRU` for “we”.
In this order the right hand supplies the verb. For example, `-S` gives
the appropriate form of “be” and `-F` gives “have”.

| Phrase | Stroke |
| --- | --- |
| he is a | `TWHUBS` |
| we are a | `TWRUBS` |
| she has | `STWHUF` |
| she had | `STWHUFD` |
| she had the | `STWHUFTD` |
| had she | `TWH-RBD` |

Right T means “the” throughout the phrase dictionaries, including phrases
without a verb such as `STPW-T` for “if the”.

## Trying it

Stoin loads [the bundled phrases](../stoin-phrases.json) alongside Lapwing.
The default dictionary omits strokes that would interfere with Lapwing
entries or suffixes. A fresh checkout includes everything needed for phrasing.
You can test a chord without starting capture.

```sh
make release
./build/macos/release/stoin --lookup TWHBS
```

For the [web trainer](stoin-srs-web.md#phrasing-trainer), run `make srs-web`
and open [Phrasing](http://127.0.0.1:8080/phrasing). Select **First TW phrases**
or choose a **Verb first** set and press **Restart**.

## Using Phoenix

To use Phoenix for regular words, check the full set of phrases against
your dictionaries. From the project root, run the following with Python 3
and Make. Omit the AUGMENTATIONS option if you only have Phoenix.

```sh
make tw PHOENIX="$HOME/Downloads/phoenix.json" AUGMENTATIONS="$HOME/Downloads/phoenix-augmentations.json"
./build/macos/release/stoin --config build/tw/phoenix-config.json --lookup STWHUFD
```

The resulting configuration includes [the additional strokes](../stoin-phrases-extra.json)
that Lapwing reserves. Both phrase files come from Stoin's own grammar.
The checker rejects a collision before writing the files. Run it again
after changing the source dictionaries.

To use this setup by default, copy `build/tw/phoenix-config.json` to
`stoin-config.local.json` in the repository root. If you already have a
local configuration, keep your settings and update its dictionary list.
Restart Stoin and the web trainer after changing configuration files.
Use `--config stoin-config.json` with Stoin or `-config stoin-config.json`
with the trainer to select the bundled Lapwing setup explicitly.

## Editing the rules

Edit [the grammar](../tools/phrase-search/phrasing.json) or
[the assignments](../tools/phrase-search/tw.json), then run `make tw`
and `make test-tw`. Rebuilding the bundled dictionaries only uses project
files. Pass your Phoenix paths as above to check them at the same time.

In a configuration file, `{"path": "stoin-phrases.json", "phrasing": true}`
identifies a phrase dictionary to the trainer. The engine loads it as an
ordinary dictionary. Later entries still take precedence, including custom
overrides. Commands and personal entries belong in their own files.
