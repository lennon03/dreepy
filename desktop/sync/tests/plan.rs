//! The cases of `web/core/sync/plan.test.ts`, then pairing and compressed copies.

use std::collections::{BTreeMap, HashMap};

use dreepy_sync::{paths::*, plan::*};
use serde_json::json;

const C: Side = Side::Computer;
const P: Side = Side::Phone;

fn options() -> Options {
    Options {
        main: C,
        compress: false,
    }
}

thread_local!(static CLOCK: std::cell::Cell<u64> = const { std::cell::Cell::new(1000) });
fn tick() -> u64 {
    CLOCK.with(|c| {
        c.set(c.get() + 1);
        c.get()
    })
}

/// A file is "path" and "content": its size is the content's length.
fn file(path: &str, content: &str) -> SyncFile {
    let mut f = SyncFile::new(path, content.len() as u64, tick());
    f.print = Some(content.to_string());
    f
}

fn make(files: &[(&str, &str)]) -> Manifest {
    Manifest {
        device: "d".into(),
        folder: "Music".into(),
        writable: true,
        files: files.iter().map(|(p, c)| file(p, c)).collect(),
        ..Default::default()
    }
}

fn list(name: &str, songs: &[&str]) -> SyncList {
    SyncList {
        name: name.into(),
        songs: songs.iter().map(|s| s.to_string()).collect(),
    }
}

fn strings(s: &[&str]) -> Vec<String> {
    s.iter().map(|x| x.to_string()).collect()
}

fn content(m: &Manifest) -> BTreeMap<String, String> {
    m.files
        .iter()
        .map(|f| (f.path.clone(), f.print.clone().unwrap()))
        .collect()
}

fn by_name(m: &Manifest) -> BTreeMap<String, Vec<String>> {
    m.playlists
        .iter()
        .map(|p| (p.name.clone(), p.songs.clone()))
        .collect()
}

fn plain_plan(computer: &Manifest, phone: &Manifest, memory: &Memory) -> Plan {
    plan(
        computer.clone(),
        phone.clone(),
        memory,
        options(),
        Vec::new(),
    )
}

fn answer(p: &Plan) -> Actions {
    resolve(p, &HashMap::new())
}

fn choose(p: &Plan, id: &str, choice: Choice) -> Actions {
    resolve(p, &HashMap::from([(id.to_string(), choice)]))
}

/// Does what the two devices would, on the manifests.
fn run(
    computer: &Manifest,
    phone: &Manifest,
    a: &Actions,
    memory: &mut Memory,
) -> (Manifest, Manifest) {
    let mut m = [computer.clone(), phone.clone()];
    let before = [computer, phone];
    for t in &a.transfers {
        let to = t.from.other() as usize;
        let src = before[t.from as usize]
            .files
            .iter()
            .find(|f| f.real == t.path)
            .unwrap();
        let at = m[to].files.iter().position(|f| key(&f.path) == key(&t.to));
        assert!(at.is_none() || t.replace, "overwrote {}", t.to);
        let mut new = src.clone();
        new.path = t.to.clone();
        new.real = t.to.clone();
        new.mtime = tick();
        match at {
            Some(i) => m[to].files[i] = new,
            None => m[to].files.push(new),
        }
    }
    for side in Side::BOTH {
        let m = &mut m[side as usize];
        let paths: Vec<String> = m.files.iter().map(|f| f.path.clone()).collect();
        let id = |p: &str| paths.iter().position(|x| x == p).map(|i| i as i64);
        for op in a.lists(side) {
            if op.name() == LIKES {
                m.likes.extend(op.songs().iter().cloned());
                continue;
            }
            let found = m.playlists.iter().position(|x| x.name == op.name());
            let at = match (op, found) {
                (ListOp::Create { .. }, Some(_)) => panic!("twice {}", op.name()),
                (_, Some(i)) => i,
                (_, None) => {
                    m.playlists.push(list(op.name(), &[]));
                    m.playlists.len() - 1
                }
            };
            let ids: Vec<i64> = m.playlists[at]
                .songs
                .iter()
                .map(|p| id(p).unwrap())
                .collect();
            m.playlists[at].songs = apply_op(&ids, op, |i| paths.get(i as usize).cloned(), id)
                .into_iter()
                .map(|i| paths[i as usize].clone())
                .collect();
        }
    }
    memory.left.extend(a.left.clone());
    let [a, b] = m;
    (a, b)
}

