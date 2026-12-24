#!/bin/sh
# Writes the Kotlin bindings of the core to $1 (default: core/target/kotlin). The bindings are read from a host build of the library.
set -eu
cd "$(dirname "$0")"
out=${1:-target/kotlin}
cargo build --release --features bindgen
case "$(uname -s)" in
  Darwin) lib=libdreepy_core.dylib ;;
  MINGW* | MSYS* | CYGWIN*) lib=dreepy_core.dll ;;
  *) lib=libdreepy_core.so ;;
esac
cargo run --release --features bindgen --bin uniffi-bindgen -- generate --library "target/release/$lib" --language kotlin --no-format --out-dir "$out"
