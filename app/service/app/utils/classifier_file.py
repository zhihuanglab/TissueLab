"""Read a .tlcls's booster attributes without loading the model.

A .tlcls carries every training row (base64, in the `train_data` attribute), so
it grows past what is worth loading to read a few names. XGBoost writes the
attributes at the head of the UBJSON file, each as a length-prefixed string:
the ones not asked for are seeked over.
"""

import struct

_INTS = {b"i": ">b", b"U": ">B", b"I": ">h", b"l": ">i", b"L": ">q"}
# No name list or lineage comes near this; a longer one is skipped like the rest.
_MAX_VALUE_BYTES = 1024 * 1024
_MAX_KEY_BYTES = 4096


def _length(f, marker):
    fmt = _INTS.get(marker)
    if fmt is None:
        raise ValueError("not a UBJSON length")
    raw = f.read(struct.calcsize(fmt))
    n = struct.unpack(fmt, raw)[0]
    if n < 0:
        raise ValueError("negative length")
    return n


def _key(f, marker):
    n = _length(f, marker)
    if n > _MAX_KEY_BYTES:
        raise ValueError("key too long")
    return f.read(n)


def read_booster_attributes(path, wanted):
    """{name: value} for those of `wanted` the file at `path` has; None when it
    is not a UBJSON model with the attributes at its head (older formats, JSON,
    a damaged file)."""
    keys = {name.encode(): name for name in wanted}
    found = {}
    try:
        with open(path, "rb") as f:
            size = f.seek(0, 2)
            f.seek(0)
            for section in (b"learner", b"attributes"):
                if f.read(1) != b"{" or _key(f, f.read(1)) != section:
                    return None
            if f.read(1) != b"{":
                return None
            while True:
                marker = f.read(1)
                if marker == b"}":
                    return found
                key = _key(f, marker)
                if f.read(1) != b"S":
                    return None
                n = _length(f, f.read(1))
                end = f.tell() + n
                if end > size:
                    return None
                if key in keys and n <= _MAX_VALUE_BYTES:
                    found[keys[key]] = f.read(n).decode("utf-8")
                    if len(found) == len(keys):
                        return found
                f.seek(end)
    except (OSError, ValueError, struct.error):
        return None
