# Stoin SRS Web App

Run the SQLite-backed browser app:

```sh
make srs-web
```

The default URL is:

```text
http://127.0.0.1:8080
```

Use a custom database or address directly:

```sh
go run ./cmd/stoin-srs-web --db practice.sqlite3 --addr 127.0.0.1:8090
```

The app introduces at most 10 new cards per local calendar day from one shared
pool of groups named `Mandatories`, `Briefs`, or `Phrases` (case-insensitive).
Change that combined limit with `--daily-new-limit`; use `0` to keep all new
cards queued:

```sh
go run ./cmd/stoin-srs-web --daily-new-limit 10
```

Cards already in introductory learning in those three groups consume the same
capacity. If 10 or more are still learning, the app introduces no queued cards;
as that backlog graduates, open slots can be filled without exceeding 10 newly
introduced cards in the same day.

While Stoin is running, it publishes `.stoin-runtime-hints.json` from its
resolved in-memory dictionary stack and phrase generator. The SRS app prefers
that index, so `--dictionary` and `--phrasing` arguments passed to Stoin, stack
overrides, and hot reloads are reflected in review/practice hints. Phrase hints
are labeled as initial verb, final verb, or non-verb phrases.

Stoin removes the runtime index on a normal exit. When it is not present, the
SRS app falls back to `stoin-config.json`. Point the fallback loader at another
configuration with:

```sh
go run ./cmd/stoin-srs-web --config my-stoin-config.json
```

To keep the generated index somewhere else, pass the same path to both
processes:

```sh
./build/macos/stoin --hint-index /tmp/my-stoin-hints.json
go run ./cmd/stoin-srs-web --hint-index /tmp/my-stoin-hints.json
```

Pass `--no-hint-index` to Stoin to disable publishing it.

## Backups

The app exposes a live SQL dump at `/backup`, so you can back up a running app
without copying the SQLite file directly:

```sh
curl -fsS http://127.0.0.1:8080/backup -o stoin-srs-backup.sql
```

There is also a small helper script:

```sh
scripts/stoin-srs-backup.sh
scripts/stoin-srs-backup.sh http://127.0.0.1:8090/backup practice-backup.sql
```

To restore one of these SQL dumps, stop the SRS web app first and run:

```sh
scripts/stoin-srs-restore.sh stoin-srs-backup.sql
scripts/stoin-srs-restore.sh practice-backup.sql practice.sqlite3
```

The restore helper builds and validates a temporary database before replacing
the target. If the target database already exists, it is preserved beside it
with a timestamped `.before-restore-...` suffix.

To reset every item in groups named `Phrases` to the five-repetition intro
schedule and delete their review history:

```sh
scripts/reset_phrases.sh
scripts/reset_phrases.sh practice.sqlite3
```

The reset script previews the affected counts, requires confirmation, creates
a timestamped backup, and validates the database after the transaction.

## Import Format

Paste grouped text into the import form:

```text
words:
a
at
ate

brief practice:
is
the
and
```

Group names can contain spaces. A word ending in `:` is allowed inside a group;
a group header is only recognized at the start of the text or after a blank
line. For a plain newline-separated list, enter a plain-list group name in the
form.

Invalid imports show line-specific errors and do not create decks or words.

## Review And Practice

The root page lists decks and has a button to review all due words across all
decks. That cross-deck review pulls at most 100 words per session.

Newly imported words are in a learning/intro state for 5 correct reviews. New
cards in `Mandatories`, `Briefs`, and `Phrases` share the daily introduction
limit; cards beyond it remain visibly queued and do not enter scheduled review
until a later day. Once admitted, a card never returns to the queue. New cards
in other groups remain immediately available. Learning cards count as due, and
the deck/root summaries show learning items, intro repetitions remaining, and
queued cards.

When an existing database is upgraded, cards in the limited groups with two or
fewer intro repetitions left remain active. Mature cards and cards already in
the recovery schedule also remain active; other cards with three or more intro
repetitions left enter the daily queue.

Each deck page shows groups and words. Select whole groups or individual words,
then choose:

- `Review selected`: saves all results in one batch when you submit at the end.
- `Review all`: reviews every introduced word in the deck without changing the
  current checkbox selection; queued new cards remain excluded.
- `Practice selected`: correct answers do not update due dates; hinted or
  skipped words reset to the intro schedule when the session is submitted.
- `Practice all`: practices every word in the deck without changing the current
  checkbox selection.

An item that had already completed its introductory learning and is then reset
by a hint, skip, or incorrect review is treated as a problem item. After it
completes the five introductory repetitions again, it receives five consecutive
daily reviews. Each successful daily review advances the recovery streak;
another miss restarts the intro repetitions and the five-day recovery period.
After the fifth successful recovery review, the item resumes the ordinary 3-,
7-, 14-day and longer intervals. A miss during an item's original introductory
learning simply restarts those intro repetitions without adding recovery days.

Use `Edit deck` to pause or resume scheduled reviews for a deck. Paused decks
are shown in a muted section at the bottom of the deck list and are excluded
from deck and cross-deck review sessions. Their learning state and due dates are
preserved, and both selected and all-word practice remain available.

Practice mode accepts a practice count before starting the session.

During review or practice, `Hint` shows the current word's outline from the
running Stoin process when available, including its generated phrasing systems.
Requesting a hint marks that item as missed for the session, but leaves the word
active until you type it correctly. In review and practice modes, that means the
item is scheduled the same way as a skipped item when the session is submitted.

At the end of a practice session, any hinted or skipped items appear once each
in a plain-text list beside the submit controls. The list can be copied for
review outside the app.

After a review submit, the app checks for more due words in the same review
scope. Deck reviews continue with due words from that deck; the root review-all
flow continues across all decks. A fully correct review session auto-submits
after a short countdown, while sessions with skipped entries wait for manual
submit.

## Phrasing Trainer

The root page links to `/phrasing`, a non-SRS trainer for Stoin's IV/FV/NV
phrasing assignments. It reads the same `initial_verbs`, `final_verbs`, and
`nonverbs` data used by the app and generates drills from selectable banks,
including the `U` final-verb and `E` nonverb markers.

Choose how many repetitions to practice, select IV/FV/NV banks, then practice
shuffled passes, random prompts, or selected bank-order blocks.

To drill “does not work” (`*URBG`) and “did not work” (`*URBGD`), select
Final verbs, the empty starter, the negative operator without a modal, the
simple structure, and both `work` enders. You can also paste phrases one per
line to practice the engine's preferred outline for each phrase.

With Node.js installed, `make test` includes a comparison of the trainer's
preferred outlines with the C engine's suggestions for both `phrasing.json`
and `tests/test-phrasing.json`. Run `make test-trainer` for this check alone.
