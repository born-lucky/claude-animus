# Licenses of what ships in ui/lipsync

Everything in this folder is original code for Anima (MIT, like the rest of the app) except the data
listed here. Nothing else is bundled: no espeak, no Kokoro code or weights, no third-party JS.

## model-data.js — weights trained for this project

The two small networks in `model-data.js` were trained from scratch with `test/lipsync/tools/train.py`. They contain
no third-party weights or recordings. Their training audio was synthetic speech generated offline by:

- Kokoro-82M (hexgrad/Kokoro-82M, Apache-2.0), 26 of its English voices;
- Piper (rhasspy/piper, MIT) voice `en_US-libritts_r-medium`, trained by its authors on LibriTTS-R
  (Koizumi et al., 2023, openslr.org/141, CC BY 4.0);
- Piper voice `en_GB-vctk-medium`, trained by its authors on the CSTR VCTK Corpus
  (Yamagishi, Veaux, MacDonald, 2019, doi 10.7488/ds/2645, CC BY 4.0).

None of those models, voices or corpora is included here. Test material (other Piper voices, espeak-ng, the TIMIT
sample distributed with NLTK) was used to measure only; see `test/lipsync/REPORT.md`.

## dict-data.js — CMU Pronouncing Dictionary (BSD 2-Clause)

`dict-data.js` is a re-encoded subset of CMUdict (github.com/cmusphinx/cmudict, taken from the `cmudict`
PyPI package 1.1.3): one character per phone, front-coded words, entries that `g2p.js` can derive
itself removed. Built by `test/lipsync/tools/build_dict.mjs`. Its license:

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## model-data.js — acoustic model weights (original, MIT)

Two small MLPs trained from scratch for this project by `test/lipsync/tools/train.py`. The training
audio was synthesized locally with Kokoro-82M (Apache-2.0, run through kokoro-onnx, MIT); the labels
are Kokoro's own phoneme durations. Neither the audio, nor Kokoro, nor its phonemizer (espeak-ng,
GPL-3.0, used only inside the offline test/training tools) is included or needed at run time.
