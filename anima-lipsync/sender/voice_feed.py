"""Tells an avatar what a voice says and exactly when, so its mouth can follow the real sound.

The program that plays the voice calls the small methods of Line while it speaks (speak.py shows how). They only do a little arithmetic and put a
message in a bounded queue: they never wait and never raise. One daemon thread turns the samples into
16-bit PCM and posts everything to the avatar app on 127.0.0.1. When nobody listens there, nothing happens.
The off switch is a file voicefeed.off in the folder given to line(), read once per spoken line.

Message: 4-byte little-endian header length, JSON header, then (kind "piece" only) mono s16le samples.

Times. PortAudio's blocking stream (Windows MME, latency "low") starts with its buffers full of silence, and
a buffer is only sent when it is full. Measured with silent streams (120 lines, mono 24 kHz, 2026-12-21):
the first sample is played stream.latency + 22 ms (+-10) after the first write begins, later samples follow
without a gap, a write returns stream.latency (+-15 ms) before its last sample is played, and after the
stream ran dry a new piece is heard about 20 ms after its write begins. "Played" means consumed by Windows;
a delay inside the headset (Bluetooth, wireless) cannot be seen from here ("voiceOffsetMs" trims it).
"""
from __future__ import annotations

import ctypes
import functools
import http.client
import json
import os
import queue
import struct
import threading
import time
from urllib.parse import urlsplit

import numpy as np

FIRST_S = 0.022  # first sample of a line: this much after write + stream.latency
DRY_S = 0.020  # first sample after an underrun: this much after the write begins
AHEAD_S = (-0.016, 0.014)  # a blocking write returns stream.latency + this range before its last sample
MOVED_S = 0.004  # a queued piece whose time moved more than this gets a new sync
TIMEOUT_S = 0.8  # one message; only ever costs time on the feed thread
BACKOFF_S = 2.0  # after a failed line start, do not try again for this long
IDLE_S = 2.0  # close the kept connection after this much silence

_clock = time.perf_counter  # time.monotonic only ticks every 15.6 ms on this Python
_q: queue.Queue = queue.Queue(maxsize=128)
_thread: threading.Thread | None = None
_count = 0
_current: Line | None = None
_first = {"latency": 0.0933, "setup": 0.03}  # learned from the last line, used to predict the next start
_mix = {"per_s": 0.011}  # learned: room mix time per second of sound, which a piece the speakers already wait for has to pass first


def _wall_ms() -> float:
    """Epoch ms to better than 1 ms (time.time() moves in steps of up to 15.6 ms here)."""
    try:
        ft = ctypes.c_uint64()
        ctypes.windll.kernel32.GetSystemTimePreciseAsFileTime(ctypes.byref(ft))
        return ft.value / 1e4 - 11644473600000.0
    except Exception:  # noqa: BLE001
        return time.time() * 1000


def _quiet(f):
    @functools.wraps(f)
    def g(*a, **k):
        try:
            return f(*a, **k)
        except Exception:  # noqa: BLE001  # the voice must never notice the feed
            return None
    return g


@_quiet
def line(home: str, text: str, pieces: int) -> Line | None:
    """A new spoken line, or None when the feed is switched off. Sends "begin"."""
    global _thread, _count, _current
    if os.path.exists(os.path.join(home, "voicefeed.off")):
        _current = None
        return None
    if _thread is None or not _thread.is_alive():
        _thread = threading.Thread(target=_run, daemon=True, name="voice-feed")
        _thread.start()
    _count += 1
    ln = _current = Line(f"{os.getpid()}-{int(_wall_ms())}-{_count}")
    ln._send("begin", text=text, pieces=pieces)
    return ln


@_quiet
def abort() -> None:
    """The voice code failed: stop the line that is still open, if any."""
    if _current is not None:
        _current.stop()


def flush(secs: float = 2.0) -> None:
    """Wait until everything has been sent: only for programs that end right after speaking."""
    until = _clock() + secs
    while _q.unfinished_tasks and _clock() < until:
        time.sleep(0.01)


