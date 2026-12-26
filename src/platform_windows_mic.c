#include "platform.h"

#include <stdio.h>
#include <stdlib.h>
#include <windows.h>
#include <mmsystem.h>

enum { BUFFER_COUNT = 4 };

struct Platform_Mic {
    HWAVEIN input;
    HANDLE ready;
    HANDLE stop;
    HANDLE thread;
    WAVEHDR buffers[BUFFER_COUNT];
    int16_t samples[BUFFER_COUNT][PLATFORM_MIC_RATE / 100];
    Platform_Mic_Fn callback;
    void *userdata;
};

// Process buffers in recording order, outside the driver's notification callback.
static DWORD WINAPI record(LPVOID userdata)
{
    Platform_Mic *mic = userdata;
    HANDLE events[] = { mic->stop, mic->ready };
    unsigned next = 0;
    while (WaitForMultipleObjects(2, events, FALSE, INFINITE) == WAIT_OBJECT_0 + 1) {
        while (mic->buffers[next].dwFlags & WHDR_DONE) {
            WAVEHDR *buffer = &mic->buffers[next];
            mic->callback(mic->samples[next], buffer->dwBytesRecorded / sizeof(int16_t), mic->userdata);
            if (waveInAddBuffer(mic->input, buffer, sizeof(*buffer)) != MMSYSERR_NOERROR) {
                return 1;
            }
            next = (next + 1) % BUFFER_COUNT;
        }
    }
    return 0;
}

void platform_mic_stop(Platform_Mic *mic)
{
    if (mic->thread) {
        SetEvent(mic->stop);
        WaitForSingleObject(mic->thread, INFINITE);
        CloseHandle(mic->thread);
    }
    if (mic->input) {
        waveInReset(mic->input);
        for (int i = 0; i < BUFFER_COUNT; ++i) {
            WAVEHDR *buffer = &mic->buffers[i];
            if (buffer->dwFlags & WHDR_PREPARED) {
                waveInUnprepareHeader(mic->input, buffer, sizeof(*buffer));
            }
        }
        waveInClose(mic->input);
    }
    if (mic->ready) {
        CloseHandle(mic->ready);
    }
    if (mic->stop) {
        CloseHandle(mic->stop);
    }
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
    mic->ready = CreateEvent(NULL, FALSE, FALSE, NULL);
    mic->stop = CreateEvent(NULL, TRUE, FALSE, NULL);
    const WAVEFORMATEX format = {
        .wFormatTag = WAVE_FORMAT_PCM,
        .nChannels = 1,
        .nSamplesPerSec = PLATFORM_MIC_RATE,
        .nAvgBytesPerSec = PLATFORM_MIC_RATE * sizeof(int16_t),
        .nBlockAlign = sizeof(int16_t),
        .wBitsPerSample = 16,
    };
    MMRESULT error = MMSYSERR_NOMEM;
    if (mic->ready && mic->stop) {
        error = waveInOpen(&mic->input, WAVE_MAPPER, &format, (DWORD_PTR)mic->ready, 0, CALLBACK_EVENT);
    }
    for (int i = 0; !error && i < BUFFER_COUNT; ++i) {
        WAVEHDR *buffer = &mic->buffers[i];
        buffer->lpData = (LPSTR)mic->samples[i];
        buffer->dwBufferLength = sizeof(mic->samples[i]);
        error = waveInPrepareHeader(mic->input, buffer, sizeof(*buffer));
        if (!error) {
            error = waveInAddBuffer(mic->input, buffer, sizeof(*buffer));
        }
    }
    if (!error) {
        error = waveInStart(mic->input);
    }
    if (!error) {
        mic->thread = CreateThread(NULL, 0, record, mic, 0, NULL);
    }
    if (!mic->thread) {
        fprintf(stderr, "stoin: cannot start microphone capture (error %lu)\n",
            error ? (DWORD)error : GetLastError());
        platform_mic_stop(mic);
        return NULL;
    }
    return mic;
}
