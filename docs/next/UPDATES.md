# Taking upstream updates

Dreepy takes code from three projects, each at a pinned commit. One command looks after all three:

| Name | What | Pin | Used by |
|---|---|---|---|
| `hummingbird` | [Hummingbird](https://github.com/hummingbird-player/hummingbird), the desktop player we patch | `desktop/upstream.env` | desktop |
| `openjoc` | [OpenJOC](https://github.com/chyinan/OpenJOC), the Atmos decoder | `rev` in `core/Cargo.toml` | desktop, Android |
| `usb` | [BitPerfect-Android-DAC](https://github.com/AnnChongS/BitPerfect-Android-DAC), the USB DAC code | `android/tools/usb-upstream.env` | Android |

```sh
desktop/upstreams.sh                          # which has a newer version; changes nothing
desktop/upstreams.sh update <name> [ref]      # move one pin, build, test
desktop/upstreams.sh verify <name>            # build and test at the pin as it is
```

`ref` is a commit, tag or branch of the upstream; without it, its default branch. Exit codes: 0 fine, 10 the check found
something newer, 1 something failed, 2 wrong usage. The check needs only git.

## Steps

1. `desktop/upstreams.sh` and read what moved (the upstream's own changelog too).
2. `desktop/upstreams.sh update <name>`, one upstream at a time.
3. On success: look at `git diff`, try the app, commit the files the command names.

`update` runs:

| Name | Steps |
|---|---|
| `hummingbird` | `desktop/update.sh` (all patches, 3-way if needed), desktop build, desktop tests |
| `openjoc` | the new `rev` and `core/Cargo.lock`, core build and tests, desktop build and tests, Android build and unit tests if there is an SDK (it says so if not) |
| `usb` | `android/tools/sync-usb-upstream.sh --update`, `assembleRelease`, `testDebugUnitTest` |

It needs what the builds need: the latest stable Rust with Hummingbird's build dependencies (`desktop/README.md`), and for
Android `ANDROID_HOME` (`android/tools/setup-sdk.sh`, with `MAVEN_MIRROR=1` where Maven Central rate limits). `usb` does not
start without the SDK. A first build takes several GB of disk and many minutes.

## When a step fails

The output names the upstream and the step, shows the telling lines and the path of the full log, and **the pin is put back**
as it was before the command (also after Ctrl-C). To keep the new pin and work on it, add `--keep`; the command then prints how
to put the old one back. After fixing, `desktop/upstreams.sh verify <name>`.

- **A test that waits with a time limit fails**, for example Android's `StreamTest` on a busy machine: run the same command
  again before looking further.
- **A Hummingbird patch does not apply.** `update.sh` names the patch, its files and the line, and changes nothing (also with
  `--keep`). Remake the patch on the new commit, then run the update again:

  ```sh
  cd desktop/.upstream
  git checkout -f <new commit> && git clean -fd -e target
  rm -f .git/dreepy-stamp                            # so that build.sh sets the tree up again
  git apply --index ../patches/01-startup.patch      # every patch before the failing one, in order
  git apply --reject ../patches/02-processing.patch  # the failing one; put the lines from the .rej files in by hand
  find . -name '*.rej' -not -path './target/*' -delete
  git diff > ../patches/02-processing.patch
  cd ../.. && desktop/upstreams.sh update hummingbird <new commit>
  ```

  Keep a patch to a hook line or two; logic goes in `desktop/src`.
- **Build or tests fail after a Hummingbird update.** Their interface changed under our code: `--keep`, then fix `desktop/src`
  (not the copy in `desktop/.upstream`).
- **OpenJOC fails.** Its API changed: `--keep`, fix `core/`. Never patch or vendor OpenJOC.
  `core/src/spatial.rs` downloads head model files from a commit named there, with fixed checksums; it need not move with the
  `rev`.
- **A file we copy from BitPerfect-Android-DAC is gone.** The sync script copies nothing and the log names the file. Decide in
  `android/tools/sync-usb-upstream.sh` what to copy instead. Never edit the copied files.

A passing run is not a listening test: nothing here plays audio or uses a USB DAC.

## The weekly check

`.github/workflows/upstreams.yml` runs the check every Monday and writes the result in the run's summary. It has read access
only and changes nothing. A newer version is a warning on a green run; the run fails only when a check could not be made.

GitHub runs a schedule **only from the default branch**, and shows **Run workflow** (Actions, Upstreams) only once the file is
there. Until the file is merged there, it runs on pushes to the working branch that touch it, the script or a pin. A scheduled
run looks at the default branch's pins. GitHub switches schedules off in a public repository after 60 days without activity.