class Line:
    """One spoken line. piece() is called by the thread that makes the sound, the rest by the one that plays it."""

    def __init__(self, id_: str) -> None:
        self.id = id_
        self.open = True
        self.lock = threading.Lock()
        self.start = _clock()  # earliest moment the first write can begin
        self.end_at: float | None = None  # when everything handed over so far has been played; None: nothing yet
        self.latency = _first["latency"]
        self.queued: list[list] = []  # [seq, seconds, at as last told, made when the player was waiting (else None)] of pieces not yet handed over
        self.now: tuple[float, float] | None = None  # the running write: when it began, its length
        self.seq = 0  # next piece made
        self.played = 0  # next piece handed over

    def _send(self, kind: str, pcm=None, **f) -> None:
        now, wall = _clock(), _wall_ms()
        if "at" in f:
            f["at"] = round(wall + (f["at"] - now) * 1000, 1)
        try:
            _q.put_nowait(({"v": 1, "kind": kind, "line": self.id, "sent": round(wall, 1), **f}, pcm))
        except queue.Full:
            pass

    def _next_at(self, secs: float) -> float:
        """When a piece this long, queued behind everything known so far, would be heard."""
        if self.end_at is None:
            t = max(self.start, _clock()) + _first["setup"] + self.latency + FIRST_S
        else:
            t = max(self.end_at, _clock() + secs * _mix["per_s"] + DRY_S)
        return t + sum(q[1] for q in self.queued)

    @_quiet
    def due(self, wait: float) -> None:
        """The first write will not begin before this many seconds from now."""
        self.start = _clock() + max(0.0, wait)

    @_quiet
    def piece(self, text: str, x, rate: int, phones, last: bool) -> None:
        with self.lock:
            if not self.open:
                return
            if self.seq == 0:
                self.start = max(self.start, _clock())
            n, at = len(x), self._next_at(len(x) / rate)
            waiting = self.end_at is not None and self.now is None and not self.queued
            self.queued.append([self.seq, n / rate, at, _clock() if waiting else None])
            self._send("piece", x, seq=self.seq, text=text, rate=int(rate), samples=n, at=at, phones=phones, last=last)
            self.seq += 1

    @_quiet
    def handed(self, n: int, rate: int, stream) -> None:
        """Called just before n finished (room-mixed) samples are written to the stream."""
        with self.lock:
            if not self.open:
                return
            now = _clock()
            if self.end_at is None:
                self.latency = _first["latency"] = float(getattr(stream, "latency", self.latency))
                _first["setup"] = min(0.06, max(0.0, now - self.start))  # the very first open is slower
                at = now + self.latency + FIRST_S
            else:
                at = max(self.end_at, now + DRY_S)
            self.end_at = at + n / rate
            self.now = now, n / rate
            if self.queued:
                _, secs, _, made = self.queued.pop(0)
                if made is not None and secs > 0.5:
                    _mix["per_s"] += (min(0.03, (now - made) / secs) - _mix["per_s"]) / 2
            self._send("sync", seq=self.played, at=at)
            self.played += 1
            self._resync()

    @_quiet
    def wrote(self) -> None:
        """Called when that write returned: its buffers are full, which shows where the stream really is."""
        with self.lock:
            if not self.open or self.now is None:
                return
            (_, secs), self.now, now = self.now, None, _clock()
            if secs > self.latency + 0.05:  # long enough that the write had to wait for the speakers
                lo, hi = (now + self.latency + d for d in AHEAD_S)
                self.end_at = min(max(self.end_at, lo), hi)
                self._resync()

    def _resync(self) -> None:
        t = self.end_at
        for q in self.queued:
            if abs(q[2] - t) > MOVED_S:
                q[2] = t
                self._send("sync", seq=q[0], at=t)
            t += q[1]

    @_quiet
    def end(self) -> None:
        self._close("end")

    @_quiet
    def stop(self) -> None:
        self._close("stop")

    def _close(self, kind: str) -> None:
        with self.lock:
            if self.open:
                self.open = False
                self._send(kind, at=_clock() if self.end_at is None else self.end_at)


# --- the feed thread ------------------------------------------------------
def _port() -> int:
    """Only the port of VOICE_FEED_URL counts: the feed never leaves this PC."""
    return urlsplit(os.environ.get("VOICE_FEED_URL") or "http://127.0.0.1:8778").port or 8778


def pack(head: dict, x=None) -> bytes:
    pcm = b""
    if x is not None:
        pcm = (np.clip(np.asarray(x, np.float32).ravel(), -1, 1) * 32767).round().astype("<i2").tobytes()
    h = json.dumps(head, ensure_ascii=False).encode("utf-8")
    return struct.pack("<I", len(h)) + h + pcm


def _run() -> None:
    conn = None
    live = None  # id of the line the avatar accepted
    fails = 0
    resume = 0.0
    while True:
        try:
            head, x = _q.get(timeout=IDLE_S) if conn else _q.get()
        except queue.Empty:
            conn.close()
            conn = None
            continue
        try:
            if head["kind"] == "begin":
                live, fails = None, 0
                if _clock() < resume:
                    continue
            elif head["line"] != live:
                continue
            body = pack(head, x)
            ok = False
            for fresh in (conn is None, True):
                if conn is None:
                    conn = http.client.HTTPConnection("127.0.0.1", _port(), timeout=TIMEOUT_S)
                try:
                    conn.request("POST", "/voice", body, {"Content-Type": "application/octet-stream"})
                    r = conn.getresponse()
                    r.read()
                    ok = r.status == 200
                    if r.will_close:
                        conn.close()
                        conn = None
                    break
                except Exception as e:  # noqa: BLE001
                    conn.close()
                    conn = None
                    if fresh or isinstance(e, TimeoutError):
                        break  # otherwise the kept connection had been closed meanwhile: once more on a new one
            fails = 0 if ok else fails + 1
            if head["kind"] == "begin":
                if ok:
                    live = head["line"]
                else:
                    resume = _clock() + BACKOFF_S
            elif fails >= 2:
                live = None
        except Exception:  # noqa: BLE001
            pass
        finally:
            _q.task_done()
            head = x = None  # do not keep the samples while waiting
