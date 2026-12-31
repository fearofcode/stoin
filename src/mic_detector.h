#ifndef MIC_DETECTOR_H
#define MIC_DETECTOR_H

#include "platform.h"

enum {
    MIC_BANDS = 18,
    MIC_HOP_MS = 10,
    MIC_HOP = PLATFORM_MIC_RATE * MIC_HOP_MS / 1000,
    MIC_WINDOW = 2 * MIC_HOP,
    MIC_FFT = 1024,
    MIC_BACKGROUND = 4000 / MIC_HOP_MS,
    MIC_EXAMPLE = 1500 / MIC_HOP_MS,
    MIC_EXAMPLES = 3,
};

typedef struct Mic_Frame {
    double db;
    double bands[MIC_BANDS];
} Mic_Frame;

typedef struct Mic_Spectrum {
    double samples[MIC_WINDOW], window[MIC_WINDOW];
    double re[MIC_FFT], im[MIC_FFT], cosine[MIC_FFT / 2], sine[MIC_FFT / 2];
    unsigned reverse[MIC_FFT];
    size_t offset;
} Mic_Spectrum;

typedef struct Mic_Calibration {
    Mic_Frame background[MIC_BACKGROUND];
    Mic_Frame examples[MIC_EXAMPLES][MIC_EXAMPLE];
} Mic_Calibration;

typedef struct Mic_Profile {
    double bands[MIC_BANDS];
    double floor_db;
    int threshold;
    int hold_ms;
    int repeat_dip_db;
    int window_ms;
} Mic_Profile;

typedef struct Mic_Trigger {
    bool active;
    int held_ms, quiet_ms;
    double previous, before_previous, peak, trough;
} Mic_Trigger;

void mic_spectrum_init(Mic_Spectrum *spectrum);
bool mic_spectrum_push(Mic_Spectrum *spectrum, int16_t sample, Mic_Frame *frame);
const char *mic_calibrate(const Mic_Calibration *data, Mic_Profile *profile, bool *overlap);
int mic_match(const Mic_Profile *profile, const Mic_Frame *frame);
bool mic_trigger_update(Mic_Trigger *trigger, const Mic_Profile *profile, const Mic_Frame *frame);

#endif
