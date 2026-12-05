"""Low-resolution copies of tissue masks for zoomed-out views.

A tissue mask is stored at full slide resolution (~100k x 75k for a TCGA slide).
A zoomed-out viewport asks for it strided (every ~50th pixel), but a strided
zarr read still decompresses every chunk it touches — at whole-slide zoom, all
of them — so each such request costs seconds and the same work is redone for
every pan, zoom and mask switch. This module reads each mask once at a fixed
stride (``OVERVIEW_MAX_SIDE`` on the long side) and answers coarse requests by
sampling that copy, which takes milliseconds.

Nothing is done for a slide until someone views one of its masks:
  - Only a request that reads most of the mask anyway builds its copy
    (``worth_building``), so no request pays much more than its direct read did.
  - A built copy is kept in memory (LRU, byte budget) and on disk (bit-packed,
    keyed by the mask's on-disk identity), so the decode happens once per mask
    version: later views, other users, a restarted service or the other slot of a
    blue/green pair load it in milliseconds.
  - Once a slide's mask is viewed, its other masks are built in the background:
    people switch between a slide's tissues (Tumor, Stroma, ...). One daemon
    thread reads one chunk at a time, so the build uses about one core of zarr's
    shared decode pool instead of filling it, and never delays shutdown.

A copy is used only while the mask's metadata and chunk directories on disk are
unchanged (see _stamp). The writers (VISTA, patch_masks) delete and recreate a
mask's group, which gives it new directories; zarr's LocalStore and v2
DirectoryStore write each chunk to a temp file and rename it into place, which
updates the chunk's directory even when a chunk is overwritten. A writer that
rewrote chunk files in place without a rename would not be noticed.
"""
from __future__ import annotations

import contextvars
import glob
import hashlib
import math
import os
import queue
import threading
import time
from collections import OrderedDict
from typing import Any, Callable, Dict, Optional, Tuple

import numpy as np

from app.core.logger import logger

# Long side of the cached copy. 4096 keeps a whole-slide mask at <= 16 MB (bool)
# in memory, ~2 MB bit-packed on disk, and is finer than any viewport that would
# use it (see covers()).
OVERVIEW_MAX_SIDE = 4096
_BUDGET_BYTES = int(float(os.environ.get("TL_MASK_OVERVIEW_CACHE_MB", "256")) * 1024 * 1024)
_DISK_DAYS = 14
_disk_dir: Optional[str] = None


def _cache_dir() -> str:
    """Where copies are saved: under the service's own storage (shared by both
    slots of a blue/green pair), not the system temp dir, where other users of
    the host could read derived masks or plant files. Created owner-only."""
    global _disk_dir
    if _disk_dir is None:
        override = os.environ.get("TL_MASK_OVERVIEW_CACHE_DIR")
        if override:
            _disk_dir = os.path.join(override, "tissuelab-mask-overview")
        else:
            from app.config.path_config import SERVICE_ROOT_DIR
            _disk_dir = os.path.join(SERVICE_ROOT_DIR, "storage", "cache", "mask-overview")
    return _disk_dir

_lock = threading.Lock()
# key -> (stamp, stride, array)
_entries: "OrderedDict[Tuple[str, str], Tuple[tuple, int, np.ndarray]]" = OrderedDict()
_build_locks: Dict[Tuple[str, str], threading.Lock] = {}
# store -> (masks group stamp, viewed mask's stamp) when its other masks were
# last queued. A run that rewrites the masks changes it, so they are queued again.
_prewarmed: Dict[str, tuple] = {}
_PREWARMED_MAX = 4096
# Stores waiting for a background build, and the one daemon thread that runs them.
_jobs: "queue.Queue[str]" = queue.Queue()
_worker: Optional[threading.Thread] = None


def _norm(path: str) -> str:
    return os.path.normcase(os.path.realpath(path))


def overview_stride(mask_shape: Tuple[int, int]) -> int:
    return max(1, math.ceil(max(mask_shape) / OVERVIEW_MAX_SIDE))


