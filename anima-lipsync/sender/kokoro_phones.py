"""Kokoro speech plus the time of every phoneme in it, from the released model and the same audio.

The released Kokoro ONNX model computes the length of every token (1 frame = 25 ms) but does not output
it. load() names that tensor as an extra output. Nothing else changes: the audio stays bit-identical.
Kokoro.has_timings must stay False: with it, create() inserts pauses and the voice sounds different.

    kokoro = load("kokoro-v1.0.onnx", "voices-v1.0.bin")
    samples, rate, phones = speak(kokoro, "Hello there.", voice="af_heart")
    # phones: [[ipa, t0, t1], ...] in seconds from the first sample, or None when they are not known

The times run about 50 ms late against the sound. Send them as they are: the lip sync engine expects that.
Needs: kokoro-onnx, onnxruntime, numpy.
"""
from __future__ import annotations

import threading
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from kokoro_onnx import Kokoro

_DURATION_TENSOR = b"/encoder/Clip_output_0"
_runs = threading.local()  # .log = [(tokens, (audio, frames)), ...] while this thread wants times


def _field(number: int, body: bytes) -> bytes:
    """One length-delimited protobuf field."""
    n, size = len(body), b""
    while n > 127:
        size += bytes([n & 127 | 128])
        n >>= 7
    return bytes([number << 3 | 2]) + size + bytes([n]) + body


def _fields(b, i: int, end: int):
    """The protobuf fields in b[i:end]: (number, start, start of the body, end)."""
    def varint(i: int) -> tuple[int, int]:
        n = shift = 0
        while True:
            c = b[i]
            n, shift, i = n | (c & 127) << shift, shift + 7, i + 1
            if c < 128:
                return n, i

    while i < end:
        start = i
        key, i = varint(i)
        wire = key & 7
        if wire == 0:
            _, stop = varint(i)
        elif wire == 2:
            size, i = varint(i)
            stop = i + size
        elif wire in (1, 5):
            stop = i + (8 if wire == 1 else 4)
        else:
            raise ValueError("not a model file")
        yield key >> 3, start, i, stop
        i = stop


def _model_with_durations(path: Path) -> bytes:
    """The model's graph with the extra output, its weights left in the file on disk (ONNX "external
    data"): 1 MB instead of a second copy of the 325 MB, and less memory than loading by path."""
    import mmap  # noqa: PLC0415

    def entry(key: bytes, value: object) -> bytes:  # TensorProto.external_data(13)
        return _field(13, _field(1, key) + _field(2, str(value).encode()))

    model = []
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as b:
        for number, start, body, end in _fields(b, 0, len(b)):
            if number != 7:  # ModelProto.graph
                model.append(b[start:end])
                continue
            graph = []
            for n, s, i, e in _fields(b, body, end):
                if n == 5 and e - i > 4096:  # GraphProto.initializer
                    tensor, where = [], []
                    for n2, s2, i2, e2 in _fields(b, i, e):
                        if n2 == 9:  # TensorProto.raw_data
                            where = [entry(b"location", path.name), entry(b"offset", i2),
                                     entry(b"length", e2 - i2), b"\x70\x01"]  # data_location = EXTERNAL
                        else:
                            tensor.append(b[s2:e2])
                    graph.append(_field(5, b"".join(tensor + where)))
                else:
                    graph.append(b[s:e])
            graph.append(_field(12, _field(1, _DURATION_TENSOR)))  # GraphProto.output
            model.append(_field(7, b"".join(graph)))
    return b"".join(model)


