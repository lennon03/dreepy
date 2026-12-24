//! A sync with the phone's real server (`SyncServer.java`, run by `android/sync-harness/Harness.java`) over temporary
//! folders. The phone's library (the manifest, fingerprints and playlists, `PhoneApp.kt`) is played here. Needs a JDK:
//! without `javac` these tests do nothing.

use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, OnceLock, atomic::AtomicBool},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use dreepy_sync::{
    client::{Client, SyncError, Trouble, parse_address},
    files::{fingerprint, list_files},
    paths::{Kind, key, kind_of},
    plan::{Choice, Conflict, ListOp, Options, Side, SyncList, apply_op},
    probe,
    run::{Outcome, Session, Setup, compare},
};
use lofty::{file::AudioFile, ogg::OpusFile};
use serde_json::{Value, json};

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn data(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("testdata")
        .join(name)
}

fn atmos() -> PathBuf {
    repo().join("desktop/src/testdata/joc.m4a")
}

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("dreepy-e2e-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn harness() -> Option<&'static Path> {
    static CLASSES: OnceLock<Option<PathBuf>> = OnceLock::new();
    CLASSES
        .get_or_init(|| {
            let out = scratch("classes");
            let status = Command::new("javac")
                .args(["-encoding", "utf8", "-d"])
                .arg(&out)
                .arg(
                    repo().join("android/app/src/main/java/app/dreepy/player/sync/SyncServer.java"),
                )
                .arg(repo().join("android/sync-harness/Harness.java"))
                .status();
            match status {
                Ok(s) => {
                    assert!(s.success(), "the harness does not compile");
                    Some(out)
                }
                Err(_) => {
                    eprintln!("no javac: the sync with the real server is not tested");
                    None
                }
            }
        })
        .as_deref()
}

/// The playlists of one end; Liked Songs is "Liked Songs".
type Lists = Vec<SyncList>;

fn apply(folder: &Path, lists: &mut Lists, ops: &[ListOp]) {
    let paths: Vec<String> = list_files(folder)
        .unwrap()
        .0
        .into_iter()
        .map(|f| f.path)
        .collect();
    let id = |p: &str| {
        paths
            .iter()
            .position(|x| key(x) == key(p))
            .map(|i| i as i64)
    };
    for op in ops {
        let found = lists.iter().position(|l| key(&l.name) == key(op.name()));
        if found.is_some() && matches!(op, ListOp::Create { .. }) {
            continue;
        }
        let at = found.unwrap_or_else(|| {
            lists.push(SyncList {
                name: op.name().into(),
                songs: vec![],
            });
            lists.len() - 1
        });
        let ids: Vec<i64> = lists[at].songs.iter().filter_map(|p| id(p)).collect();
        lists[at].songs = apply_op(&ids, op, |i| paths.get(i as usize).cloned(), id)
            .into_iter()
            .map(|i| paths[i as usize].clone())
            .collect();
    }
}

struct Phone {
    child: Child,
    address: String,
    code: Arc<Mutex<String>>,
    lists: Arc<Mutex<Lists>>,
}