def covers(mask_shape: Tuple[int, int], stride_x: int, stride_y: int) -> bool:
    """True when a request read at (stride_x, stride_y) can be answered from the
    overview: each overview pixel then spans at most two output pixels, below what
    the overlay's smoothing shows, and tissue masks are patch-based, far coarser
    than that. Below that zoom the viewport is small enough to read directly."""
    s0 = overview_stride(mask_shape)
    return s0 > 1 and min(stride_x, stride_y) * 2 >= s0


def worth_building(mask_shape: Tuple[int, int], rows: int, cols: int) -> bool:
    """True when a request reads at least half the mask. Its direct read then
    touches at least half the chunks, so building the overview costs at most about
    twice what the request costs anyway. A smaller first request reads directly:
    building for it would make a mid-zoom view several times slower."""
    return rows * cols * 2 >= mask_shape[0] * mask_shape[1]


def _mtimes(*paths: str) -> tuple:
    """(mtime, inode, size) of each path, None where it is missing. The inode
    and size catch a node deleted and recreated within one mtime tick (1-2 s on
    HFS+, FAT/exFAT and some network shares), which the mtime alone misses."""
    stamp = []
    for p in paths:
        try:
            st = os.stat(p)
            stamp.append((st.st_mtime_ns, st.st_ino, st.st_size))
        except OSError:
            stamp.append(None)
    return tuple(stamp)


def _latest_subdir_mtime(path: str) -> Optional[tuple]:
    """Latest mtime among the directories directly under ``path``, with the
    number of such directories and the sum of their inodes (a row directory
    deleted and recreated within one mtime tick gets a new inode), or None."""
    latest = None
    count = 0
    inodes = 0
    try:
        with os.scandir(path) as entries:
            for entry in entries:
                try:
                    if entry.is_dir(follow_symlinks=False):
                        st = entry.stat(follow_symlinks=False)
                        latest = st.st_mtime_ns if latest is None else max(latest, st.st_mtime_ns)
                        count += 1
                        inodes += st.st_ino
                except OSError:
                    pass
    except OSError:
        return None
    return None if latest is None else (latest, count, inodes)


def _stamp(zarr_path: str, sub: Optional[str]) -> Optional[tuple]:
    """Identity on disk (metadata and directory mtimes) of one mask, or of the
    masks group as a whole when ``sub`` is None; None when it cannot be read.

    The layouts a store here can have, and what covers each one:
      - zarr v3 default keys ``c/<row>/<col>``: ``c`` and its row directories;
      - v2 nested keys ``<row>/<col>`` (also after the in-place v2 -> v3
        migration, which keeps v2 chunk keys): the row directories under the mask;
      - v2 flat keys ``<row>.<col>`` (the v2 default, also after migration) and
        v3 ``c.<row>.<col>``: chunk files directly in the mask directory, whose
        own mtime changes with each one written, replaced or deleted;
      - metadata: ``zarr.json`` and/or ``.zarray`` (a migration adds the one and
        later drops the other, so the copy is rebuilt once).

    A mask's stamp also takes the latest mtime of its chunk-row directories
    (``c/<row>`` in zarr v3, ``<row>`` in nested v2). A chunk added to a row that
    already exists changes only that row's directory, and rows that are all
    background are never written (zarr skips empty chunks), so no single row is
    enough: with only ``c`` or the last row watched, a copy read while a row was
    being written kept the final stamp and was served with a hole. About one
    stat per 1024 rows of the slide."""
    try:
        if not os.path.isdir(zarr_path):
            st = os.stat(zarr_path)  # single-file store (.zarr.zip)
            return ("file", st.st_mtime_ns, st.st_size)
    except OSError:
        return None
    ts = os.path.join(zarr_path, "Tissue-Segmentation")
    if sub is None:
        return _mtimes(os.path.join(ts, "zarr.json"), os.path.join(ts, "masks"),
                       os.path.join(ts, "masks", "zarr.json"))
    base = os.path.join(ts, "masks", sub, "mask")
    return _mtimes(os.path.join(ts, "zarr.json"), os.path.join(ts, "masks", "zarr.json"), base,
                   os.path.join(base, "zarr.json"), os.path.join(base, ".zarray"),
                   os.path.join(base, "c")) + (
        _latest_subdir_mtime(os.path.join(base, "c")), _latest_subdir_mtime(base))