def _load_timed(model_path: Path, voices_path: Path) -> Kokoro:
    """Kokoro on a session with the durations as second output, noted per thread by `run`."""
    import onnxruntime as rt  # noqa: PLC0415
    from kokoro_onnx import Kokoro  # noqa: PLC0415
    from kokoro_onnx.session import resolve_providers  # noqa: PLC0415

    options = rt.SessionOptions()
    options.add_session_config_entry(
        "session.model_external_initializers_file_folder_path", str(model_path.parent)
    )
    sess = rt.InferenceSession(
        _model_with_durations(model_path), options, providers=resolve_providers()
    )
    sess._model_path = str(model_path)  # noqa: SLF001 - what from_session() reads
    if len(sess.get_outputs()) != 2:
        raise RuntimeError("the model did not take the extra output")
    plain_run = sess.run

    def run(names, feeds, *args, **kwargs):
        out = plain_run(names, feeds, *args, **kwargs)
        log = getattr(_runs, "log", None)
        if log is not None:
            log.append((feeds, out))
        return out

    sess.run = run
    return Kokoro.from_session(sess, str(voices_path))


def _phones(kokoro: Kokoro, runs: list, x) -> list[list]:
    """[[ipa, t0, t1], ...] in seconds inside `x`, from the model runs that made it."""
    import numpy as np  # noqa: PLC0415
    from kokoro_onnx.chunker import pause_after  # noqa: PLC0415
    from kokoro_onnx.config import SAMPLE_RATE  # noqa: PLC0415
    from kokoro_onnx.trim import trim  # noqa: PLC0415

    symbol = {i: c for c, i in kokoro.tokenizer.vocab.items()}
    phones, at = [], 0
    for n, (feeds, (audio, frames)) in enumerate(runs):
        audio, frames = np.asarray(audio).ravel(), np.asarray(frames).ravel()
        text = "".join(symbol[int(i)] for i in feeds[kokoro._tokens_input][0][1:-1])  # noqa: SLF001
        if len(frames) != len(text) + 2:
            raise ValueError("durations and tokens do not match")
        # create() cuts the silence at both ends of a batch and adds a pause between batches.
        kept, (head, _) = trim(audio)
        if not np.array_equal(kept, x[at : at + len(kept)]):
            raise ValueError("the batches do not match the audio")
        edges = np.concatenate([[0], np.cumsum(frames)]) * (len(audio) / frames.sum())
        edges = (np.clip(edges - head, 0, len(kept)) + at) / SAMPLE_RATE
        phones += [[c, float(edges[i + 1]), float(edges[i + 2])] for i, c in enumerate(text)]
        at += len(kept)
        if n < len(runs) - 1:
            at += int(pause_after(text, 0.25, 0.1) * SAMPLE_RATE)  # the defaults of create()
    if not phones or at != len(x):
        raise ValueError("the batches do not add up to the audio")
    return shift_phones(phones, 0.0, len(x) / SAMPLE_RATE)


def shift_phones(phones: list[list] | None, dt: float, duration: float) -> list[list] | None:
    """The same phones after a cut: moved by `dt` seconds (negative when sound was cut off the
    front), clipped to [0, duration] of the new audio; what falls outside entirely is left out."""
    if phones is None:
        return None
    dt, duration = float(dt), float(duration)
    moved = [[c, round(max(0.0, a + dt), 4), round(min(duration, b + dt), 4)] for c, a, b in phones]
    return [p for p in moved if p[2] > p[1]]


def load(model_path, voices_path) -> Kokoro:
    """Kokoro with phoneme times, or plain Kokoro when this model file does not offer them."""
    try:
        return _load_timed(Path(model_path), Path(voices_path))
    except Exception as e:  # noqa: BLE001
        print(f"kokoro: no phoneme times ({e!a}), loading without", flush=True)
        from kokoro_onnx import Kokoro  # noqa: PLC0415
        return Kokoro(str(model_path), str(voices_path))


def speak(kokoro: Kokoro, text: str, voice: str = "af_heart", speed: float = 1.0, lang: str = "en-us"):
    """(samples, rate, phones). The audio never depends on the timing."""
    _runs.log = []
    try:
        x, rate = kokoro.create(text, voice=voice, speed=speed, lang=lang)
        runs = _runs.log
    finally:
        _runs.log = None
    try:
        phones = _phones(kokoro, runs, x)
    except Exception as e:  # noqa: BLE001
        print(f"kokoro: no phoneme times: {e!a}", flush=True)
        phones = None
    return x, rate, phones