impl Drop for Phone {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// What `PhoneApp.kt` answers.
fn phone_app(folder: &Path, lists: &Mutex<Lists>, name: &str, body: &Value) -> Value {
    match name {
        "manifest" => {
            let files: Vec<Value> = list_files(folder)
                .unwrap()
                .0
                .iter()
                .map(|f| {
                    let mut o = json!({"path": f.path, "size": f.size, "mtime": f.mtime});
                    if kind_of(&f.path) == Some(Kind::Song)
                        && let Some(sec) = probe::facts(&f.file, &f.path).sec
                    {
                        o["sec"] = json!(sec.round() as u64);
                    }
                    o
                })
                .collect();
            let lists = lists.lock().unwrap();
            let playlists: Vec<Value> = lists
                .iter()
                .filter(|l| l.name != "Liked Songs")
                .map(|l| json!({"name": l.name, "songs": l.songs}))
                .collect();
            let likes: Vec<&String> = lists
                .iter()
                .filter(|l| l.name == "Liked Songs")
                .flat_map(|l| &l.songs)
                .collect();
            json!({"device": "testphone", "folder": "Music", "writable": true, "files": files, "playlists": playlists, "likes": likes})
        }
        "prints" => {
            let mut out = serde_json::Map::new();
            for p in body["paths"].as_array().unwrap() {
                let p = p.as_str().unwrap();
                out.insert(p.into(), json!(fingerprint(&folder.join(p)).unwrap()));
            }
            json!({"prints": out})
        }
        "apply" => {
            let ops: Vec<ListOp> = serde_json::from_value(body["ops"].clone()).unwrap();
            apply(folder, &mut lists.lock().unwrap(), &ops);
            json!({})
        }
        _ => unreachable!(),
    }
}

fn start_phone(folder: &Path, readonly: bool) -> Option<Phone> {
    let classes = harness()?;
    let mut command = Command::new("java");
    command
        .args(["-cp"])
        .arg(classes)
        .arg("Harness")
        .arg(folder);
    if readonly {
        command.arg("--readonly");
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut out = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut stdin = child.stdin.take().unwrap();
    let code = Arc::new(Mutex::new(String::new()));
    let lists = Arc::new(Mutex::new(Lists::new()));
    let port = loop {
        let line = out.next().unwrap().unwrap();
        if let Some(c) = line.strip_prefix("CODE ") {
            *code.lock().unwrap() = c.into();
        } else if let Some(p) = line.strip_prefix("PORT ") {
            break p.to_string();
        }
    };
    let (dir, shared, codes) = (folder.to_path_buf(), lists.clone(), code.clone());
    std::thread::spawn(move || {
        for line in out.map_while(Result::ok) {
            if let Some(c) = line.strip_prefix("CODE ") {
                *codes.lock().unwrap() = c.into();
                continue;
            }
            let Some(request) = line.strip_prefix("REQ ") else {
                continue;
            };
            let mut parts = request.split(' ');
            let (id, name) = (parts.next().unwrap(), parts.next().unwrap());
            let body = STANDARD.decode(parts.next().unwrap_or("")).unwrap();
            let body: Value = serde_json::from_slice(&body).unwrap();
            let answer = phone_app(&dir, &shared, name, &body).to_string();
            writeln!(stdin, "RES {id} {}", STANDARD.encode(answer)).unwrap();
            stdin.flush().unwrap();
        }
    });
    Some(Phone {
        child,
        address: format!("127.0.0.1:{port}"),
        code,
        lists,
    })
}

struct Computer {
    root: PathBuf,
    folder: PathBuf,
    lists: Lists,
    main: Side,
    compress: bool,
}

impl Computer {
    fn new(root: &Path, main: Side) -> Self {
        let folder = root.join("computer");
        fs::create_dir_all(&folder).unwrap();
        Computer {
            root: root.into(),
            folder,
            lists: Lists::new(),
            main,
            compress: true,
        }
    }

    fn setup(&self, phone: &Phone) -> Setup {
        Setup {
            address: phone.address.clone(),
            code: phone.code.lock().unwrap().clone(),
            folder: self.folder.clone(),
            options: Options {
                main: self.main,
                compress: self.compress,
            },
            kbps: 320,
            memory_file: self.root.join("data/sync-memory.json"),
            playlists: self
                .lists
                .iter()
                .filter(|l| l.name != "Liked Songs")
                .cloned()
                .collect(),
            likes: self
                .lists
                .iter()
                .filter(|l| l.name == "Liked Songs")
                .flat_map(|l| l.songs.clone())
                .collect(),
        }
    }

    fn compare(&self, phone: &Phone) -> Session {
        compare(self.setup(phone), Default::default(), &mut |_| {}).unwrap()
    }

    fn sync(&mut self, phone: &Phone, choose: impl Fn(&Conflict) -> Choice) -> Outcome {
        let mut session = self.compare(phone);
        let choices: HashMap<String, Choice> = session
            .plan
            .conflicts
            .iter()
            .map(|c| (c.id().to_string(), choose(c)))
            .collect();
        let actions = dreepy_sync::plan::resolve(&session.plan, &choices);
        let outcome = session.execute(&actions, &mut |_| {});
        assert_eq!(outcome.stopped, None);
        assert!(outcome.failed.is_empty(), "{:?}", outcome.failed);
        apply(&self.folder, &mut self.lists, &outcome.computer_lists);
        session.finish(&actions, &outcome);
        outcome
    }

    /// A second look must find nothing to do.
    fn nothing_to_do(&self, phone: &Phone) {
        let session = self.compare(phone);
        let actions = dreepy_sync::plan::resolve(&session.plan, &HashMap::new());
        assert!(
            session.plan.conflicts.is_empty(),
            "{:?}",
            session.plan.conflicts
        );
        assert!(actions.transfers.is_empty(), "{:?}", actions.transfers);
        assert!(
            actions.computer_lists.is_empty(),
            "{:?}",
            actions.computer_lists
        );
        assert!(actions.phone_lists.is_empty(), "{:?}", actions.phone_lists);
    }
}

fn put(folder: &Path, path: &str, from: &Path) {
    let to = folder.join(path);
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::copy(from, to).unwrap();
}

/// Every file of a folder, temporary ones too, with its fingerprint.
fn contents(folder: &Path) -> std::collections::BTreeMap<String, String> {
    fn walk(dir: &Path, at: &str, out: &mut std::collections::BTreeMap<String, String>) {
        for e in fs::read_dir(dir).unwrap().flatten() {
            let path = format!("{at}{}", e.file_name().to_string_lossy());
            if e.path().is_dir() {
                walk(&e.path(), &format!("{path}/"), out);
            } else {
                out.insert(path, fingerprint(&e.path()).unwrap());
            }
        }
    }
    let mut out = Default::default();
    walk(folder, "", &mut out);
    out
}

fn names(folder: &Path) -> Vec<String> {
    contents(folder).into_keys().collect()
}

fn list(name: &str, songs: &[&str]) -> SyncList {
    SyncList {
        name: name.into(),
        songs: songs.iter().map(|s| s.to_string()).collect(),
    }
}

fn songs_of<'a>(lists: &'a Lists, name: &str) -> Vec<&'a str> {
    lists
        .iter()
        .find(|l| l.name == name)
        .map(|l| l.songs.iter().map(String::as_str).collect())
        .unwrap_or_default()
}