def _chunk_shape(dataset: Any) -> Tuple[int, int]:
    chunks = tuple(getattr(dataset, "chunks", None) or (1024, 1024))
    return max(1, int(chunks[0])), max(1, int(chunks[1]))


# --- Disk copy ------------------------------------------------------------------------
# <sha(store)>-<sha(sub)>-<sha(stamp, stride)>.npz: the prefix finds a store's (or a
# mask's) files to drop, the suffix makes a rewritten mask a different file.

def _h(value: str) -> str:
    return hashlib.sha1(value.encode("utf-8")).hexdigest()[:16]


def _disk_path(key: Tuple[str, str], stamp: tuple, stride: int) -> str:
    return os.path.join(_cache_dir(), f"{_h(key[0])}-{_h(key[1])}-{_h(repr((stamp, stride)))}.npz")


def _remove(pattern: str, keep: Optional[str] = None) -> None:
    for path in glob.glob(pattern):
        if path != keep:
            try:
                os.remove(path)
            except OSError:
                pass


def _load_disk(key, stamp, stride: int) -> Optional[np.ndarray]:
    path = _disk_path(key, stamp, stride)
    try:
        with np.load(path) as npz:
            shape = tuple(int(v) for v in npz["shape"])
            bits = npz["bits"]
        try:
            os.utime(path)  # the prune below goes by last use, not by when it was saved
        except OSError:
            pass
        return np.unpackbits(bits, count=shape[0] * shape[1]).reshape(shape).astype(bool)
    except FileNotFoundError:
        return None
    except Exception as e:  # a torn or foreign file: rebuild over it
        logger.warning(f"[mask_overview] unreadable cache file {path}: {e}")
        return None


def _store_disk(key, stamp, stride: int, arr: np.ndarray) -> None:
    path = _disk_path(key, stamp, stride)
    disk_dir = _cache_dir()
    try:
        os.makedirs(disk_dir, mode=0o700, exist_ok=True)
        tmp = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as handle:
            np.savez_compressed(handle, shape=np.array(arr.shape), bits=np.packbits(arr, axis=None))
        os.replace(tmp, path)
        # Older versions of this mask, and anything not used for two weeks.
        _remove(os.path.join(disk_dir, f"{_h(key[0])}-{_h(key[1])}-*.npz"), keep=path)
        cutoff = time.time() - _DISK_DAYS * 86400
        for name in os.listdir(disk_dir):
            entry = os.path.join(disk_dir, name)
            try:
                if os.path.getmtime(entry) < cutoff:
                    os.remove(entry)
            except OSError:
                pass
    except OSError as e:
        logger.warning(f"[mask_overview] could not save {path}: {e}")


# --- Memory copy ----------------------------------------------------------------------

def _get(key, stamp) -> Optional[Tuple[int, np.ndarray]]:
    with _lock:
        entry = _entries.get(key)
        if entry is None:
            return None
        if stamp is None or entry[0] != stamp:
            # Leave it: a caller holding a stamp from before a rewrite must not
            # drop the newer copy. A stale entry is replaced by the next put
            # or ages out of the LRU.
            return None
        _entries.move_to_end(key)
        return entry[1], entry[2]


def _put(key, stamp, stride: int, arr: np.ndarray) -> None:
    with _lock:
        _entries[key] = (stamp, stride, arr)
        _entries.move_to_end(key)
        total = sum(e[2].nbytes for e in _entries.values())
        while total > _BUDGET_BYTES and len(_entries) > 1:
            _, old = _entries.popitem(last=False)
            total -= old[2].nbytes


