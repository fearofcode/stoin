#include "platform.h"

#import <AVFoundation/AVFoundation.h>
#include <AudioToolbox/AudioToolbox.h>
#include <CoreAudio/CoreAudio.h>

struct Platform_Mic {
    AudioQueueRef queue;
    Platform_Mic_Fn callback;
    void *userdata;
};

static bool request_permission(void)
{
    @autoreleasepool {
        AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
        if (status != AVAuthorizationStatusNotDetermined) {
            return status == AVAuthorizationStatusAuthorized;
        }

        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block bool allowed = false;
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio
                                 completionHandler:^(BOOL granted) {
                                   allowed = granted;
                                   dispatch_semaphore_signal(done);
                                 }];
        dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
        return allowed;
    }
}

static void print_input_name(void)
{
    AudioDeviceID input;
    UInt32 size = sizeof(input);
    AudioObjectPropertyAddress address = {
        kAudioHardwarePropertyDefaultInputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain,
    };
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &address, 0, NULL, &size, &input)) {
        return;
    }
    CFStringRef name;
    size = sizeof(name);
    address.mSelector = kAudioObjectPropertyName;
    if (AudioObjectGetPropertyData(input, &address, 0, NULL, &size, &name) == noErr && name) {
        char text[512];
        if (CFStringGetCString(name, text, sizeof(text), kCFStringEncodingUTF8)) {
            fprintf(stderr, "stoin: microphone = %s\n", text);
        }
        CFRelease(name);
    }
}

static void receive(void *userdata, AudioQueueRef queue, AudioQueueBufferRef buffer, const AudioTimeStamp *time,
    UInt32 packets, const AudioStreamPacketDescription *descriptions)
{
    (void)time;
    (void)packets;
    (void)descriptions;
    Platform_Mic *mic = userdata;
    mic->callback(buffer->mAudioData, buffer->mAudioDataByteSize / sizeof(int16_t), mic->userdata);
    AudioQueueEnqueueBuffer(queue, buffer, 0, NULL);
}

void platform_mic_stop(Platform_Mic *mic)
{
    if (mic->queue) {
        AudioQueueDispose(mic->queue, true);
    }
    free(mic);
}

Platform_Mic *platform_mic_start(Platform_Mic_Fn callback, void *userdata)
{
    if (!request_permission()) {
        fputs("stoin: allow microphone access for your terminal in System Settings > Privacy & Security > "
              "Microphone\n",
            stderr);
        return NULL;
    }
    print_input_name();
    Platform_Mic *mic = calloc(1, sizeof(*mic));
    if (!mic) {
        return NULL;
    }
    mic->callback = callback;
    mic->userdata = userdata;
    const AudioStreamBasicDescription format = {
        .mSampleRate = PLATFORM_MIC_RATE,
        .mFormatID = kAudioFormatLinearPCM,
        .mFormatFlags = kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
        .mBytesPerPacket = sizeof(int16_t),
        .mFramesPerPacket = 1,
        .mBytesPerFrame = sizeof(int16_t),
        .mChannelsPerFrame = 1,
        .mBitsPerChannel = 16,
    };
    OSStatus status = AudioQueueNewInput(&format, receive, mic, NULL, NULL, 0, &mic->queue);
    for (int i = 0; i < 4 && !status; ++i) {
        AudioQueueBufferRef buffer;
        status = AudioQueueAllocateBuffer(mic->queue, PLATFORM_MIC_RATE / 100 * sizeof(int16_t), &buffer);
        if (!status) {
            status = AudioQueueEnqueueBuffer(mic->queue, buffer, 0, NULL);
        }
    }
    if (!status) {
        status = AudioQueueStart(mic->queue, NULL);
    }
    if (status) {
        fprintf(stderr, "stoin: cannot start the default microphone (AudioQueue error %d)\n", (int)status);
        platform_mic_stop(mic);
        return NULL;
    }
    return mic;
}
