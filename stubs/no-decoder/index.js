// Stands in for the AC-3, E-AC-3, DTS and AMR decoders, which other decoders load only for songs in those codecs.
// Dreepy does not ship them (the first three are GPL or LGPL), so such a song cannot be measured.
export async function decoder() { throw new Error("this audio codec is not supported"); }
export default decoder;
