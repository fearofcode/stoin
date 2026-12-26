#include "mic_detector.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

// Keep the analysis, calibration and repeat rules aligned with tools/mic-test/detector.mjs.
// All backends supply 48 kHz mono PCM. No allocation or I/O on the audio thread.
_Static_assert(MIC_WINDOW <= MIC_FFT && (MIC_FFT & (MIC_FFT - 1)) == 0, "invalid mic FFT size");
static const int edges[MIC_BANDS + 1] = {
    80,
    180,
    300,
    450,
    650,
    900,
    1200,
    1600,
    2000,
    2450,
    2900,
    3400,
    4000,
    4700,
    5500,
    6500,
    7700,
    9100,
    11000,
};

void mic_spectrum_init(Mic_Spectrum *s)
{
    const double tau = 2 * acos(-1);
    memset(s, 0, sizeof(*s));
    for (int i = 0; i < MIC_WINDOW; ++i) {
        s->window[i] = 0.5 - 0.5 * cos(tau * i / (MIC_WINDOW - 1));
    }
    for (int i = 0; i < MIC_FFT / 2; ++i) {
        s->cosine[i] = cos(tau * i / MIC_FFT);
        s->sine[i] = -sin(tau * i / MIC_FFT);
    }
    for (int i = 1; i < MIC_FFT; ++i) {
        s->reverse[i] = (s->reverse[i >> 1] >> 1) | ((i & 1) * (MIC_FFT / 2));
    }
}

static void normalize(double *bands)
{
    double power = 0;
    for (int i = 0; i < MIC_BANDS; ++i) {
        power += bands[i] * bands[i];
    }
    if (power > 0) {
        const double length = sqrt(power);
        for (int i = 0; i < MIC_BANDS; ++i) {
            bands[i] /= length;
        }
    }
}

bool mic_spectrum_push(Mic_Spectrum *s, int16_t sample, Mic_Frame *frame)
{
    s->samples[s->offset++] = sample / 32768.0;
    if (s->offset < MIC_WINDOW) {
        return false;
    }

    double power = 0;
    memset(s->re, 0, sizeof(s->re));
    memset(s->im, 0, sizeof(s->im));
    for (int i = 0; i < MIC_WINDOW; ++i) {
        power += s->samples[i] * s->samples[i];
        s->re[s->reverse[i]] = s->samples[i] * s->window[i];
    }
    frame->db = 10 * log10(fmax(1e-10, power / MIC_WINDOW));
    memcpy(s->samples, s->samples + MIC_HOP, MIC_HOP * sizeof(double));
    s->offset = MIC_HOP;

    // Radix-2 FFT on the windowed samples.
    for (int size = 2; size <= MIC_FFT; size *= 2) {
        const int half = size / 2;
        for (int start = 0; start < MIC_FFT; start += size) {
            for (int i = start, k = 0; i < start + half; ++i, k += MIC_FFT / size) {
                const int j = i + half;
                const double x = s->re[j] * s->cosine[k] - s->im[j] * s->sine[k];
                const double y = s->im[j] * s->cosine[k] + s->re[j] * s->sine[k];
                s->re[j] = s->re[i] - x;
                s->im[j] = s->im[i] - y;
                s->re[i] += x;
                s->im[i] += y;
            }
        }
    }
    int bin = (edges[0] * MIC_FFT + PLATFORM_MIC_RATE - 1) / PLATFORM_MIC_RATE;
    for (int b = 0; b < MIC_BANDS; ++b) {
        const int end = (edges[b + 1] * MIC_FFT + PLATFORM_MIC_RATE - 1) / PLATFORM_MIC_RATE;
        double sum = 0;
        for (; bin < end; ++bin) {
            sum += s->re[bin] * s->re[bin] + s->im[bin] * s->im[bin];
        }
        frame->bands[b] = sqrt(sum);
    }
    normalize(frame->bands);
    return true;
}

static double similarity(const double *a, const double *b)
{
    double dot = 0;
    for (int i = 0; i < MIC_BANDS; ++i) {
        dot += a[i] * b[i];
    }
    return dot;
}

int mic_match(const Mic_Profile *profile, const Mic_Frame *frame)
{
    const double level = (frame->db - profile->floor_db) / 8;
    const double shape = (similarity(frame->bands, profile->bands) - 0.65) / 0.35;
    return (int)round(100 * fmax(0, fmin(1, fmin(level, shape))));
}

