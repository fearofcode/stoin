#ifndef PHRASE_MIC_H
#define PHRASE_MIC_H

#include "phrase_keys.h"

typedef struct Phrase_Mic Phrase_Mic;

Phrase_Mic *phrase_mic_start(Phrase_Pulse *pulse, const char *path, bool recalibrate);
bool phrase_mic_running(Phrase_Mic *mic);
void phrase_mic_stop(Phrase_Mic *mic);

#endif
