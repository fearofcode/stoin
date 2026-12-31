# Microphone phrase triggers

## Using a hum in Stoin

Select the headset as your system's default input before starting Stoin.
On macOS, run these commands from the repository root.

```sh
make
./build/macos/stoin --test-mic
```

Allow mic access if prompted and check the input name. On the first run,
breathe normally and make your usual writing sounds for four seconds.
Pause the keys, then give one short, comfortable closed-mouth “mm” at
each of three prompts. The test counts triggers without connecting to a
steno machine or sending keystrokes. Try a sustained hum, rapid triples
and a few minutes of writing with no hum. Stop with Ctrl+C.

Start Stoin with your usual input options and add `--phrase-mic`.
For example, to use the default TX Bolt input, run

```sh
./build/macos/stoin --phrase-mic
```

Start a short hum just before the stroke. With the bundled dictionaries,
try `PW-T` on its own for “about the”, then with a hum for “is the”.
Look for `[phrase]` in the stroke trace. A wireless headset can delay
the sound, so try starting the hum a little earlier if the following
stroke gets marked instead. Stoin processes each stroke immediately.

Each detected pulse arms the next completed stroke for up to 350 ms.
A new pulse before that stroke refreshes the deadline. One steady hum
should mark one stroke. The mic also works with `--input qwerty`, Gemini PR,
Stentura, multiple TX Bolt inputs and `--phrase-key`. A pedal and a hum
on the same stroke count once. You can still hold a pedal across strokes.

The mic is off by default. When enabled it stays open until Stoin exits,
including while waiting for a serial device or while QWERTY input is
disabled. Stoin processes audio locally and never writes sound samples
to disk. No browser, helper process or server is needed.

## Saving and tuning a profile

Both `--test-mic` and `--phrase-mic` calibrate if the profile is missing
and load it on subsequent runs. The default file is `.stoin-mic.json`
in the working directory. Use `--mic-profile PATH` with either command
to keep separate profiles for different inputs.

```sh
./build/macos/stoin --test-mic --recalibrate-mic
./build/macos/stoin --phrase-mic --recalibrate-mic
```

Choose the first command to recalibrate and test, or the second to
recalibrate and start writing. Successful recalibration replaces the
profile, including manual tuning. Failed calibration leaves it untouched.
If the file is invalid, Stoin reports the problem before opening the mic.
Fix the file or explicitly recalibrate.

You can edit these values in the JSON file and restart Stoin. Leave
`bands`, `floor_db` and `version` as generated.

| Setting | Default | How to adjust |
| --- | --- | --- |
| `threshold` | Learned | Raise to reject accidental matches or lower for missed hums. Range 15–95. |
| `hold_ms` | 40 | Minimum matching duration. Use 20–120 in steps of 10. |
| `repeat_dip_db` | 6 | Try 3 if accents merge or 9–12 if one hum triggers twice. Zero disables volume-based repeats. |
| `window_ms` | 350 | Time from detection to stroke completion. Use 1–1000. A longer window helps early cues only. |

## Standalone browser test

To compare sounds or see the signal, use the browser test. It has its
own temporary calibration and runs independently of the native detector.

Run `make mic-test` from the repository root, then open
[Stoin Mic lab](http://127.0.0.1:8765/) in a desktop browser. The command
uses Python 3 to serve just `tools/mic-test` on loopback. Stop the server
with Ctrl+C.

The page runs independently of Stoin. It does not send keystrokes, record
audio files or upload sound. Click **Stop mic** or close the tab to release
the microphone. Reloading clears the calibrations and results.

### First trial

1. Connect the wireless headset. Click **Start mic**, grant permission and
   check the microphone name. Select the headset if needed.
2. Choose **sh** and click **Calibrate**. Write normally for four seconds
   without making the cue. You can leave Stoin capture off. Then pause the
   keys and make a short, comfortable “sh” each time prompted.
3. Check that a single sound gives one trigger. If the input meter barely
   moves, try a short voiced **mm**. The page asks the browser to disable
   noise suppression, echo cancellation and automatic gain control. Headset
   processing can still affect the signal.
4. Click **Run test**. Write normally for ten seconds, then keep writing and
   make one sound on each prompt. Repeat with **ss**, **ff**, **mm**, or
   your own sound. Switching sounds retains each calibration until you
   change devices or reload.
5. Compare the results. For a promising sound, reset the live trigger
   counter and spend a few minutes writing without making it. Then try
   closely spaced cues at a comfortable writing speed.

### Rapid “mm” sounds

Calibrate **mm** with one short hum per prompt. Leave **Repeat dip** at
**6 dB** to start. Hold one steady hum and check for a single trigger.
Then try “mm-mm-mm” with your lips closed, letting the volume dip between
accents. The chart shows the last three seconds. Look for two dips in the
green level line and three gold trigger marks. The blue match line can stay
above the dashed threshold the entire time.

Try **3 dB** if pulses merge, or **9 dB** or **12 dB** if a sustained hum
fires more than once. Changing this setting resets the live count and graph
but keeps your calibration. If the headset smooths out the dips completely,
the detector cannot reliably separate the pulses. Try a slightly clearer
pause between them.

For a timed check, choose **Rapid pairs** or **Rapid triples**, then click
**Run test**. Make two or three sounds during each 1.1-second prompt.
Each prompt scores up to the requested number of hits, for a total of 10,
20 or 30 per test. Further triggers in that prompt and any triggers in the
following half-second pause count as extras. **Keys only** counts triggers
during the initial ten seconds. An unrelated sound during a prompt can look
like a hit. The test cannot tell which steno stroke would receive the modifier.

### Tuning

The detector compares the distribution of energy across frequency bands
against your examples, with a minimum level derived from the background
and cue volumes. The score ranges from 0 to 100. Increase the threshold to
demand a closer match. Increase the minimum duration to reject clicks.
Reduce either value if short, quiet cues are missed.

With **Repeat dip** enabled for **mm**, the detector looks for a drop and
recovery in volume of at least the selected number of decibels. Each new
pulse must still match for the full minimum duration. A break of 40 ms
below the release threshold also rearms the detector. **Off** restores
the original rule used by the other sounds, which requires 80 ms below
the release threshold. That threshold is eight points below the match
threshold.

The browser processes overlapping 20 ms windows every 10 ms. The headset
can introduce latency in addition to the minimum duration.
Run `node tests/mic_detector.mjs` to exercise the detector with synthetic
sounds at several sample rates.
