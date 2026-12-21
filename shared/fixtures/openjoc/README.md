# OpenJOC test fixtures

`joc.ec3` (8 access units) and `joc.lifecycle.ec3` (128 access units) are copied unchanged from
`crates/openjoc-wasm/testdata/` in OpenJOC (https://github.com/openjoc, Apache-2.0). They are raw E-AC-3 JOC
streams (frames back to back) used by `shared/openjoc.test.ts` and `scripts/openjoc-bench.ts`.

`joc.m4a` is `joc.ec3` copied into an MP4 without re-encoding (`ffmpeg -f eac3 -i joc.ec3 -c copy -f mp4 joc.m4a`), for the decode-mp4 path.

`joc.frag.mp4` is the same stream as a fragmented MP4 (moof/trun, for shared/spatial/units.ts): `ffmpeg -i joc.ec3 -c copy -f mp4 -movflags frag_keyframe+empty_moov+delay_moov joc.frag.mp4`.
