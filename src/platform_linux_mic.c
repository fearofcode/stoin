#include "platform.h"

#include <stdio.h>

#ifdef STOIN_HAS_ALSA
#include <alsa/asoundlib.h>
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdlib.h>

struct Platform_Mic {
    snd_pcm_t *input;
    pthread_t thread;
    atomic_bool stop;
    Platform_Mic_Fn callback;
    void *userdata;
};

static void *record(void *userdata)
{
    Platform_Mic *mic = userdata;
    int16_t samples[PLATFORM_MIC_RATE / 100];
    while (!atomic_load(&mic->stop)) {
        snd_pcm_sframes_t n = snd_pcm_readi(mic->input, samples, PLATFORM_MIC_RATE / 100);
        if (n > 0) {
            mic->callback(samples, (size_t)n, mic->userdata);
            continue;
        }
        if (n == -EAGAIN || n == 0) {
            n = snd_pcm_wait(mic->input, 100);
        }
        if (n < 0 && snd_pcm_recover(mic->input, (int)n, 1) < 0) {
            break;
        }
    }
    return NULL;
}

void platform_mic_stop(Platform_Mic *mic)
{
    atomic_store(&mic->stop, true);
    pthread_join(mic->thread, NULL);
    snd_pcm_close(mic->input);
    free(mic);
}

Platform_Mic *platform_mic_start(Platform_Mic_Fn callback, void *userdata)
{
    Platform_Mic *mic = calloc(1, sizeof(*mic));
    if (!mic) {
        return NULL;
    }
    mic->callback = callback;
    mic->userdata = userdata;
    atomic_init(&mic->stop, false);
    int error = snd_pcm_open(&mic->input, "default", SND_PCM_STREAM_CAPTURE, SND_PCM_NONBLOCK);
    if (!error) {
        error = snd_pcm_set_params(
            mic->input, SND_PCM_FORMAT_S16, SND_PCM_ACCESS_RW_INTERLEAVED, 1, PLATFORM_MIC_RATE, 1, 40000);
    }
    if (!error) {
        error = -pthread_create(&mic->thread, NULL, record, mic);
    }
    if (error) {
        fprintf(stderr, "stoin: cannot start the default microphone (%s)\n", snd_strerror(error));
        if (mic->input) {
            snd_pcm_close(mic->input);
        }
        free(mic);
        return NULL;
    }
    return mic;
}
#else
Platform_Mic *platform_mic_start(Platform_Mic_Fn callback, void *userdata)
{
    (void)callback;
    (void)userdata;
    fputs("stoin: rebuild with pkg-config and ALSA development headers for microphone support\n", stderr);
    return NULL;
}

void platform_mic_stop(Platform_Mic *mic)
{
    (void)mic;
}
#endif
