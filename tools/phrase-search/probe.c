// Export occupied strokes using Stoin's dictionary and suffix matcher.
#include "dictionary.h"
#include "steno_stroke.h"
#include "translation_match.h"

#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../../third_party/stb_ds.h"

enum { MULTI = 1, SUFFIX, DIRECT };

static bool relevant(uint64_t bits, bool all)
{
    return !(bits & steno_bit(STENO_NUM))
        && (all || (bits & (steno_bit(STENO_U) | steno_bit(STENO_E))));
}

// Try the possible additions to a base stroke. Only the engine decides if
// the resulting outline can actually fold a suffix (including alternate DZ).
static bool mark_suffixes(
    const Dictionary *dictionary, unsigned char *index, uint64_t base, const Translation *history
)
{
    const uint64_t d = steno_bit(STENO_RIGHT_D), z = steno_bit(STENO_RIGHT_Z);
    const uint64_t additions[] = { steno_bit(STENO_RIGHT_G), steno_bit(STENO_RIGHT_S), d, z, d | z };
    for (size_t k = 0; k < sizeof(additions) / sizeof(additions[0]); ++k) {
        const uint64_t bits = base | additions[k];
        const unsigned char kind = history ? MULTI : SUFFIX;
        if (bits == base || index[bits] >= kind) continue;
        Translation_Match match = {0};
        const bool ok = translation_match_find(dictionary, history, bits, &match);
        if (match.suffix_match && (!history || match.stroke_count > 1)) index[bits] = kind;
        translation_match_destroy(&match);
        if (!ok) return false;
    }
    return true;
}

static bool scan(const Dictionary *dictionary, unsigned char *index, Translation *prefix, bool all)
{
    for (ptrdiff_t i = 0; i < shlen(dictionary->entries); ++i) {
        const char *p = dictionary->entries[i].key;
        const bool multi = strchr(p, '/') != NULL;
        arrsetlen(prefix->strokes, 0);
        while (*p) {
            char stroke[64];
            size_t n = strcspn(p, "/");
            if (n >= sizeof(stroke)) return false;
            memcpy(stroke, p, n);
            stroke[n] = '\0';
            uint64_t bits;
            if (!stroke_string_to_bits(stroke, &bits)) return false;
            p += n;
            if (*p) ++p;

            if (relevant(bits, all)) {
                // Commands also occupy space even though they bypass the matcher.
                if (!multi) index[bits] = DIRECT;
                else if (!index[bits]) index[bits] = MULTI;
                if (!*p && !mark_suffixes(dictionary, index, bits, multi ? prefix : NULL)) return false;
            }
            if (*p) arrput(prefix->strokes, bits);
        }
    }
    const char *names[] = { NULL, "multi", "suffix", "direct" };
    for (uint64_t bits = 1; bits < (UINT64_C(1) << STENO_KEY_COUNT); ++bits) {
        if (!index[bits]) continue;
        char stroke[64];
        if (!chord_bits_to_string(bits, stroke, sizeof(stroke))) return false;
        if (all) {
            const char *text = dictionary_lookup_bits(dictionary, bits);
            if (!text || strpbrk(text, "\t\n\r")) text = "";
            if (printf("%" PRIu64 "\t%s\t%s\t%s\n", bits, stroke, names[index[bits]], text) < 0) return false;
        } else if (printf("%s\t%s\n", stroke, names[index[bits]]) < 0) return false;
    }
    return fflush(stdout) == 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "--parse") == 0) {
        char stroke[64];
        while (fgets(stroke, sizeof(stroke), stdin)) {
            uint64_t bits;
            stroke[strcspn(stroke, "\r\n")] = '\0';
            if (!stroke_string_to_bits(stroke, &bits) ||
                printf("%" PRIu64 "\n", bits) < 0) return 1;
        }
        return feof(stdin) && fflush(stdout) == 0 ? 0 : 1;
    }
    if (argc == 2 && strcmp(argv[1], "--format") == 0) {
        uint64_t bits;
        while (scanf("%" SCNu64, &bits) == 1) {
            char stroke[64];
            if (!bits || bits >= (UINT64_C(1) << STENO_KEY_COUNT)
                || !chord_bits_to_string(bits, stroke, sizeof(stroke)) || puts(stroke) < 0) return 1;
        }
        return feof(stdin) && fflush(stdout) == 0 ? 0 : 1;
    }
    const bool all = argc > 1 && strcmp(argv[1], "--all") == 0;
    const bool phrases = argc > 1 && strcmp(argv[1], "--phrases") == 0;
    const int first = (all || phrases) ? 2 : 1;
    if (argc <= first) {
        fprintf(stderr, "usage: %s [--all|--phrases] DICTIONARY.json ...\n", argv[0]);
        return 1;
    }
    Dictionary dictionary = {0};
    unsigned char *index = calloc((size_t)1 << STENO_KEY_COUNT, sizeof(*index));
    // Model the preceding strokes of a multi-stroke entry as one history item.
    Translation *prefix = NULL;
    arrput(prefix, ((Translation){0}));
    bool ok = index != NULL;
    for (int i = first; ok && i < argc; ++i) ok = dictionary_load(&dictionary, argv[i]);
    if (ok && phrases) {
        for (ptrdiff_t i = 0; ok && i < shlen(dictionary.entries); ++i) {
            const Dictionary_Entry *entry = &dictionary.entries[i];
            if (strpbrk(entry->key, "#/") || !strchr(entry->value, ' ') || strpbrk(entry->value, "\t\r\n")) continue;
            uint64_t bits;
            ok = stroke_string_to_bits(entry->key, &bits)
                && printf("%" PRIu64 "\t%s\t%s\n", bits, entry->key, entry->value) >= 0;
        }
        ok = ok && fflush(stdout) == 0;
    } else if (ok) {
        ok = scan(&dictionary, index, prefix, all);
    }
    arrfree(prefix->strokes);
    arrfree(prefix);
    free(index);
    dictionary_destroy(&dictionary);
    return ok ? 0 : 1;
}
