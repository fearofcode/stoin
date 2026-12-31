"""Shared I/O for the offline dictionary builders. Use the engine for stroke identity."""

import json
import os
import subprocess
import tempfile


def probe_rows(probe, mode, *paths):
    output = subprocess.check_output([probe, mode, *paths]).decode("utf-8").replace("\r\n", "\n")
    for line in output.split("\n"):
        if line:
            yield line.split("\t")


def reservations(probe, paths):
    direct, occupied, keys = {}, {}, {}
    for raw, stroke, kind, text in probe_rows(probe, "--all", *paths):
        bits = int(raw)
        occupied[bits] = kind
        if kind == "direct":
            direct[bits] = text
            keys[stroke] = bits

    # A newly added *base* can change an existing reading too. Reserve parents
    # of protected strokes for Stoin's terminal G/S/D/Z and alternate DZ folds.
    blocked = set(occupied)
    suffixes = [keys[s] for s in ("G", "-S", "D", "Z") if s in keys]
    d, z = 1 << 21, 1 << 22
    for bits, kind in occupied.items():
        if kind == "direct":
            continue
        for suffix in suffixes:
            if bits & suffix and bits < suffix * 2:
                blocked.add(bits ^ suffix)
        if bits & d and bits & z:
            blocked.update((bits ^ d, bits ^ z, bits ^ (d | z)))
    # A new suffix key would enable folding on unrelated strokes.
    blocked.update(1 << i for i in (18, 20, 21, 22))
    return direct, blocked


def format_strokes(probe, keys):
    raw = "".join(f"{k}\n" for k in keys)
    names = subprocess.check_output([probe, "--format"], input=raw, text=True).splitlines()
    if len(names) != len(keys):
        raise ValueError("Unexpected number of formatted outlines")
    return dict(zip(keys, names))


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(f.name, path)