/// A second run must find nothing.
fn settled(m: &(Manifest, Manifest), memory: &mut Memory) {
    remember_same(&m.0, &m.1, memory);
    let p = plain_plan(&m.0, &m.1, memory);
    let a = answer(&p);
    assert!(p.copy.is_empty(), "copy {:?}", p.copy);
    assert!(p.conflicts.is_empty(), "conflicts {:?}", p.conflicts);
    assert!(a.computer_lists.is_empty(), "{:?}", a.computer_lists);
    assert!(a.phone_lists.is_empty(), "{:?}", a.phone_lists);
    assert!(a.transfers.is_empty(), "{:?}", a.transfers);
}

// ---------- paths ----------

#[test]
fn what_may_be_written() {
    for p in ["a.mp3", "A/B c/01 - x (1).flac", "Sigur Rós/( )/x.ogg"] {
        assert!(safe_path(p), "{p}");
    }
    let long = format!("{}.mp3", "x".repeat(250));
    for p in [
        "",
        "/a.mp3",
        "../a.mp3",
        "a/../b.mp3",
        "a/./b.mp3",
        "a//b.mp3",
        "a\\b.mp3",
        "c:/a.mp3",
        "a?.mp3",
        "a\u{0}.mp3",
        "x/.hidden.mp3",
        ".dreepy-1.part",
        "a /b.mp3",
        "con.mp3",
        long.as_str(),
    ] {
        assert!(!safe_path(p), "{p}");
    }
}

#[test]
fn kinds() {
    let got: Vec<Option<Kind>> = [
        "a.FLAC",
        "a.lrc",
        "x/Cover.jpg",
        "x/cover (web).png",
        "x/holiday.jpg",
        "run.exe",
    ]
    .iter()
    .map(|p| kind_of(p))
    .collect();
    use Kind::*;
    assert_eq!(
        got,
        [
            Some(Song),
            Some(Lyrics),
            Some(Cover),
            Some(Cover),
            None,
            None
        ]
    );
}

#[test]
fn families_and_copy_names() {
    assert_eq!(family("A/Song (phone 2).flac"), family("a/song.FLAC"));
    assert_ne!(family("a/song.mp3"), family("a/song.flac"));
    assert_eq!(
        copy_name("a/song (web).flac", "phone", |k| k == "a/song (phone).flac"),
        "a/song (phone 2).flac"
    );
    assert_eq!(bare("x (live)"), "x (live)");
    assert_eq!(bare("x (Web 12)"), "x");
}

#[test]
fn a_manifest_from_the_other_side_is_cleaned() {
    let (m, rejected) = clean_manifest(&json!({
        "writable": true,
        "files": [{"path": "../x.mp3", "size": 1}, {"path": "a.apk", "size": 1}, {"path": "a.mp3", "size": 2, "mtime": 1}, {"path": "A.mp3", "size": 3}],
        "likes": ["/etc/x", "a.mp3"],
        "playlists": [{"name": "p", "songs": ["..", "a.mp3"]}, {"name": " "}],
    }));
    assert_eq!(
        m.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(),
        ["a.mp3"]
    );
    assert_eq!(rejected, ["../x.mp3", "a.apk"]);
    assert_eq!(m.likes, ["a.mp3"]);
    assert_eq!(m.playlists, [list("p", &["a.mp3"])]);
}

// ---------- files ----------

#[test]
fn new_files_go_both_ways_then_nothing_is_left_to_do() {
    let computer = make(&[("a/1.flac", "one"), ("a/1.lrc", "words"), ("s.mp3", "same")]);
    let phone = make(&[
        ("b/2.flac", "two!"),
        ("b/cover.jpg", "pic"),
        ("s.mp3", "same"),
    ]);
    let mut memory = Memory::default();
    let p = plain_plan(&computer, &phone, &memory);
    assert!(p.conflicts.is_empty());
    let m = run(&computer, &phone, &answer(&p), &mut memory);
    assert_eq!(content(&m.0), content(&m.1));
    settled(&m, &mut memory);
}

