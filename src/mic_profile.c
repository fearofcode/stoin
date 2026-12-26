#include "mic_profile.h"

#include "../third_party/cjson/cJSON.h"

#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#endif

static bool number(const cJSON *value, double low, double high)
{
    return cJSON_IsNumber(value) && value->valuedouble >= low && value->valuedouble <= high;
}

static bool setting(const cJSON *root, const char *key, int low, int high, int *out)
{
    const cJSON *item = cJSON_GetObjectItemCaseSensitive(root, key);
    if (!number(item, low, high) || item->valueint != item->valuedouble) {
        return false;
    }
    *out = item->valueint;
    return true;
}

static bool parse_profile(const cJSON *root, Mic_Profile *out)
{
    int version;
    Mic_Profile p = { 0 };
    const cJSON *floor = cJSON_GetObjectItemCaseSensitive(root, "floor_db");
    const cJSON *bands = cJSON_GetObjectItemCaseSensitive(root, "bands");
    if (!cJSON_IsObject(root) || !setting(root, "version", 1, 1, &version)
        || !setting(root, "threshold", 15, 95, &p.threshold) || !setting(root, "hold_ms", 20, 120, &p.hold_ms)
        || p.hold_ms % MIC_HOP_MS != 0 || !setting(root, "repeat_dip_db", 0, 12, &p.repeat_dip_db)
        || !setting(root, "window_ms", 1, 1000, &p.window_ms) || !number(floor, -100, 0)
        || !cJSON_IsArray(bands) || cJSON_GetArraySize(bands) != MIC_BANDS) {
        return false;
    }
    p.floor_db = floor->valuedouble;
    double power = 0;
    for (int i = 0; i < MIC_BANDS; ++i) {
        const cJSON *band = cJSON_GetArrayItem(bands, i);
        if (!number(band, 0, 1)) {
            return false;
        }
        p.bands[i] = band->valuedouble;
        power += p.bands[i] * p.bands[i];
    }
    if (fabs(power - 1) > 0.001) {
        return false;
    }
    *out = p;
    return true;
}

Mic_Profile_Status mic_profile_load(const char *path, Mic_Profile *out)
{
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        return errno == ENOENT ? MIC_PROFILE_MISSING : MIC_PROFILE_INVALID;
    }
    char data[8192];
    const size_t bytes = fread(data, 1, sizeof(data), file);
    const bool ok = feof(file) && !ferror(file) && bytes < sizeof(data);
    fclose(file);
    if (!ok || memchr(data, '\0', bytes)) {
        return MIC_PROFILE_INVALID;
    }
    data[bytes] = '\0';
    cJSON *root = cJSON_ParseWithLengthOpts(data, bytes + 1, NULL, true);
    const bool valid = root && parse_profile(root, out);
    cJSON_Delete(root);
    return valid ? MIC_PROFILE_LOADED : MIC_PROFILE_INVALID;
}

bool mic_profile_save(const char *path, const Mic_Profile *p)
{
    cJSON *root = cJSON_CreateObject();
    if (!root) {
        return false;
    }
    const bool built = cJSON_AddNumberToObject(root, "version", 1)
                       && cJSON_AddNumberToObject(root, "threshold", p->threshold)
                       && cJSON_AddNumberToObject(root, "hold_ms", p->hold_ms)
                       && cJSON_AddNumberToObject(root, "repeat_dip_db", p->repeat_dip_db)
                       && cJSON_AddNumberToObject(root, "window_ms", p->window_ms)
                       && cJSON_AddNumberToObject(root, "floor_db", p->floor_db);
    cJSON *bands = built ? cJSON_CreateDoubleArray(p->bands, MIC_BANDS) : NULL;
    if (!bands || !cJSON_AddItemToObject(root, "bands", bands)) {
        cJSON_Delete(bands);
        cJSON_Delete(root);
        return false;
    }
    Mic_Profile checked;
    char *text = parse_profile(root, &checked) ? cJSON_Print(root) : NULL;
    cJSON_Delete(root);
    if (!text) {
        return false;
    }

    // Never truncate a working calibration on a failed write or interrupted prompt.
    const size_t size = strlen(path) + sizeof(".tmp");
    char *tmp = malloc(size);
    bool ok = false;
    if (tmp) {
        snprintf(tmp, size, "%s.tmp", path);
        FILE *file = fopen(tmp, "wbx");
        if (file) {
            ok = fprintf(file, "%s\n", text) > 0;
            if (fclose(file) != 0) {
                ok = false;
            }
#ifdef _WIN32
            if (ok) {
                ok = MoveFileExA(tmp, path, MOVEFILE_REPLACE_EXISTING) != 0;
            }
#else
            if (ok) {
                ok = rename(tmp, path) == 0;
            }
#endif
            if (!ok) {
                remove(tmp);
            }
        }
        free(tmp);
    }
    cJSON_free(text);
    return ok;
}
