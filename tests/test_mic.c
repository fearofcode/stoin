#include "test_support.h"

#include "mic_profile.h"
#include "steno_stroke.h"

#include <math.h>
#include <stdlib.h>

static int16_t tone(int i, int hz, double level)
{
    return (int16_t)(level * sin(6.283185307179586 * hz * i / PLATFORM_MIC_RATE));
}

static void make_example(Mic_Frame *frames, int freq, double level)
{
    Mic_Spectrum spectrum;
    mic_spectrum_init(&spectrum);
    int n = 0;
    for (int i = 0; n < MIC_EXAMPLE; ++i) {
        const bool hum = i >= 30 * MIC_HOP && i < 50 * MIC_HOP;
        if (mic_spectrum_push(&spectrum, hum ? tone(i, freq, level) : 0, &frames[n])) {
            ++n;
        }
    }
}

// The same continuously voiced 200 Hz triple as tests/mic_detector.mjs.
static int count_hums(const Mic_Profile *profile, int dip_db, int hz)
{
    Mic_Spectrum spectrum;
    mic_spectrum_init(&spectrum);
    Mic_Frame frame;
    Mic_Trigger trigger = { 0 };
    int count = 0;
    const double quiet = 2000 * pow(10, -dip_db / 20.0);
    for (int i = 0; i < 100 * MIC_HOP; ++i) {
        const int hop = i / MIC_HOP;
        const bool dip = (hop >= 10 && hop < 15) || (hop >= 25 && hop < 30);
        if (mic_spectrum_push(&spectrum, tone(i, hz, dip ? quiet : 2000), &frame)) {
            if (hz == 200 && mic_match(profile, &frame) < profile->threshold) {
                return -1;
            }
            if (mic_trigger_update(&trigger, profile, &frame)) {
                ++count;
            }
        }
    }
    return count;
}

static bool test_detector(void)
{
    Mic_Calibration *data = calloc(1, sizeof(*data));
    if (!data) {
        return false;
    }
    for (int i = 0; i < MIC_BACKGROUND; ++i) {
        data->background[i].db = -85;
    }
    for (int i = 0; i < MIC_EXAMPLES; ++i) {
        make_example(data->examples[i], 200, 2000);
    }
    bool overlap = true;
    Mic_Profile p = { 0 };
    bool ok = mic_calibrate(data, &p, &overlap) == NULL && !overlap;
    ok = ok && expect_size("threshold matches mic lab", p.threshold, 80);
    ok = ok && expect_size("one steady hum", count_hums(&p, 0, 200), 1);
    ok = ok && expect_size("three rapid accents above threshold", count_hums(&p, 9, 200), 3);
    ok = ok && expect_size("ignore small variations", count_hums(&p, 4, 200), 1);
    ok = ok && expect_size("unrelated frequency", count_hums(&p, 9, 2200), 0);
    p.repeat_dip_db = 0;
    ok = ok && expect_size("no repeats when off", count_hums(&p, 9, 200), 1);
    p.repeat_dip_db = 3;
    ok = ok && expect_size("compressed input", count_hums(&p, 4, 200), 3);

    Mic_Profile original = p;
    make_example(data->examples[1], 200, 0);
    ok = ok && mic_calibrate(data, &p, &overlap) != NULL;
    make_example(data->examples[1], 2800, 2000);
    ok = ok && mic_calibrate(data, &p, &overlap) != NULL;
    ok = ok && expect_size("failed calibration preserves settings", p.repeat_dip_db, original.repeat_dip_db);
    free(data);

    const char *path = "build/test-mic-profile.json";
    remove(path);
    Mic_Profile loaded = { 0 };
    ok = ok && mic_profile_load(path, &loaded) == MIC_PROFILE_MISSING;
    ok = ok && mic_profile_save(path, &p);
    ok = ok && mic_profile_load(path, &loaded) == MIC_PROFILE_LOADED;
    ok = ok && expect_size("loaded calibration works", count_hums(&loaded, 4, 200), 3);
    ok = ok && expect_size("loaded window", loaded.window_ms, 350);
    p.window_ms = 240;
    ok = ok && mic_profile_save(path, &p);
    p.threshold = 0;
    ok = ok && !mic_profile_save(path, &p);
    ok = ok && mic_profile_load(path, &loaded) == MIC_PROFILE_LOADED;
    ok = ok && expect_size("invalid profile preserves replacement", loaded.window_ms, 240);
    ok = ok && write_text_file(path, "{\"version\":1}");
    ok = ok && mic_profile_load(path, &loaded) == MIC_PROFILE_INVALID;
    ok = ok && write_text_file(path, "{broken");
    ok = ok && mic_profile_load(path, &loaded) == MIC_PROFILE_INVALID;
    remove(path);
    return ok;
}

static bool test_phrase_pulses(void)
{
    Phrase_Pulse pulse = { 0 };
    phrase_pulse_arm(&pulse, 1350);
    bool ok = !phrase_pulse_take(&pulse, 1350);
    phrase_pulse_arm(&pulse, 2000);
    phrase_pulse_arm(&pulse, 2100);
    ok = ok && phrase_pulse_take(&pulse, 2001) && !phrase_pulse_take(&pulse, 2002);

    Test_Output output = { 0 };
    Steno_Config config = test_steno_config(&output);
    config.phrase_pulse = &pulse;
    Steno *steno = steno_create(&config);
    uint64_t bits;
    ok = ok && steno && stroke_string_to_bits("SKPWOP", &bits);
    phrase_pulse_arm(&pulse, UINT64_MAX);
    ok = ok && steno_handle_stroke_bits(steno, bits);
    ok = ok && expect_string("mic marks first serial stroke", output.text, "is it");
    ok = ok && steno_handle_stroke_bits(steno, bits);
    ok = ok && expect_string("mic marks one serial stroke", output.text, "is it sit");

    ok = ok && reset_test_steno(&steno, &config);
    clear_test_output(&output);
    const char *keys[] = { "a", "s", "c", "backspace", "i" };
    for (size_t i = 0; i < 5; ++i) {
        ok = ok && send_key_event(steno, keys[i], true);
    }
    for (size_t i = 0; i < 4; ++i) {
        ok = ok && send_key_event(steno, keys[i], false);
    }
    phrase_pulse_arm(&pulse, UINT64_MAX);
    ok = ok && send_key_event(steno, "i", false);
    ok = ok && expect_string("mic during qwerty chord", output.text, "is it");

    phrase_pulse_arm(&pulse, UINT64_MAX);
    ok = ok && steno_handle_stroke(steno, (Stroke_Input){ .bits = bits, .phrase_active = true });
    ok = ok && steno_handle_stroke_bits(steno, bits);
    ok = ok && expect_string("pedal and mic consume together", output.text, "is it is it sit");

    steno_set_session_active(steno, false);
    phrase_pulse_arm(&pulse, UINT64_MAX);
    steno_set_session_active(steno, true);
    ok = ok && !phrase_pulse_take(&pulse, 1);
    steno_destroy(steno);
    test_output_destroy(&output);
    return ok;
}

bool test_mic(void)
{
    if (test_detector() && test_phrase_pulses()) {
        return true;
    }
    fputs("test failed: microphone detector or phrase pulse\n", stderr);
    return false;
}