#[test]
fn only_equal_sizes_are_read_and_not_again_once_found_equal() {
    let computer = make(&[("s.mp3", "same"), ("t.mp3", "longer one")]);
    let phone = make(&[("s.mp3", "same"), ("t.mp3", "short")]);
    let mut memory = Memory::default();
    assert_eq!(
        need_prints(&computer, &phone, &memory),
        (strings(&["s.mp3"]), strings(&["s.mp3"]))
    );
    remember_same(&computer, &phone, &mut memory);
    assert_eq!(need_prints(&computer, &phone, &memory), (vec![], vec![]));
    let ids: Vec<String> = plain_plan(&computer, &phone, &memory)
        .conflicts
        .iter()
        .map(|c| c.id().to_string())
        .collect();
    assert_eq!(ids, ["t.mp3"]);
}

fn clash() -> (Manifest, Manifest, Memory) {
    (
        make(&[("a/Song.flac", "from the web")]),
        make(&[("a/song.flac", "phone's")]),
        Memory::default(),
    )
}

#[test]
fn keep_both_is_the_default_replaces_nothing_and_settles() {
    let (computer, phone, mut memory) = clash();
    let p = plain_plan(&computer, &phone, &memory);
    assert_eq!(p.conflicts.len(), 1);
    let a = answer(&p);
    assert!(a.transfers.iter().all(|t| !t.replace));
    let m = run(&computer, &phone, &a, &mut memory);
    assert_eq!(
        content(&m.0),
        BTreeMap::from([
            ("a/Song.flac".into(), "from the web".into()),
            ("a/song (phone).flac".into(), "phone's".into())
        ])
    );
    assert_eq!(
        content(&m.1),
        BTreeMap::from([
            ("a/song.flac".into(), "phone's".into()),
            ("a/Song (web).flac".into(), "from the web".into())
        ])
    );
    settled(&m, &mut Memory::default()); // without any memory
}

#[test]
fn keep_both_interrupted_half_way_only_does_the_rest() {
    let (computer, phone, mut memory) = clash();
    let a = answer(&plain_plan(&computer, &phone, &memory));
    let half = Actions {
        transfers: a.transfers[..1].to_vec(),
        ..a.clone()
    };
    let m = run(&computer, &phone, &half, &mut memory);
    let rest = answer(&plain_plan(&m.0, &m.1, &memory)).transfers;
    assert_eq!(rest.len(), 1);
    assert_eq!(
        (rest[0].from, &rest[0].path, &rest[0].to),
        (
            a.transfers[1].from,
            &a.transfers[1].path,
            &a.transfers[1].to
        )
    );
    let second = answer(&plain_plan(&m.0, &m.1, &memory));
    let done = run(&m.0, &m.1, &second, &mut memory);
    settled(&done, &mut memory);
}

#[test]
fn use_one_sides_replaces_only_the_other() {
    for side in Side::BOTH {
        let (computer, phone, mut memory) = clash();
        let a = choose(
            &plain_plan(&computer, &phone, &memory),
            "a/song.flac",
            Choice::of(side),
        );
        let [t] = &a.transfers[..] else {
            panic!("{:?}", a.transfers)
        };
        let (path, to, size) = match side {
            Side::Computer => ("a/Song.flac", "a/song.flac", 12),
            Side::Phone => ("a/song.flac", "a/Song.flac", 7),
        };
        assert_eq!(
            (t.from, t.path.as_str(), t.to.as_str(), t.size, t.replace),
            (side, path, to, size, true)
        );
        let m = run(&computer, &phone, &a, &mut memory);
        assert_eq!(
            content(&m.0).into_values().collect::<Vec<_>>(),
            content(&m.1).into_values().collect::<Vec<_>>()
        );
        settled(&m, &mut memory);
    }
}

#[test]
fn skip_is_not_asked_again_until_a_file_changes() {
    let (computer, phone, mut memory) = clash();
    let a = choose(
        &plain_plan(&computer, &phone, &memory),
        "a/song.flac",
        Choice::Skip,
    );
    assert!(a.transfers.is_empty());
    let mut m = run(&computer, &phone, &a, &mut memory);
    let p = plain_plan(&m.0, &m.1, &memory);
    assert_eq!((p.conflicts.len(), p.left), (0, 1));
    m.1.files[0].mtime += 1;
    assert_eq!(plain_plan(&m.0, &m.1, &memory).conflicts.len(), 1);
}

