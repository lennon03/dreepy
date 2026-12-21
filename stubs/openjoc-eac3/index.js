// Stands in for @audio/decode-eac3 (package.json overrides): the MP4 and WebM decoders load it for E-AC-3 tracks.
// The decoder is OpenJOC's (Apache-2.0, see THIRD_PARTY.md), set up by the app with configureOpenJoc() in shared/openjoc.ts.
// This file only asks the app's hook, so no OpenJOC code is loaded for songs in other codecs.
export async function decoder() {
  const hook = globalThis[Symbol.for("dreepy.openjoc")];
  if (!hook) throw new Error("E-AC-3 needs OpenJOC, which is not set up (configureOpenJoc was not called)");
  return hook.make();
}
export default decoder;
