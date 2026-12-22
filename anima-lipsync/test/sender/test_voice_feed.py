"""python test/sender/test_voice_feed.py      The Python sender against a small server: no sound, no model, only numpy."""
import http.server
import json
import os
import struct
import sys
import tempfile
import threading
import time

import numpy as np

got = []


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        n = struct.unpack("<I", body[:4])[0]
        got.append((json.loads(body[4 : 4 + n]), body[4 + n :], time.time() * 1000))
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
os.environ["VOICE_FEED_URL"] = f"http://127.0.0.1:{server.server_port}"
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sender"))
import kokoro_phones  # noqa: E402
import speak  # noqa: E402

RATE = 24000


def synth(text):
    time.sleep(0.05)
    return np.sin(np.arange(int(RATE * 0.8)) / 20) * 0.5, RATE, [["a", 0.1, 0.7]]


with tempfile.TemporaryDirectory() as folder:
    speak.say("One here. Two here. Three.", synth, silent=True, off_folder=folder)
    kinds = [h["kind"] for h, _, _ in got]
    assert kinds[0] == "begin" and kinds[-1] == "end" and kinds.count("piece") == 3 and "sync" in kinds, kinds
    assert got[0][0]["pieces"] == 3 and len({h["line"] for h, _, _ in got}) == 1
    at = {}
    for h, pcm, when in got:
        if h["kind"] == "piece":
            assert len(pcm) == h["samples"] * 2 == int(RATE * 0.8) * 2 and h["phones"] == [["a", 0.1, 0.7]]
            assert h["at"] > when, "a piece must arrive before it is heard"
            assert h["last"] == (h["seq"] == 2)
        if h["kind"] in ("piece", "sync"):
            at[h["seq"]] = h["at"]
    for a, b in ((0, 1), (1, 2)):
        assert abs(at[b] - at[a] - 800) < 40, at  # one stream: each piece follows the one before it
    assert abs(got[-1][0]["at"] - at[2] - 800) < 40

    got.clear()  # the off switch
    open(os.path.join(folder, "voicefeed.off"), "w").close()
    speak.say("One.", synth, silent=True, off_folder=folder)
    assert not got
    os.remove(os.path.join(folder, "voicefeed.off"))

    def broken(text):
        if text == "Two.":
            raise RuntimeError("no voice")
        return synth(text)

    try:
        speak.say("One. Two.", broken, silent=True, off_folder=folder)
        raise AssertionError("the error must reach the caller")
    except RuntimeError:
        pass
    assert got[-1][0]["kind"] == "stop"

assert kokoro_phones.shift_phones([["a", 0.0, 0.2], ["b", 0.2, 0.5]], -0.3, 1.0) == [["b", 0.0, 0.2]]
print("sender: all passed")