#[test]
fn a_phone_that_may_not_be_written_only_gives() {
    let computer = make(&[("w.mp3", "w"), ("c.mp3", "web side")]);
    let mut phone = make(&[("p.mp3", "pp"), ("c.mp3", "phone")]);
    phone.writable = false;
    let a = choose(
        &plain_plan(&computer, &phone, &Memory::default()),
        "c.mp3",
        Choice::Computer,
    );
    assert_eq!(a.transfers.iter().map(|t| t.from).collect::<Vec<_>>(), [P]);
}

#[test]
fn empty_files_do_not_count() {
    let p = plain_plan(
        &make(&[("a.mp3", "")]),
        &make(&[("a.mp3", "song")]),
        &Memory::default(),
    );
    assert!(p.conflicts.is_empty());
    let a = answer(&p);
    assert_eq!(a.transfers.len(), 1);
    assert_eq!(
        (
            a.transfers[0].from,
            a.transfers[0].size,
            a.transfers[0].replace
        ),
        (P, 4, false)
    );
}

// ---------- playlists and likes ----------

const FILES: [(&str, &str); 3] = [("1.mp3", "1"), ("2.mp3", "22"), ("3.mp3", "333")];

fn with_lists(lists: Vec<SyncList>) -> Manifest {
    Manifest {
        playlists: lists,
        ..make(&FILES)
    }
}

fn drive(songs: &[&str]) -> Manifest {
    with_lists(vec![list("Drive", songs)])
}

fn list_clash() -> (Manifest, Manifest, Memory) {
    (
        drive(&["1.mp3", "2.mp3"]),
        drive(&["3.mp3", "1.mp3"]),
        Memory::default(),
    )
}

#[test]
fn a_playlist_only_one_side_has_is_made_on_the_other() {
    let computer = Manifest {
        playlists: vec![list("A", &["1.mp3"])],
        ..make(&[("1.mp3", "1")])
    };
    let phone = Manifest {
        playlists: vec![list("B", &["2.mp3"])],
        ..make(&[("2.mp3", "22")])
    };
    let mut memory = Memory::default();
    let a = answer(&plain_plan(&computer, &phone, &memory));
    let m = run(&computer, &phone, &a, &mut memory);
    assert_eq!(by_name(&m.0), by_name(&m.1));
    settled(&m, &mut memory);
}

#[test]
fn combine_appends_removes_and_reorders_nothing_and_settles() {
    let (computer, phone, mut memory) = list_clash();
    let p = plain_plan(&computer, &phone, &memory);
    assert!(matches!(&p.conflicts[..], [Conflict::List { .. }]));
    let m = run(&computer, &phone, &answer(&p), &mut memory);
    assert_eq!(
        by_name(&m.0)["Drive"],
        strings(&["1.mp3", "2.mp3", "3.mp3"])
    );
    assert_eq!(
        by_name(&m.1)["Drive"],
        strings(&["3.mp3", "1.mp3", "2.mp3"])
    );
    settled(&m, &mut memory);
}

#[test]
fn keep_both_lists_settles_without_memory() {
    let (computer, phone, mut memory) = list_clash();
    let p = plain_plan(&computer, &phone, &memory);
    let id = p.conflicts[0].id().to_string();
    let m = run(
        &computer,
        &phone,
        &choose(&p, &id, Choice::Both),
        &mut memory,
    );
    assert_eq!(
        by_name(&m.0).keys().collect::<Vec<_>>(),
        ["Drive", "Drive (phone)"]
    );
    assert_eq!(
        by_name(&m.1).keys().collect::<Vec<_>>(),
        ["Drive", "Drive (web)"]
    );
    settled(&m, &mut Memory::default());
}

#[test]
fn use_one_sides_list_keeps_songs_the_other_side_cannot_have() {
    let computer = drive(&["1.mp3", "single.mp3"]);
    let phone = drive(&["2.mp3"]);
    let p = plain_plan(&computer, &phone, &Memory::default());
    let id = p.conflicts[0].id().to_string();
    let a = choose(&p, &id, Choice::Phone);
    let paths = ["1.mp3", "2.mp3", "single.mp3"];
    let got = apply_op(
        &[0, 2],
        &a.computer_lists[0],
        |i| (i != 2).then(|| paths[i as usize].to_string()),
        |p| paths.iter().position(|x| *x == p).map(|i| i as i64),
    );
    assert_eq!(got, [1, 2]);
}

