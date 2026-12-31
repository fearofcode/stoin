#ifndef PHRASING_H
#define PHRASING_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct Phrasing Phrasing;

typedef enum Phrase_Namespace {
    PHRASE_NAMESPACE_NONE,
    PHRASE_NAMESPACE_INITIAL_VERB,
    PHRASE_NAMESPACE_FINAL_VERB,
    PHRASE_NAMESPACE_NONVERB,
} Phrase_Namespace;

typedef enum Phrase_Lookup_Result {
    PHRASE_LOOKUP_MISS,
    PHRASE_LOOKUP_HIT,
    PHRASE_LOOKUP_ERROR,
} Phrase_Lookup_Result;

typedef bool (*Phrase_Suggestion_Fn)(
    const char *text,
    const char *outline,
    Phrase_Namespace namespace,
    void *userdata
);

bool phrasing_decode_stroke(
    uint64_t encoded_bits,
    Phrase_Namespace *out_namespace,
    uint64_t *out_phrase_bits
);
Phrasing *phrasing_load(const char *path);
void phrasing_destroy(Phrasing *phrasing);

Phrase_Lookup_Result phrasing_lookup(
    const Phrasing *phrasing,
    Phrase_Namespace namespace,
    uint64_t stroke_bits,
    char **out_utf8
);

Phrase_Lookup_Result phrasing_find_translation_outline(
    Phrasing *phrasing,
    const char *translation,
    const char *exclude_outline,
    size_t max_stroke_count,
    Phrase_Namespace *out_namespace,
    char *out_outline,
    size_t out_outline_size
);
// Visit each valid outline, including alternate strokes for the same text.
bool phrasing_for_each_outline(
    Phrasing *phrasing,
    Phrase_Suggestion_Fn callback,
    void *userdata
);
bool phrasing_for_each_suggestion(
    Phrasing *phrasing,
    Phrase_Suggestion_Fn callback,
    void *userdata
);
#endif