def _cached(key, stamp, stride: int) -> Optional[Tuple[int, np.ndarray]]:
    hit = _get(key, stamp)
    if hit is not None or stamp is None:
        return hit
    arr = _load_disk(key, stamp, stride)
    if arr is None:
        return None
    _put(key, stamp, stride, arr)
    return stride, arr


def _have(key, stamp, stride: int) -> bool:
    """Whether this version is in memory or on disk, without loading it or
    touching the LRU order: the background build checks every mask of a slide
    each time it is queued, and loading them all would push out copies in use."""
    with _lock:
        entry = _entries.get(key)
        if entry is not None and entry[0] == stamp:
            return True
    return os.path.exists(_disk_path(key, stamp, stride))


def _build_lock(key: Tuple[str, str]) -> threading.Lock:
    with _lock:
        return _build_locks.setdefault(key, threading.Lock())


def _save(zarr_path: str, sub: str, key, stamp, stride: int, arr: np.ndarray) -> bool:
    """Keep the copy only if the mask's stamp is the same as before the read: a
    copy read while the mask was being written, or after a rewrite began, would
    otherwise be saved under a stamp that a later request matches, and replace
    the current version's file on disk."""
    if stamp is None or _stamp(zarr_path, sub) != stamp:
        return False
    _put(key, stamp, stride, arr)
    _store_disk(key, stamp, stride, arr)
    return True


def get_overview(zarr_path: str, sub: str, mask_dataset: Any, build: bool,
                 prewarm_siblings: bool = False) -> Optional[Tuple[int, np.ndarray]]:
    """(stride, copy) of the mask read every ``stride`` pixels, from memory or disk.
    When neither has it: built if ``build`` (see worth_building), else None, and
    the caller reads the store directly instead of waiting for a build. Concurrent
    building calls for the same mask wait for one build. ``prewarm_siblings``
    (viewer requests) queues the slide's other masks once a copy is in hand."""
    key = (_norm(zarr_path), sub)
    stamp = _stamp(zarr_path, sub)
    stride = overview_stride(tuple(mask_dataset.shape))
    result = _cached(key, stamp, stride)
    if result is None and build:
        with _build_lock(key):
            result = _cached(key, stamp, stride)
            if result is None:
                started = time.perf_counter()
                arr = np.asarray(mask_dataset[::stride, ::stride], dtype=bool)
                logger.info(f"[mask_overview] built {sub} of {zarr_path} {arr.shape} "
                            f"in {time.perf_counter() - started:.2f}s")
                _save(zarr_path, sub, key, stamp, stride, arr)
                result = stride, arr
    if result is not None and prewarm_siblings and stamp is not None:
        _queue_siblings(zarr_path, key[0], stamp)
    return result