#[test]
fn likes_gather() {
    let mut computer = make(&FILES);
    computer.likes = strings(&["1.mp3"]);
    let mut phone = make(&FILES);
    phone.likes = strings(&["2.mp3", "1.mp3"]);
    let mut memory = Memory::default();
    let a = answer(&plain_plan(&computer, &phone, &memory));
    assert_eq!(
        a.computer_lists,
        [ListOp::Add {
            name: LIKES.into(),
            songs: strings(&["2.mp3"])
        }]
    );
    assert!(a.phone_lists.is_empty());
    let m = run(&computer, &phone, &a, &mut memory);
    settled(&m, &mut memory);
}

#[test]
fn after_keep_both_of_a_song_playlists_and_likes_follow_and_nothing_is_asked_again() {
    let mut computer = make(&[("x.mp3", "web")]);
    computer.playlists = vec![list("A", &["x.mp3"])];
    computer.likes = strings(&["x.mp3"]);
    let mut phone = make(&[("x.mp3", "phone")]);
    phone.playlists = vec![list("A", &["x.mp3"])];
    let mut memory = Memory::default();
    let a = answer(&plain_plan(&computer, &phone, &memory));
    let m = run(&computer, &phone, &a, &mut memory);
    assert_eq!(m.1.likes, strings(&["x.mp3"]));
    settled(&m, &mut memory);
}

// ---------- compressed copies ----------

fn long(path: &str, content: &str, sec: f64) -> SyncFile {
    let mut f = file(path, content);
    f.sec = Some(sec);
    f
}

fn of(files: Vec<SyncFile>) -> Manifest {
    Manifest { files, ..make(&[]) }
}

fn paired_plan(mut computer: Manifest, mut phone: Manifest, memory: &Memory, main: Side) -> Plan {
    pair(&mut computer, &mut phone, memory);
    plan(
        computer,
        phone,
        memory,
        Options {
            main,
            compress: true,
        },
        Vec::new(),
    )
}

fn assert_nothing(p: &Plan) {
    let a = answer(p);
    assert!(a.transfers.is_empty(), "{:?}", a.transfers);
    assert!(p.conflicts.is_empty(), "{:?}", p.conflicts);
    assert!(a.computer_lists.is_empty(), "{:?}", a.computer_lists);
    assert!(a.phone_lists.is_empty(), "{:?}", a.phone_lists);
}

#[test]
fn only_the_other_side_gets_opus_and_only_of_lossless_songs() {
    let mut atmos = file("atmos.m4a", "atmos!!");
    atmos.plain = true;
    let computer = of(vec![
        file("a.flac", "flac"),
        file("b.mp3", "mp3"),
        file("c.wav", "wave1"),
        atmos,
        file("a.lrc", "la"),
    ]);
    let phone = of(vec![file("p.flac", "phones")]);
    let a = answer(&paired_plan(computer, phone, &Memory::default(), C));
    let mut opus: Vec<(&str, Option<&str>)> = a
        .transfers
        .iter()
        .map(|t| (t.path.as_str(), t.opus.as_deref()))
        .collect();
    opus.sort();
    assert_eq!(
        opus,
        [
            ("a.flac", Some("a.opus")),
            ("a.lrc", None),
            ("atmos.m4a", None),
            ("b.mp3", None),
            ("c.wav", Some("c.opus")),
            // only on the other side: to the main library as it is
            ("p.flac", None),
        ]
    );
    // with the phone as the main library it is the other way round
    let computer = of(vec![file("a.flac", "flac")]);
    let phone = of(vec![file("p.flac", "phones")]);
    let a = answer(&paired_plan(computer, phone, &Memory::default(), P));
    let got: Vec<_> = a
        .transfers
        .iter()
        .map(|t| (t.from, t.opus.clone()))
        .collect();
    assert!(
        got.contains(&(C, None)) && got.contains(&(P, Some("p.opus".into()))),
        "{got:?}"
    );
}

