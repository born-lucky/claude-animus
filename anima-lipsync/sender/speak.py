"""Says a text with Kokoro and moves the avatar's mouth with it. The example for connecting a voice program.

    python speak.py "Hello there. How are you today?" --model kokoro-v1.0.onnx --voices voices-v1.0.bin
    python speak.py "Hello there." --model ... --voices ... --silent      (no sound device is opened)

One thread makes the pieces (one per sentence), the main thread plays them, and the feed is told about both.
"""
import argparse
import queue
import re
import threading
import time

import numpy as np

import kokoro_phones
import voice_feed


class SilentStream:
    """Stands in for the speakers: takes the time a real stream takes, makes no sound."""

    latency = 0.09

    def __init__(self, rate: int) -> None:
        self.rate, self.until = rate, 0.0

    def write(self, x) -> None:
        now = time.perf_counter()
        self.until = max(self.until, now + self.latency) + len(x) / self.rate
        time.sleep(max(0.0, self.until - self.latency - now))

    def stop(self) -> None:  # like the real one: returns when everything has been played
        time.sleep(max(0.0, self.until - time.perf_counter()))

    def close(self) -> None:
        pass


def open_stream(rate: int, silent: bool):
    if silent:
        return SilentStream(rate)
    import sounddevice as sd

    stream = sd.OutputStream(samplerate=rate, channels=1, dtype="float32", latency="low")
    stream.start()
    return stream


def say(text: str, synth, silent: bool = False, off_folder: str = ".") -> None:
    """synth(sentence) -> (float32 samples, rate, phones or None)."""
    parts = [p for p in re.split(r"(?<=[.!?])\s+", text.strip()) if p]
    if not parts:
        return
    line = voice_feed.line(off_folder, text, len(parts))  # sends "begin"; None when the feed is switched off
    ready: queue.Queue = queue.Queue()

    def make() -> None:
        try:
            for i, part in enumerate(parts):
                x, rate, phones = synth(part)
                x = np.asarray(x, np.float32).ravel()
                if line:
                    line.piece(part, x, rate, phones, i == len(parts) - 1)  # the mouth gets it before it is heard
                ready.put((x, rate))
        except Exception as e:  # noqa: BLE001
            ready.put(e)
            return
        ready.put(None)

    threading.Thread(target=make, daemon=True).start()
    stream = None
    try:
        while (item := ready.get()) is not None:
            if isinstance(item, Exception):
                raise item
            x, rate = item
            stream = stream or open_stream(rate, silent)
            if line:
                line.handed(len(x), rate, stream)  # just before the write: when this piece will really be heard
            stream.write(x.reshape(-1, 1))
            if line:
                line.wrote()
        if line:
            line.end()
        if stream:
            stream.stop()
    except BaseException:
        if line:
            line.stop()  # the voice broke off: the mouth closes now
        raise
    finally:
        if stream:
            stream.close()
        voice_feed.flush()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("text")
    ap.add_argument("--model", required=True)
    ap.add_argument("--voices", required=True)
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--silent", action="store_true", help="open no sound device, only feed the avatar")
    a = ap.parse_args()
    kokoro = kokoro_phones.load(a.model, a.voices)
    say(a.text, lambda s: kokoro_phones.speak(kokoro, s, voice=a.voice), a.silent)


if __name__ == "__main__":
    main()