fn comments(opus: &Path) -> HashMap<String, String> {
    let file = OpusFile::read_from(&mut fs::File::open(opus).unwrap(), Default::default()).unwrap();
    file.vorbis_comments()
        .items()
        .map(|(k, v)| (k.to_uppercase(), v.to_string()))
        .collect()
}

#[test]
fn the_computer_is_main() {
    let root = scratch("main-computer");
    let phone_dir = root.join("phone");
    let mut computer = Computer::new(&root, Side::Computer);
    let c = computer.folder.clone();
    put(&c, "A/tone.flac", &data("tone.flac"));
    fs::write(c.join("A/tone.lrc"), "[00:01.00]La").unwrap();
    put(&c, "A/cover.png", &data("cover.png"));
    put(&c, "A/alac.m4a", &data("alac.m4a"));
    put(&c, "A/aac.m4a", &data("aac.m4a"));
    put(&c, "B/lossy.mp3", &data("lossy.mp3"));
    put(&c, "B/atmos.m4a", &atmos());
    put(&c, "B/surround.flac", &data("surround.flac"));
    put(&phone_dir, "P/phone.flac", &data("tone.flac"));
    put(&phone_dir, "P/own.mp3", &data("lossy.mp3"));
    let Some(phone) = start_phone(&phone_dir, false) else {
        return;
    };
    computer.lists = vec![
        list("Mix", &["A/tone.flac", "B/lossy.mp3"]),
        list("Liked Songs", &["A/tone.flac"]),
    ];
    *phone.lists.lock().unwrap() = vec![list("Road", &["P/phone.flac"])];
    let before = contents(&c);

    let session = computer.compare(&phone);
    assert!(session.plan.conflicts.is_empty());
    let out = computer.sync(&phone, |c| c.default_choice());
    // tone and alac; lossy, Atmos, 5.1, lyrics and the cover as they are
    assert_eq!((out.to_phone, out.to_computer, out.compressed), (8, 2, 2));
    assert_eq!(
        names(&phone_dir),
        [
            "A/aac.m4a",
            "A/alac.opus",
            "A/cover.png",
            "A/tone.lrc",
            "A/tone.opus",
            "B/atmos.m4a",
            "B/lossy.mp3",
            "B/surround.flac",
            "P/own.mp3",
            "P/phone.flac",
        ]
    );
    let now = contents(&c);
    for (name, print) in &before {
        assert_eq!(now.get(name), Some(print), "a main file changed: {name}");
    }
    let phone_files = contents(&phone_dir);
    for same in ["B/atmos.m4a", "B/surround.flac", "A/aac.m4a", "B/lossy.mp3"] {
        assert_eq!(phone_files[same], now[same], "{same}");
    }
    // what only the phone had came as it was
    assert_eq!(now["P/phone.flac"], phone_files["P/phone.flac"]);
    assert_eq!(songs_of(&computer.lists, "Road"), ["P/phone.flac"]);
    let lists = phone.lists.lock().unwrap().clone();
    assert_eq!(songs_of(&lists, "Mix"), ["A/tone.opus", "B/lossy.mp3"]);
    assert_eq!(songs_of(&lists, "Liked Songs"), ["A/tone.opus"]);

    // the copy: a 48 kHz Ogg Opus with what the original said about itself
    let opus = phone_dir.join("A/tone.opus");
    let tags = comments(&opus);
    assert_eq!(tags["TITLE"], "Tone");
    assert_eq!(tags["ARTIST"], "Someone");
    assert_eq!(tags["ALBUM"], "Record");
    assert_eq!(tags["LYRICS"], "[00:01.00]La la");
    assert_eq!(tags["REPLAYGAIN_TRACK_GAIN"], "-3.20 dB");
    assert_eq!(tags["REPLAYGAIN_TRACK_PEAK"], "0.250000");
    assert_eq!(
        tags["DREEPY_COPY"],
        fingerprint(&c.join("A/tone.flac")).unwrap()
    );
    assert!(tags["DREEPY_LOUDNESS_LUFS"].parse::<f64>().unwrap() < 0.0);
    assert!(tags["DREEPY_PEAK_DB"].parse::<f64>().unwrap() < 0.5);
    let file =
        OpusFile::read_from(&mut fs::File::open(&opus).unwrap(), Default::default()).unwrap();
    assert_eq!(file.properties().channels(), 2);
    let sec = file.properties().duration().as_secs_f64();
    assert!((sec - 3.0).abs() < 0.01, "{sec}");
    let pictures = lofty::ogg::OggPictureStorage::pictures(file.vorbis_comments());
    assert_eq!(pictures[0].0.data(), fs::read(data("cover.png")).unwrap());

    computer.nothing_to_do(&phone);
    // also with nothing remembered: the pairs are found by name and length
    fs::remove_file(root.join("data/sync-memory.json")).unwrap();
    computer.nothing_to_do(&phone);

    // turning compression off replaces nothing and copies nothing again
    computer.compress = false;
    computer.nothing_to_do(&phone);
    computer.compress = true;

    // the original leaves the main library: its copy does not bring it back
    fs::remove_file(c.join("A/alac.m4a")).unwrap();
    let out = computer.sync(&phone, |c| c.default_choice());
    assert_eq!((out.to_computer, out.to_phone), (0, 0));
    assert!(!c.join("A/alac.opus").exists() && !c.join("A/alac.m4a").exists());
    computer.nothing_to_do(&phone);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn the_phone_is_main() {
    let root = scratch("main-phone");
    let phone_dir = root.join("phone");
    let mut computer = Computer::new(&root, Side::Phone);
    let c = computer.folder.clone();
    put(&phone_dir, "A/tone.flac", &data("tone.flac"));
    put(&phone_dir, "A/alac.m4a", &data("alac.m4a"));
    put(&phone_dir, "A/aac.m4a", &data("aac.m4a"));
    put(&phone_dir, "A/atmos.m4a", &atmos());
    put(&c, "C/mine.flac", &data("tone.flac"));
    let Some(phone) = start_phone(&phone_dir, false) else {
        return;
    };
    *phone.lists.lock().unwrap() = vec![list("Liked Songs", &["A/tone.flac"])];
    computer.lists = vec![list("Home", &["C/mine.flac"])];
    let before = contents(&phone_dir);

    let out = computer.sync(&phone, |c| c.default_choice());
    assert_eq!((out.to_phone, out.to_computer, out.compressed), (1, 4, 2));
    assert_eq!(
        names(&c),
        [
            "A/aac.m4a",
            "A/alac.opus",
            "A/atmos.m4a",
            "A/tone.opus",
            "C/mine.flac"
        ]
    );
    let now = contents(&phone_dir);
    for (name, print) in &before {
        assert_eq!(now.get(name), Some(print), "a main file changed: {name}");
    }
    assert_eq!(now["C/mine.flac"], contents(&c)["C/mine.flac"]);
    assert_eq!(songs_of(&computer.lists, "Liked Songs"), ["A/tone.opus"]);
    assert_eq!(
        songs_of(&phone.lists.lock().unwrap(), "Home"),
        ["C/mine.flac"]
    );
    assert_eq!(
        comments(&c.join("A/tone.opus"))["DREEPY_COPY"],
        fingerprint(&phone_dir.join("A/tone.flac")).unwrap()
    );
    computer.nothing_to_do(&phone);

    // the computer's copies say what they are, so losing the memory changes nothing
    fs::remove_file(root.join("data/sync-memory.json")).unwrap();
    fs::remove_file(phone_dir.join("A/tone.flac")).unwrap();
    let out = computer.sync(&phone, |c| c.default_choice());
    assert_eq!((out.to_computer, out.to_phone), (0, 0));
    assert!(!phone_dir.join("A/tone.opus").exists());
    computer.nothing_to_do(&phone);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn an_orphaned_copy_on_the_phone_is_recognised_without_memory() {
    let root = scratch("orphan");
    let phone_dir = root.join("phone");
    fs::create_dir_all(&phone_dir).unwrap();
    let mut computer = Computer::new(&root, Side::Computer);
    let c = computer.folder.clone();
    put(&c, "Album/tone.flac", &data("tone.flac"));
    let Some(phone) = start_phone(&phone_dir, false) else {
        return;
    };
    computer.sync(&phone, |c| c.default_choice());
    assert_eq!(names(&phone_dir), ["Album/tone.opus"]);
    fs::remove_dir_all(c.join("Album")).unwrap();
    fs::remove_file(root.join("data/sync-memory.json")).unwrap();
    // it is fetched, seen to be a copy and thrown away, once
    let out = computer.sync(&phone, |c| c.default_choice());
    assert_eq!(out.to_computer, 0);
    // not even the folder it was fetched into is left
    assert_eq!(fs::read_dir(&c).unwrap().count(), 0);
    computer.nothing_to_do(&phone);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn conflicts_are_answered_and_settle() {
    let root = scratch("conflict");
    let phone_dir = root.join("phone");
    let mut computer = Computer::new(&root, Side::Computer);
    let c = computer.folder.clone();
    for (name, mine, theirs) in [
        ("both.mp3", "computer's", "phone's one"),
        ("use-phone.mp3", "c", "phone's"),
        ("use-computer.mp3", "computer", "p"),
        ("skip.mp3", "aa", "bbb"),
    ] {
        fs::write(c.join(name), mine).unwrap();
        fs::create_dir_all(&phone_dir).unwrap();
        fs::write(phone_dir.join(name), theirs).unwrap();
    }
    // a lossless song that differs: the main one's version goes over as a copy
    put(&c, "song.flac", &data("tone.flac"));
    let mut other = fs::read(data("tone.flac")).unwrap();
    other.extend([0; 3]);
    fs::write(phone_dir.join("song.flac"), other).unwrap();
    let Some(phone) = start_phone(&phone_dir, false) else {
        return;
    };
    computer.lists = vec![list("Mix", &["song.flac"])];
    *phone.lists.lock().unwrap() = vec![list("Mix", &["skip.mp3"])];

    let session = computer.compare(&phone);
    assert_eq!(session.plan.conflicts.len(), 6);
    drop(session);
    computer.sync(&phone, |conflict| match conflict.id() {
        "use-phone.mp3" => Choice::Phone,
        "use-computer.mp3" => Choice::Computer,
        "skip.mp3" => Choice::Skip,
        _ => conflict.default_choice(),
    });
    let read = |dir: &Path, name: &str| fs::read_to_string(dir.join(name)).unwrap();
    assert_eq!(read(&c, "both.mp3"), "computer's");
    assert_eq!(read(&c, "both (phone).mp3"), "phone's one");
    assert_eq!(read(&phone_dir, "both (web).mp3"), "computer's");
    assert_eq!(read(&c, "use-phone.mp3"), "phone's");
    assert_eq!(read(&phone_dir, "use-computer.mp3"), "computer");
    assert_eq!(
        (read(&c, "skip.mp3"), read(&phone_dir, "skip.mp3")),
        ("aa".into(), "bbb".into())
    );
    assert!(phone_dir.join("song (web).opus").exists());
    assert!(c.join("song (phone).flac").exists());
    computer.nothing_to_do(&phone);
    // no temporary or "(before sync)" files are left anywhere
    for name in names(&c).iter().chain(&names(&phone_dir)) {
        assert!(
            !name.contains(".dreepy-") && !name.contains("before sync"),
            "{name}"
        );
    }
    assert!(names(&root.join("data/dreepy-sync-work")).is_empty());
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_wrong_code_a_read_only_phone_and_a_cancelled_sync() {
    let root = scratch("refused");
    let phone_dir = root.join("phone");
    fs::create_dir_all(&phone_dir).unwrap();
    let mut computer = Computer::new(&root, Side::Computer);
    let c = computer.folder.clone();
    put(&c, "tone.flac", &data("tone.flac"));
    fs::write(phone_dir.join("p.mp3"), "phone").unwrap();
    let Some(phone) = start_phone(&phone_dir, true) else {
        return;
    };
    let at = parse_address(&phone.address).unwrap();
    let wrong = if *phone.code.lock().unwrap() == "000000" {
        "111111"
    } else {
        "000000"
    };
    let e = Client::new(at, wrong, Default::default())
        .hello()
        .unwrap_err();
    assert_eq!(e.trouble, Trouble::Code);

    let cancel = Arc::new(AtomicBool::new(false));
    let mut session = compare(computer.setup(&phone), cancel.clone(), &mut |_| {}).unwrap();
    let actions = dreepy_sync::plan::resolve(&session.plan, &HashMap::new());
    cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    let outcome = session.execute(&actions, &mut |_| {});
    assert_eq!(outcome.stopped.as_deref(), Some("Cancelled."));
    assert_eq!(names(&c), ["tone.flac"]);
    let e = compare(computer.setup(&phone), cancel, &mut |_| {})
        .err()
        .unwrap();
    assert_eq!(
        e.downcast_ref::<SyncError>().unwrap().trouble,
        Trouble::Cancelled
    );

    // the phone may only be read: it gives, and gets nothing
    let out = computer.sync(&phone, |c| c.default_choice());
    assert_eq!((out.to_phone, out.to_computer), (0, 1));
    computer.nothing_to_do(&phone);
    fs::remove_dir_all(&root).unwrap();
}
