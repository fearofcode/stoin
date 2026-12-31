# Stoin

Stoin is a real-time stenography app written in C. It translates chords from a
steno machine or a regular keyboard and types the result into the active window.
The Lapwing dictionaries are included and enabled by default.

## Try Lapwing on your keyboard

```sh
git clone https://github.com/fearofcode/stoin.git
cd stoin
```

Build and run Stoin from the repository root so it can find its dictionaries
and [keyboard layout](stoin.keymap).

- On macOS, install the Xcode Command Line Tools and grant your terminal
  Accessibility access.
- On Linux, install Make and a C11 compiler, then set up [device permissions](docs/linux-setup.md).
- On Windows, use a [Visual Studio Developer Command Prompt](docs/windows-setup.md).

| Platform | Build | Look up a stroke | Start writing |
| --- | --- | --- | --- |
| macOS | `make` | `./build/macos/stoin --lookup H-L` | `./build/macos/stoin --input qwerty` |
| Linux | `make` | `./build/linux/stoin --lookup H-L` | `./build/linux/stoin --input qwerty` |
| Windows | `build.bat` | `build\windows\stoin.exe --lookup H-L` | `build\windows\stoin.exe --input qwerty` |

The lookup should print `H-L -> hello`. When you're ready to write, run the
last command in your row. **Keyboard capture starts immediately.** Click into
a text editor, press **F** and **L** together, then release both keys.
You should see `hello`.

Press **Ctrl+Esc** to switch between steno and ordinary typing. Press **Ctrl+C**
in the terminal to quit.

## Using a steno machine

Run Stoin without arguments to scan for a TX Bolt machine. For other protocols,
use `--input gemini-pr` or `--input stentura`. You can specify a port with
`--serial-port`.

## Dictionaries and phrasing

Stoin reads Plover-style JSON dictionaries. As you write, it can replace earlier
words when a longer outline matches. Add `--print-suggestions` to see shorter
outlines in the terminal.

Put your own entries in [stoin-custom.json](stoin-custom.json). It loads last in
[stoin-config.json](stoin-config.json), so your entries take precedence over
Lapwing's. Stoin reloads dictionaries when you save them.

The [phrase layer](docs/phrasing-reference.md) lets you build phrases by
combining parts of a stroke. Lapwing normally translates `PW-T` as “about the”.
Start Stoin with `--phrase-key F13` and hold F13 while writing the same stroke
to get “is the”. A foot pedal programmed to send F13 works too.

You can also [try the TW and SK phrase rules](tools/phrase-search/TW.md)
with Phoenix. Run `make tw` to generate a separate dictionary from Stoin's
original grammar. Your default configuration stays in place.

## Practice and dictionary tools

- With Go installed, run `make srs-web` and open [http://127.0.0.1:8080](http://127.0.0.1:8080)
  for [phrasing drills and spaced repetition](docs/stoin-srs-web.md).
- [stoin-dict-augment](cmd/stoin-dict-augment/README.md) generates a separate
  dictionary of shorter outlines and checks them for conflicts.

[License](LICENSE.txt) · [Third-party notices](NOTICE.md)
