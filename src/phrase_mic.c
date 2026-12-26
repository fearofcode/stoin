#include "phrase_mic.h"

#include "mic_profile.h"

#include <stdio.h>
#include <stdlib.h>

enum { MIC_IDLE, MIC_COLLECT, MIC_LISTEN };

struct Phrase_Mic {
    Platform_Mic *input;
    Phrase_Pulse *pulse;
    Mic_Spectrum spectrum;
    Mic_Profile profile;
    Mic_Trigger trigger;
    uint64_t last_frame_ms;
    uint64_t mode;
    Mic_Frame *destination;
    size_t remaining;
};

// Only the capture thread runs the detector. Publishing the mode hands off
// the calibration buffer or finished profile between it and the startup thread.
static void on_samples(const int16_t *samples, size_t count, void *userdata)
{
    Phrase_Mic *mic = userdata;
    Mic_Frame frame;
    for (size_t i = 0; i < count; ++i) {
        if (!mic_spectrum_push(&mic->spectrum, samples[i], &frame)) {
            continue;
        }
        const uint64_t now = platform_monotonic_ms();
        platform_atomic_exchange_u64(&mic->last_frame_ms, now);
        switch (platform_atomic_load_u64(&mic->mode)) {
        case MIC_COLLECT:
            *mic->destination++ = frame;
            if (--mic->remaining == 0) {
                platform_atomic_exchange_u64(&mic->mode, MIC_IDLE);
            }
            break;
        case MIC_LISTEN:
            if (mic_trigger_update(&mic->trigger, &mic->profile, &frame)) {
                phrase_pulse_arm(mic->pulse, now + mic->profile.window_ms);
            }
            break;
        }
    }
}

bool phrase_mic_running(Phrase_Mic *mic)
{
    const uint64_t last = platform_atomic_load_u64(&mic->last_frame_ms);
    return last && platform_monotonic_ms() - last < 3000;
}

void phrase_mic_stop(Phrase_Mic *mic)
{
    if (mic) {
        if (mic->input) {
            platform_mic_stop(mic->input);
        }
        phrase_pulse_arm(mic->pulse, 0);
        free(mic);
    }
}

static bool collect(Phrase_Mic *mic, Mic_Frame *frames, size_t count)
{
    mic->destination = frames;
    mic->remaining = count;
    platform_atomic_exchange_u64(&mic->mode, MIC_COLLECT);
    while (platform_atomic_load_u64(&mic->mode) == MIC_COLLECT) {
        if (!phrase_mic_running(mic)) {
            fputs("stoin: microphone stopped during calibration\n", stderr);
            return false;
        }
        platform_sleep_ms(10);
    }
    return true;
}

static bool learn(Phrase_Mic *mic, Mic_Calibration *data, const char *path)
{
    fputs("stoin: calibration starts in 2 seconds. Breathe normally and make your usual key sounds.\n", stderr);
    platform_sleep_ms(2000);
    fputs("stoin: background (4 seconds). No humming yet.\n", stderr);
    if (!collect(mic, data->background, MIC_BACKGROUND)) {
        return false;
    }
    for (int i = 0; i < MIC_EXAMPLES; ++i) {
        fputs("stoin: pause the keys and wait...\n", stderr);
        platform_sleep_ms(1100);
        fprintf(stderr, "stoin: %d/%d  Hum a short mm NOW.\n", i + 1, MIC_EXAMPLES);
        if (!collect(mic, data->examples[i], MIC_EXAMPLE)) {
            return false;
        }
    }

    bool overlap;
    const char *error = mic_calibrate(data, &mic->profile, &overlap);
    if (error) {
        fprintf(stderr, "stoin: calibration failed, %s. Profile unchanged.\n", error);
        return false;
    }
    if (overlap) {
        fputs("stoin: warning: background also matched. Check for stray triggers with --test-mic.\n", stderr);
    }
    if (!mic_profile_save(path, &mic->profile)) {
        fprintf(stderr, "stoin: could not save microphone profile '%s'. Check write access and '%s.tmp'.\n",
            path, path);
        return false;
    }
    fprintf(stderr, "stoin: saved microphone profile '%s'\n", path);
    return true;
}

Phrase_Mic *phrase_mic_start(Phrase_Pulse *pulse, const char *path, bool recalibrate)
{
    Phrase_Mic *mic = calloc(1, sizeof(*mic));
    if (!mic) {
        return NULL;
    }
    mic->pulse = pulse;
    if (!recalibrate) {
        const Mic_Profile_Status status = mic_profile_load(path, &mic->profile);
        if (status == MIC_PROFILE_INVALID) {
            fprintf(stderr,
                "stoin: invalid or unreadable microphone profile '%s'. Check the file or use "
                "--recalibrate-mic.\n",
                path);
            phrase_mic_stop(mic);
            return NULL;
        }
        recalibrate = status == MIC_PROFILE_MISSING;
        if (!recalibrate) {
            fprintf(stderr, "stoin: loaded microphone profile '%s'\n", path);
        }
    }

    mic_spectrum_init(&mic->spectrum);
    fputs("stoin: opening the system default microphone for phrase cues\n", stderr);
    mic->input = platform_mic_start(on_samples, mic);
    if (!mic->input) {
        phrase_mic_stop(mic);
        return NULL;
    }
    const uint64_t start = platform_monotonic_ms();
    while (!phrase_mic_running(mic)) {
        if (platform_monotonic_ms() - start >= 10000) {
            fputs("stoin: no microphone frames. Check the input device and microphone permission.\n", stderr);
            phrase_mic_stop(mic);
            return NULL;
        }
        platform_sleep_ms(10);
    }
    if (recalibrate) {
        Mic_Calibration *data = malloc(sizeof(*data));
        if (!data || !learn(mic, data, path)) {
            // A failed collection can still have an in-flight callback.
            phrase_mic_stop(mic);
            free(data);
            return NULL;
        }
        free(data);
    }
    const Mic_Profile *p = &mic->profile;
    fprintf(stderr,
        "stoin: phrase mic ready (threshold %d, hold %d ms, repeat dip %d dB, next stroke within %d ms)\n",
        p->threshold, p->hold_ms, p->repeat_dip_db, p->window_ms);
    platform_atomic_exchange_u64(&mic->mode, MIC_LISTEN);
    return mic;
}
