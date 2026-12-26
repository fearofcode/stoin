#ifndef MIC_PROFILE_H
#define MIC_PROFILE_H

#include "mic_detector.h"

typedef enum Mic_Profile_Status {
    MIC_PROFILE_MISSING,
    MIC_PROFILE_INVALID,
    MIC_PROFILE_LOADED,
} Mic_Profile_Status;

Mic_Profile_Status mic_profile_load(const char *path, Mic_Profile *profile);
bool mic_profile_save(const char *path, const Mic_Profile *profile);

#endif
