#include "phrasing.h"

#include <stdio.h>

static bool print_suggestion(
    const char *text,
    const char *outline,
    Phrase_Namespace namespace,
    void *userdata
)
{
    (void)userdata;
    // NUL delimiters keep whitespace in translations intact.
    return printf("%d%c%s%c%s%c", (int)namespace, 0, outline, 0, text, 0) > 0;
}

int main(int argc, char **argv)
{
    if (argc != 2) return 1;
    Phrasing *phrasing = phrasing_load(argv[1]);
    if (phrasing == NULL) return 1;
    const bool ok = phrasing_for_each_suggestion(phrasing, print_suggestion, NULL);
    phrasing_destroy(phrasing);
    return ok && fflush(stdout) == 0 ? 0 : 1;
}