#[test]
fn a_song_and_its_copy_are_one_song_also_in_lists() {
    for main in Side::BOTH {
        let mut original = of(vec![long("A/x.flac", "0123456789", 200.0)]);
        original.playlists = vec![list("P", &["A/x.flac"])];
        original.likes = strings(&["A/x.flac"]);
        let mut copy = of(vec![long("A/x.opus", "012", 201.0)]);
        copy.playlists = vec![list("P", &["A/x.opus"])];
        copy.likes = strings(&["A/x.opus"]);
        let (computer, phone) = match main {
            Side::Computer => (original, copy),
            Side::Phone => (copy, original),
        };
        assert_nothing(&paired_plan(computer, phone, &Memory::default(), main));
    }
}

#[test]
fn lengths_apart_or_unknown_are_two_songs() {
    for sec in [Some(203.0), None] {
        let computer = of(vec![long("x.flac", "0123456789", 200.0)]);
        let mut other = file("x.opus", "012");
        other.sec = sec;
        let p = paired_plan(computer, of(vec![other]), &Memory::default(), C);
        assert_eq!(answer(&p).transfers.len(), 2);
    }
}

#[test]
fn what_was_made_is_known_without_lengths_and_never_goes_back() {
    let mut memory = Memory::default();
    memory.made.insert(
        Memory::made_key(P, "x.opus"),
        Made {
            size: 3,
            of: "x.flac".into(),
        },
    );
    let computer = of(vec![file("x.flac", "0123456789")]);
    let phone = of(vec![file("x.opus", "012")]);
    assert_nothing(&paired_plan(computer, phone.clone(), &memory, C));
    // the original is gone from the main library: the copy does not bring it back, and no list asks about it
    let mut phone = phone;
    phone.playlists = vec![list("P", &["x.opus"])];
    let mut computer = of(vec![]);
    computer.playlists = vec![list("P", &[])];
    assert_nothing(&paired_plan(computer, phone, &memory, C));
}

#[test]
fn a_flagged_copy_on_the_computer_is_not_given_to_a_phone_that_is_main() {
    let mut copy = long("y.opus", "012", 100.0);
    copy.copy = true;
    let p = paired_plan(of(vec![copy]), of(vec![]), &Memory::default(), P);
    assert_nothing(&p);
}

#[test]
fn keep_both_with_a_copy_settles() {
    // x differs on both sides; the main one goes over as "x (web).opus", the other comes as "x (phone).flac"
    let computer = of(vec![long("x.flac", "0123456789", 100.0)]);
    let phone = of(vec![long("x.flac", "abcdefg", 100.0)]);
    let p = paired_plan(computer, phone, &Memory::default(), C);
    let a = answer(&p);
    let opus: Vec<_> = a.transfers.iter().filter_map(|t| t.opus.clone()).collect();
    assert_eq!(opus, ["x (web).opus"]);
    let computer = of(vec![
        long("x.flac", "0123456789", 100.0),
        long("x (phone).flac", "abcdefg", 100.0),
    ]);
    let phone = of(vec![
        long("x.flac", "abcdefg", 100.0),
        long("x (web).opus", "012", 100.0),
    ]);
    // with and without memory
    assert_nothing(&paired_plan(
        computer.clone(),
        phone.clone(),
        &Memory::default(),
        C,
    ));
    let mut memory = Memory::default();
    memory.made.insert(
        Memory::made_key(P, "x (web).opus"),
        Made {
            size: 3,
            of: "x.flac".into(),
        },
    );
    assert_nothing(&paired_plan(computer, phone, &memory, C));
}

#[test]
fn set_ops_name_the_families_where_they_are() {
    let mut computer = of(vec![
        long("1.flac", "0123456789", 10.0),
        long("2.flac", "0123456789x", 20.0),
    ]);
    computer.playlists = vec![list("D", &["1.flac"])];
    let mut phone = of(vec![
        long("1.opus", "012", 10.0),
        long("2.opus", "0123", 20.0),
    ]);
    phone.playlists = vec![list("D", &["2.opus"])];
    let p = paired_plan(computer, phone, &Memory::default(), C);
    let id = p.conflicts[0].id().to_string();
    let a = choose(&p, &id, Choice::Computer);
    let ListOp::Set { songs, over, .. } = a.phone_lists[0].real(&p.table(P)) else {
        panic!("{:?}", a.phone_lists)
    };
    assert_eq!(songs, ["1.opus"]);
    let mut over = over;
    over.sort();
    assert_eq!(over, ["1.opus", "2.opus"]);
}