// Pick the strongest sustained 60 ms of each example to avoid learning a click.
static Mic_Frame example(const Mic_Frame *frames)
{
    const int length = 60 / MIC_HOP_MS;
    Mic_Frame best = { .db = -INFINITY };
    int start = 0;
    for (int i = 0; i + length <= MIC_EXAMPLE; ++i) {
        double sum = 0;
        for (int j = i; j < i + length; ++j) {
            sum += frames[j].db;
        }
        if (sum / length > best.db) {
            best.db = sum / length;
            start = i;
        }
    }
    for (int i = start; i < start + length; ++i) {
        for (int b = 0; b < MIC_BANDS; ++b) {
            best.bands[b] += frames[i].bands[b];
        }
    }
    normalize(best.bands);
    return best;
}

static int sustained_score(const Mic_Profile *profile, const Mic_Frame *frames, int count)
{
    int peak = 0;
    const int length = profile->hold_ms / MIC_HOP_MS;
    for (int i = 0; i + length <= count; ++i) {
        int lowest = 100;
        for (int j = i; j < i + length; ++j) {
            const int score = mic_match(profile, &frames[j]);
            if (score < lowest) {
                lowest = score;
            }
        }
        if (lowest > peak) {
            peak = lowest;
        }
    }
    return peak;
}

static int compare_levels(const void *a, const void *b)
{
    const double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

const char *mic_calibrate(const Mic_Calibration *data, Mic_Profile *profile, bool *overlap)
{
    double levels[MIC_BACKGROUND];
    for (int i = 0; i < MIC_BACKGROUND; ++i) {
        levels[i] = data->background[i].db;
    }
    qsort(levels, MIC_BACKGROUND, sizeof(double), compare_levels);
    const double ambient = levels[MIC_BACKGROUND / 2];

    Mic_Profile p = { .hold_ms = 40, .repeat_dip_db = 6, .window_ms = 350 };
    Mic_Frame samples[MIC_EXAMPLES];
    double quietest = 0;
    for (int i = 0; i < MIC_EXAMPLES; ++i) {
        samples[i] = example(data->examples[i]);
        quietest = fmin(quietest, samples[i].db);
        for (int b = 0; b < MIC_BANDS; ++b) {
            p.bands[b] += samples[i].bands[b];
        }
    }
    if (quietest < fmax(-78, ambient + 5)) {
        return "cue too quiet. Check microphone permission, input device and level";
    }
    normalize(p.bands);
    p.floor_db = fmax(-84, fmax(ambient + 2, quietest - 20));
    int weak = 100;
    for (int i = 0; i < MIC_EXAMPLES; ++i) {
        if (similarity(p.bands, samples[i].bands) < 0.82) {
            return "examples sounded different. Try the same hum each time";
        }
        const int score = sustained_score(&p, data->examples[i], MIC_EXAMPLE);
        if (score < weak) {
            weak = score;
        }
    }
    if (weak < 20) {
        return "cue too brief or weak. Try a slightly longer hum";
    }
    const int noise = sustained_score(&p, data->background, MIC_BACKGROUND);
    p.threshold = (int)fmax(15, fmin(90, fmin(weak - 5, fmax(weak - 20, noise + 8))));
    *overlap = noise >= p.threshold;
    *profile = p;
    return NULL;
}

bool mic_trigger_update(Mic_Trigger *t, const Mic_Profile *p, const Mic_Frame *frame)
{
    const int score = mic_match(p, frame);
    const bool matched = score >= p->threshold;
    const int dip = p->repeat_dip_db;
    // Require three frames for the high point and two for the low point.
    const double high = fmin(frame->db, fmin(t->previous, t->before_previous));
    const double low = fmax(frame->db, t->previous);
    t->before_previous = t->previous;
    t->previous = frame->db;

    if (t->active) {
        t->quiet_ms = score < p->threshold - 8 ? t->quiet_ms + MIC_HOP_MS : 0;
        if (t->quiet_ms >= (dip ? 40 : 80)) {
            t->active = false;
            t->held_ms = 0;
            return false;
        }
        if (!dip) {
            return false;
        }

        // A voiced mm-mm can stay above the match threshold throughout.
        if (t->trough == INFINITY) {
            if (low <= t->peak - dip) {
                t->trough = low;
            } else if (matched) {
                t->peak = fmax(t->peak, high);
            }
            return false;
        }
        t->trough = fmin(t->trough, low);
        if (frame->db < t->trough + dip) {
            t->held_ms = 0;
            return false;
        }
    }

    t->held_ms = matched ? t->held_ms + MIC_HOP_MS : 0;
    if (t->held_ms < p->hold_ms) {
        return false;
    }
    t->active = true;
    t->held_ms = t->quiet_ms = 0;
    t->peak = high;
    t->trough = INFINITY;
    return true;
}