def sample(overview: np.ndarray, stride: int,
           y0: int, y1: int, stride_y: int, x0: int, x1: int, stride_x: int) -> np.ndarray:
    """What ``mask[y0:y1:stride_y, x0:x1:stride_x]`` returns, taken from the
    overview: overview pixel i is full-resolution pixel i * stride, and each
    requested pixel takes the nearest one (at most stride / 2 away, in either
    direction). Same shape as the direct strided read."""
    half = stride // 2
    rows = np.minimum((np.arange(y0, y1, stride_y) + half) // stride, overview.shape[0] - 1)
    cols = np.minimum((np.arange(x0, x1, stride_x) + half) // stride, overview.shape[1] - 1)
    return overview[np.ix_(rows, cols)]


# --- Background build of a slide's other masks ------------------------------------------

def _read_serial(dataset: Any, stride: int, abandon: Callable[[], bool]) -> Optional[np.ndarray]:
    """``dataset[::stride, ::stride]`` read one chunk at a time. A single strided
    read hands all its chunks to zarr's decode pool at once, which the service's
    other zarr reads share; this keeps one of them busy at a time. None when
    ``abandon()`` turns true between chunk rows (a request built the copy)."""
    height, width = dataset.shape
    chunks = _chunk_shape(dataset)
    # At least 1024 px per read, so small chunks do not multiply the per-call cost.
    bh = chunks[0] * max(1, -(-1024 // chunks[0]))
    bw = chunks[1] * max(1, -(-1024 // chunks[1]))
    out = np.empty((-(-height // stride), -(-width // stride)), dtype=bool)
    for r0 in range(0, height, bh):
        if abandon():
            return None
        r1 = min(height, r0 + bh)
        y = -(-r0 // stride) * stride  # first sampled row in this band
        for c0 in range(0, width, bw):
            c1 = min(width, c0 + bw)
            x = -(-c0 // stride) * stride
            if y < r1 and x < c1:
                out[y // stride:-(-r1 // stride), x // stride:-(-c1 // stride)] = \
                    dataset[y:r1:stride, x:c1:stride]
    return out


def _queue_siblings(zarr_path: str, norm_path: str, mask_stamp: tuple) -> None:
    global _worker
    mark = (_stamp(zarr_path, None), mask_stamp)
    with _lock:
        if _prewarmed.get(norm_path) == mark:
            return
        if len(_prewarmed) >= _PREWARMED_MAX:
            _prewarmed.clear()
        _prewarmed[norm_path] = mark
        if _worker is None or not _worker.is_alive():
            # Daemon: a build in progress never holds up a restart or a slot switch.
            _worker = threading.Thread(target=_work, name="mask-overview", daemon=True)
            _worker.start()
    _jobs.put(zarr_path)


def _work() -> None:
    while True:
        zarr_path = _jobs.get()
        # An empty context: the job must not report into, or trace under, the
        # request that happened to queue it or start this thread.
        contextvars.Context().run(_build_siblings, zarr_path)


def _build_siblings(zarr_path: str) -> None:
    from app.config.zarr_compat import open_zarr_cm
    failed = False
    try:
        # Read only, never the v2 -> v3 migration a default open may run.
        with open_zarr_cm(zarr_path, "r", auto_convert=False) as zf:
            masks = zf["Tissue-Segmentation"]["masks"]
            for sub in sorted(masks.keys()):
                # One unreadable mask must not cost the slide its other masks.
                try:
                    node = masks[sub]
                    if not hasattr(node, "keys") or "mask" not in node:
                        continue
                    dataset = node["mask"]
                    if len(getattr(dataset, "shape", ())) != 2 or overview_stride(dataset.shape) <= 1:
                        continue
                    _build_in_background(zarr_path, sub, dataset)
                except Exception as e:
                    failed = True
                    logger.warning(f"[mask_overview] background build of {sub} in {zarr_path} failed: {e}")
    except Exception as e:
        failed = True
        logger.warning(f"[mask_overview] background build for {zarr_path} stopped: {e}")
    if failed:
        # Let the next view of the slide queue it again instead of waiting for
        # its masks to change.
        with _lock:
            _prewarmed.pop(_norm(zarr_path), None)


def _build_in_background(zarr_path: str, sub: str, dataset: Any) -> None:
    key = (_norm(zarr_path), sub)
    stamp = _stamp(zarr_path, sub)
    stride = overview_stride(tuple(dataset.shape))
    if stamp is None or _have(key, stamp, stride):
        return
    # Not under the build lock: a request for this mask must not wait for this
    # slower read. If a request is building it, leave it to the request; if one
    # starts meanwhile, stop once its copy is in.
    if _build_lock(key).locked():
        return
    started = time.perf_counter()
    arr = _read_serial(dataset, stride, lambda: _get(key, stamp) is not None)
    if arr is None:
        return
    logger.info(f"[mask_overview] built {sub} of {zarr_path} {arr.shape} in the background "
                f"in {time.perf_counter() - started:.2f}s")
    _save(zarr_path, sub, key, stamp, stride, arr)
