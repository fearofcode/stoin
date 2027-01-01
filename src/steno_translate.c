#include "steno_internal.h"

#include "steno_stroke.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../third_party/stb_ds.h"

enum {
    TRANSLATION_COMPACT_INTERVAL_STROKES = 1000,
    TRANSLATION_HISTORY_STROKE_LIMIT = 1000,
};

static void trace_stroke(const Steno *steno, const char *outline, const char *translation)
{
    if (steno->trace_file != NULL) {
        fprintf(steno->trace_file, "%s -> %s\n", outline, translation != NULL ? translation : "[untranslated]");
        fflush(steno->trace_file);
    }
}

static size_t effective_lookup_stroke_limit(const Steno *steno)
{
    if (steno == NULL) {
        return TRANSLATION_MATCH_MAX_STROKES;
    }
    return translation_match_lookup_stroke_limit(&steno->dictionary_stack.dictionary);
}

static void count_completed_stroke(Steno *steno)
{
    ++steno->strokes_since_compaction;
    if (steno->strokes_since_compaction >= TRANSLATION_COMPACT_INTERVAL_STROKES) {
        size_t keep_strokes = TRANSLATION_HISTORY_STROKE_LIMIT;
        const size_t lookup_strokes = effective_lookup_stroke_limit(steno);
        if (keep_strokes < lookup_strokes) {
            keep_strokes = lookup_strokes;
        }
        translation_history_compact(&steno->translations, keep_strokes);
        steno->strokes_since_compaction = 0;
    }
}

static void set_replacement_format_case_state(
    const Steno *steno,
    Translation_Match *match
)
{
    if (steno == NULL
        || match == NULL
        || match->has_format_case_state
        || match->replaced_count == 0
        || match->partial_prefix_stroke_count != 0) {
        return;
    }

    const size_t translation_count = arrlenu(steno->translations);
    if (match->replaced_count > translation_count) {
        return;
    }

    const Translation *first = &steno->translations[
        translation_count - match->replaced_count
    ];
    while (arrlenu(first->replaced) > 0) {
        first = &first->replaced[0];
    }
    if (!first->has_case_state) {
        return;
    }

    match->format_case_mode = first->previous_case_mode;
    match->format_next_case = first->previous_next_case;
    match->has_format_case_state = true;
}

bool steno_translate_chord_bits(Steno *steno, uint64_t bits)
{
    if (bits == 0) {
        return true;
    }

    char raw_chord[64] = {0};
    if (!chord_bits_to_string(bits, raw_chord, sizeof(raw_chord))) {
        return false;
    }

    const char *single_stroke_translation = dictionary_lookup_bits(&steno->dictionary_stack.dictionary, bits);
    if (single_stroke_translation != NULL && single_stroke_translation[0] == '=') {
        trace_stroke(steno, raw_chord, single_stroke_translation);
        const bool ok = steno_execute_command(
            steno,
            single_stroke_translation,
            &bits,
            1);
        if (ok) {
            count_completed_stroke(steno);
        }
        return ok;
    }

    Translation_Match match = {0};
    if (!translation_match_find(
            &steno->dictionary_stack.dictionary,
            steno->translations,
            bits,
            &match)) {
        return false;
    }

    set_replacement_format_case_state(steno, &match);
    trace_stroke(steno, match.outline, match.translation);
    bool suggestion_eligible = false;
    const bool ok = steno_apply_translation_match(
        steno,
        &match,
        &suggestion_eligible
    );
    if (ok) {
        if (match.translation != NULL && suggestion_eligible) {
            steno_maybe_emit_brevity_suggestion(steno);
        }
        count_completed_stroke(steno);
    }
    translation_match_destroy(&match);
    return ok;
}
