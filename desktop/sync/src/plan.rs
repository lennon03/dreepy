//! What a sync does, worked out from what each side holds. Pure: no files, no network. The port of `web/core/sync/plan.ts`,
//! with compressed copies on top: one side is the main library, and the other may hold Opus copies of its lossless songs.
//!
//! Nothing is replaced or removed unless a conflict was answered so; a second run with no changes finds nothing to do,
//! also after "keep both", because a version counts as there when any file of its family holds it.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::paths::{
    self, Kind, LOSSLESS_EXTENSIONS, copy_list_name, copy_name, extension, family, key, kind_of,
    name_family, safe_path,
};

pub const LIKES: &str = "Liked Songs";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Computer,
    Phone,
}

impl Side {
    pub const BOTH: [Side; 2] = [Side::Computer, Side::Phone];

    pub fn other(self) -> Side {
        match self {
            Side::Computer => Side::Phone,
            Side::Phone => Side::Computer,
        }
    }

    /// In "keep both" names. The phone's and the web version's `paths` know "web" and "phone", so the computer is "web".
    pub fn suffix(self) -> &'static str {
        match self {
            Side::Computer => "web",
            Side::Phone => "phone",
        }
    }

    fn name(self) -> &'static str {
        match self {
            Side::Computer => "computer",
            Side::Phone => "phone",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SyncFile {
    /// Where the file is for comparing. For a compressed copy that was paired, the path its original would have here.
    pub path: String,
    /// Where it really is.
    pub real: String,
    pub size: u64,
    /// In ms.
    pub mtime: u64,
    pub print: Option<String>,
    /// Length in seconds.
    pub sec: Option<f64>,
    /// A compressed copy that Dreepy made: it never goes to the main library.
    pub copy: bool,
    /// Never to be encoded: lossy already, Atmos, or more than two channels.
    pub plain: bool,
    /// The same number on a lossless song and on the copy of it on the other side.
    pub pair: Option<u32>,
}

impl SyncFile {
    pub fn new(path: impl Into<String>, size: u64, mtime: u64) -> Self {
        let path = path.into();
        SyncFile {
            real: path.clone(),
            path,
            size,
            mtime,
            ..Default::default()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SyncList {
    pub name: String,
    /// Song paths inside the folder.
    pub songs: Vec<String>,
}

/// What one side holds in the folder that is synced.
#[derive(Debug, Clone, Default)]
pub struct Manifest {
    pub device: String,
    pub folder: String,
    pub writable: bool,
    pub files: Vec<SyncFile>,
    pub playlists: Vec<SyncList>,
    pub likes: Vec<String>,
}

/// A compressed copy that is known: made by us, or found to be one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Made {
    pub size: u64,
    /// `key` of the original on the other side, or empty when not known.
    pub of: String,
}

/// What was settled in earlier syncs of this pair, so it is not asked or read again.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Memory {
    pub same: BTreeMap<String, String>,
    pub left: BTreeMap<String, String>,
    /// Compressed copies, by "side:key of the path".
    pub made: BTreeMap<String, Made>,
}

impl Memory {
    pub fn made_key(side: Side, path: &str) -> String {
        format!("{}:{}", side.name(), key(path))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Options {
    pub main: Side,
    /// The other side gets Opus copies of lossless songs.
    pub compress: bool,
}

/// A manifest as received: only what is safe to use. The second value: paths that were not.
pub fn clean_manifest(raw: &Value) -> (Manifest, Vec<String>) {
    let mut rejected = Vec::new();
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    let array = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let num = |v: &Value| v.as_f64().filter(|x| x.is_finite() && *x >= 0.0);

    let mut seen = HashSet::new();
    let mut files = Vec::new();
    for f in array(&raw["files"]) {
        let Some(path) = f["path"].as_str() else {
            continue;
        };
        if !safe_path(path) || kind_of(path).is_none() {
            rejected.push(path.to_string());
            continue;
        }
        let size = num(&f["size"]).unwrap_or(0.0) as u64;
        if size == 0 || !seen.insert(key(path)) {
            continue;
        }
        let mut file = SyncFile::new(path, size, num(&f["mtime"]).unwrap_or(0.0) as u64);
        file.print = f["print"].as_str().map(String::from);
        file.sec = num(&f["sec"]);
        files.push(file);
    }
    let songs = |v: &Value| -> Vec<String> {
        array(v)
            .iter()
            .filter_map(Value::as_str)
            .filter(|p| safe_path(p))
            .map(String::from)
            .collect()
    };
    let playlists = array(&raw["playlists"])
        .iter()
        .filter_map(|p| {
            let name = p["name"].as_str().filter(|n| !n.trim().is_empty())?;
            Some(SyncList {
                name: name.chars().take(200).collect(),
                songs: songs(&p["songs"]),
            })
        })
        .collect();
    let manifest = Manifest {
        device: text(&raw["device"]),
        folder: text(&raw["folder"]),
        writable: raw["writable"] == Value::Bool(true),
        files,
        playlists,
        likes: songs(&raw["likes"]),
    };
    (manifest, rejected)
}

// ---------- which files have to be read to be compared ----------

fn stamp(a: &SyncFile, b: &SyncFile) -> String {
    format!("{}:{}|{}:{}", a.size, a.mtime, b.size, b.mtime)
}

#[derive(Default)]
struct Group<'a> {
    computer: Vec<&'a SyncFile>,
    phone: Vec<&'a SyncFile>,
}

impl<'a> Group<'a> {
    fn of(&self, side: Side) -> &[&'a SyncFile] {
        match side {
            Side::Computer => &self.computer,
            Side::Phone => &self.phone,
        }
    }
}

/// The files of both sides by family, in the order they were met.
fn families<'a>(computer: &'a Manifest, phone: &'a Manifest) -> Vec<Group<'a>> {
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut out: Vec<Group<'a>> = Vec::new();
    for side in Side::BOTH {
        let m = match side {
            Side::Computer => computer,
            Side::Phone => phone,
        };
        for f in &m.files {
            // an empty file is what an interrupted copy leaves in a browser: not a song
            if f.size == 0 {
                continue;
            }
            let i = *at.entry(family(&f.path)).or_insert_with(|| {
                out.push(Group::default());
                out.len() - 1
            });
            match side {
                Side::Computer => out[i].computer.push(f),
                Side::Phone => out[i].phone.push(f),
            }
        }
    }
    out
}

/// One file on each side, at the same place, found equal before and untouched since.
fn known_same(g: &Group, memory: &Memory) -> bool {
    match (&g.computer[..], &g.phone[..]) {
        ([w], [p]) => {
            key(&w.path) == key(&p.path) && memory.same.get(&key(&w.path)) == Some(&stamp(w, p))
        }
        _ => false,
    }
}

/// Files of equal size on both sides: only their content can tell whether they are the same. Gives the real paths.
pub fn need_prints(
    computer: &Manifest,
    phone: &Manifest,
    memory: &Memory,
) -> (Vec<String>, Vec<String>) {
    let (mut a, mut b) = (BTreeSet::new(), BTreeSet::new());
    for g in families(computer, phone) {
        if known_same(&g, memory) {
            continue;
        }
        for w in &g.computer {
            for p in &g.phone {
                // a paired copy stands for its original: there is nothing to read
                if w.size == p.size && w.path == w.real && p.path == p.real {
                    a.insert(w.real.clone());
                    b.insert(p.real.clone());
                }
            }
        }
    }
    (a.into_iter().collect(), b.into_iter().collect())
}

fn same(a: &SyncFile, b: &SyncFile) -> bool {
    (a.pair.is_some() && a.pair == b.pair)
        || (a.size == b.size && a.print.is_some() && a.print == b.print)
}

/// Records what was found equal, so the next sync need not read it.
pub fn remember_same(computer: &Manifest, phone: &Manifest, memory: &mut Memory) {
    for g in families(computer, phone) {
        if let ([w], [p]) = (&g.computer[..], &g.phone[..])
            && key(&w.path) == key(&p.path)
            && w.pair.is_none()
            && same(w, p)
        {
            memory.same.insert(key(&w.path), stamp(w, p));
        }
    }
}

// ---------- pairing ----------

/// Two lengths that can be one song's.
const SEC_APART: f64 = 2.0;

fn lossless_name(path: &str) -> bool {
    LOSSLESS_EXTENSIONS.contains(&extension(path).as_str())
}

/// Marks the copies that are known, and pairs each compressed copy on one side with its lossless original on the other:
/// same folder and name (also a "keep both" name), lengths within 2 s. A paired copy takes the place its original would
/// have on its side, so that the two count as the same song everywhere.
pub fn pair(computer: &mut Manifest, phone: &mut Manifest, memory: &Memory) {
    let mut next = 0;
    for side in Side::BOTH {
        let (mine, theirs) = match side {
            Side::Computer => (&mut *computer, &mut *phone),
            Side::Phone => (&mut *phone, &mut *computer),
        };
        for f in &mut mine.files {
            if memory
                .made
                .get(&Memory::made_key(side, &f.real))
                .is_some_and(|m| m.size == f.size)
            {
                f.copy = true;
            }
        }
        let taken: HashSet<String> = mine.files.iter().map(|f| key(&f.real)).collect();
        let their_names: HashSet<String> = theirs.files.iter().map(|f| key(&f.real)).collect();
        let my_sizes: HashSet<u64> = mine.files.iter().map(|f| f.size).collect();
        let copies: Vec<usize> = (0..mine.files.len())
            .filter(|&i| {
                let f = &mine.files[i];
                f.size > 0
                    && f.pair.is_none()
                    && extension(&f.real) == "opus"
                    && !their_names.contains(&key(&f.real))
            })
            .collect();
        let mut claimed = HashSet::new();
        // 0: what memory says; 1: the same name; 2: the same name apart from "keep both" suffixes
        for pass in 0..3 {
            for &c in &copies {
                if mine.files[c].pair.is_some() {
                    continue;
                }
                let copy = &mine.files[c];
                let remembered = memory
                    .made
                    .get(&Memory::made_key(side, &copy.real))
                    .filter(|m| m.size == copy.size && !m.of.is_empty())
                    .map(|m| m.of.as_str());
                let cs = paths::split(&copy.real);
                let place = |o: &SyncFile| {
                    let ext = paths::split(&o.real).ext;
                    format!("{}{}{ext}", cs.dir, cs.stem)
                };
                let found = (0..theirs.files.len())
                    .filter(|&o| {
                        let o_file = &theirs.files[o];
                        if claimed.contains(&o) || o_file.size == 0 || !lossless_name(&o_file.real)
                        {
                            return false;
                        }
                        // the place it would take must be free
                        if taken.contains(&key(&place(o_file))) {
                            return false;
                        }
                        let lengths = copy.sec.zip(o_file.sec).map(|(a, b)| (a - b).abs());
                        let os = paths::split(&o_file.real);
                        let dir = key(cs.dir) == key(os.dir);
                        match pass {
                            0 => {
                                remembered == Some(key(&o_file.real).as_str())
                                    && lengths.is_none_or(|d| d <= SEC_APART)
                            }
                            1 => {
                                dir && key(cs.stem) == key(os.stem)
                                    && lengths.is_some_and(|d| d <= SEC_APART)
                            }
                            _ => {
                                dir && key(paths::bare(cs.stem)) == key(paths::bare(os.stem))
                                    && lengths.is_some_and(|d| d <= SEC_APART)
                            }
                        }
                    })
                    // one whose content this side holds already is the less likely original
                    .min_by_key(|&o| (my_sizes.contains(&theirs.files[o].size), o));
                let Some(o) = found else {
                    continue;
                };
                claimed.insert(o);
                let number = theirs.files[o].pair.unwrap_or_else(|| {
                    next += 1;
                    next
                });
                theirs.files[o].pair = Some(number);
                let path = place(&theirs.files[o]);
                let size = theirs.files[o].size;
                let copy = &mut mine.files[c];
                copy.pair = Some(number);
                copy.path = path;
                copy.size = size;
                // equal to nothing but its original, through the pair number
                copy.print = None;
            }
        }
        // the lists name files by their real paths: move them to where the files are compared
        let moved: HashMap<String, String> = mine
            .files
            .iter()
            .filter(|f| f.path != f.real)
            .map(|f| (key(&f.real), f.path.clone()))
            .collect();
        let follow = |songs: &mut Vec<String>| {
            for s in songs {
                if let Some(to) = moved.get(&key(s)) {
                    *s = to.clone();
                }
            }
        };
        mine.playlists.iter_mut().for_each(|l| follow(&mut l.songs));
        follow(&mut mine.likes);
    }
}

// ---------- the plan ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice {
    Both,
    Computer,
    Phone,
    Skip,
    Combine,
}

impl Choice {
    pub fn of(side: Side) -> Choice {
        match side {
            Side::Computer => Choice::Computer,
            Side::Phone => Choice::Phone,
        }
    }
}

#[derive(Debug, Clone)]
pub enum Conflict {
    File {
        id: String,
        computer: SyncFile,
        phone: SyncFile,
        computer_there: bool,
        phone_there: bool,
    },
    List {
        id: String,
        name: String,
        computer: Vec<String>,
        phone: Vec<String>,
    },
}

impl Conflict {
    pub fn id(&self) -> &str {
        match self {
            Conflict::File { id, .. } | Conflict::List { id, .. } => id,
        }
    }

    pub fn default_choice(&self) -> Choice {
        match self {
            Conflict::File { .. } => Choice::Both,
            Conflict::List { .. } => Choice::Combine,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Transfer {
    pub from: Side,
    /// The real path on `from`.
    pub path: String,
    /// The path on the other side, for comparing: where the song counts as being.
    pub place: String,
    /// The real path it is written to as it is.
    pub to: String,
    /// When it may be encoded: the path of the Opus copy. Whether it is one is seen when the file is at hand.
    pub opus: Option<String>,
    pub size: u64,
    pub replace: bool,
}

/// A change to one side's playlists. `add` only appends; `set` replaces the songs of the families in `over`, keeping the rest.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum ListOp {
    Create {
        name: String,
        songs: Vec<String>,
    },
    Add {
        name: String,
        songs: Vec<String>,
    },
    Set {
        name: String,
        songs: Vec<String>,
        over: Vec<String>,
    },
}

impl ListOp {
    pub fn name(&self) -> &str {
        match self {
            ListOp::Create { name, .. } | ListOp::Add { name, .. } | ListOp::Set { name, .. } => {
                name
            }
        }
    }

    pub fn songs(&self) -> &[String] {
        match self {
            ListOp::Create { songs, .. }
            | ListOp::Add { songs, .. }
            | ListOp::Set { songs, .. } => songs,
        }
    }

    /// The op with each song where it really is. `table`: (key of the path compared, real path).
    pub fn real(&self, table: &BTreeMap<String, String>) -> ListOp {
        let songs: Vec<String> = self
            .songs()
            .iter()
            .filter_map(|s| table.get(&key(s)).cloned())
            .collect();
        let name = self.name().to_string();
        match self {
            ListOp::Create { .. } => ListOp::Create { name, songs },
            ListOp::Add { .. } => ListOp::Add { name, songs },
            ListOp::Set { over, .. } => {
                let over: HashSet<&String> = over.iter().collect();
                let real: BTreeSet<String> = table
                    .iter()
                    .filter(|(place, _)| over.contains(&family(place)))
                    .map(|(_, real)| family(real))
                    .collect();
                ListOp::Set {
                    name,
                    songs,
                    over: real.into_iter().collect(),
                }
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct Plan {
    pub computer: Manifest,
    pub phone: Manifest,
    pub options: Options,
    /// New files, by the side that has them.
    pub copy: Vec<(Side, SyncFile)>,
    pub conflicts: Vec<Conflict>,
    /// Differences left as they are because the user chose so before.
    pub left: usize,
    /// Paths the phone sent that are not safe to use.
    pub rejected: Vec<String>,
}

impl Plan {
    pub fn manifest(&self, side: Side) -> &Manifest {
        match side {
            Side::Computer => &self.computer,
            Side::Phone => &self.phone,
        }
    }

    /// (key of the path compared, real path) of a side's files.
    pub fn table(&self, side: Side) -> BTreeMap<String, String> {
        self.manifest(side)
            .files
            .iter()
            .filter(|f| f.size > 0)
            .map(|f| (key(&f.path), f.real.clone()))
            .collect()
    }

    /// Whether a file of `from` may go to the other side at all.
    fn may_give(&self, from: Side, f: &SyncFile) -> bool {
        // a compressed copy never goes to the main library
        !(f.copy && from != self.options.main) && (from == Side::Phone || self.phone.writable)
    }
}

/// `plan` without pairing: `pair` the manifests first.
pub fn plan(
    computer: Manifest,
    phone: Manifest,
    memory: &Memory,
    options: Options,
    rejected: Vec<String>,
) -> Plan {
    let mut out = Plan {
        computer,
        phone,
        options,
        copy: Vec::new(),
        conflicts: Vec::new(),
        left: 0,
        rejected,
    };
    let mut copy = Vec::new();
    let mut conflicts = Vec::new();
    let mut left = 0;
    for g in families(&out.computer, &out.phone) {
        if known_same(&g, memory) {
            continue;
        }
        let by_key = |side: Side| -> HashMap<String, &SyncFile> {
            g.of(side).iter().map(|f| (key(&f.path), *f)).collect()
        };
        let (w, p) = (by_key(Side::Computer), by_key(Side::Phone));
        let mut seen = HashSet::new();
        let keys = g
            .computer
            .iter()
            .chain(&g.phone)
            .map(|f| key(&f.path))
            .filter(|k| seen.insert(k.clone()));
        for k in keys {
            let give = |copy: &mut Vec<(Side, SyncFile)>, from: Side, f: &SyncFile| {
                if out.may_give(from, f) && !g.of(from.other()).iter().any(|x| same(f, x)) {
                    copy.push((from, f.clone()));
                }
            };
            match (w.get(&k), p.get(&k)) {
                (Some(&a), Some(&b)) => {
                    if same(a, b) {
                        continue;
                    }
                    let computer_there = g.phone.iter().any(|x| same(a, x));
                    let phone_there = g.computer.iter().any(|x| same(b, x));
                    if computer_there && phone_there {
                        continue; // both kept before
                    }
                    if memory.left.get(&k) == Some(&stamp(a, b)) {
                        left += 1;
                    } else {
                        conflicts.push(Conflict::File {
                            id: k,
                            computer: a.clone(),
                            phone: b.clone(),
                            computer_there,
                            phone_there,
                        });
                    }
                }
                (Some(&a), None) => give(&mut copy, Side::Computer, a),
                (None, Some(&b)) => give(&mut copy, Side::Phone, b),
                (None, None) => {}
            }
        }
    }

    let lists = list_pairs(&out);
    for l in &lists.pairs {
        let (Some(a), Some(b)) = (&l.computer, &l.phone) else {
            continue;
        };
        if a == b || (lists.has(Side::Phone, &l.name, a) && lists.has(Side::Computer, &l.name, b)) {
            continue;
        }
        let id = format!("list:{}:{}", name_family(&l.name), key(&l.name));
        if memory.left.get(&id) == Some(&both_json(a, b)) {
            left += 1;
        } else {
            conflicts.push(Conflict::List {
                id,
                name: l.name.clone(),
                computer: a.clone(),
                phone: b.clone(),
            });
        }
    }
    out.copy = copy;
    out.conflicts = conflicts;
    out.left = left;
    out
}

fn both_json(a: &[String], b: &[String]) -> String {
    serde_json::to_string(&(a, b)).unwrap_or_default()
}

struct ListPair {
    name: String,
    computer: Option<Vec<String>>,
    phone: Option<Vec<String>>,
    raw: [usize; 2],
}

impl ListPair {
    fn of(&self, side: Side) -> Option<&Vec<String>> {
        match side {
            Side::Computer => self.computer.as_ref(),
            Side::Phone => self.phone.as_ref(),
        }
    }
}

struct Lists {
    pairs: Vec<ListPair>,
    /// The families of the songs both sides hold or will hold.
    shared: HashSet<String>,
}

impl Lists {
    fn has(&self, side: Side, name: &str, list: &[String]) -> bool {
        self.pairs.iter().any(|p| {
            name_family(&p.name) == name_family(name) && p.of(side).is_some_and(|l| l == list)
        })
    }
}

/// The playlists of both sides by name, their songs as families, only those both sides hold or will hold.
fn list_pairs(plan: &Plan) -> Lists {
    let songs = |side: Side, givable: bool| -> HashSet<String> {
        plan.manifest(side)
            .files
            .iter()
            .filter(|f| f.size > 0 && kind_of(&f.path) == Some(Kind::Song))
            .filter(|f| !givable || plan.may_give(side, f))
            .map(|f| family(&f.path))
            .collect()
    };
    let (a, b) = (songs(Side::Computer, false), songs(Side::Phone, false));
    // a song only one side has counts when it will be copied: not to a phone that may not be written, and not a
    // compressed copy to the main library
    let mut shared: HashSet<String> = a.intersection(&b).cloned().collect();
    shared.extend(songs(Side::Computer, true));
    shared.extend(songs(Side::Phone, true));

    let mut at: HashMap<String, usize> = HashMap::new();
    let mut pairs: Vec<ListPair> = Vec::new();
    for side in Side::BOTH {
        for l in &plan.manifest(side).playlists {
            if l.name == LIKES {
                continue;
            }
            let i = *at.entry(key(l.name.trim())).or_insert_with(|| {
                pairs.push(ListPair {
                    name: l.name.trim().to_string(),
                    computer: None,
                    phone: None,
                    raw: [0, 0],
                });
                pairs.len() - 1
            });
            let p = &mut pairs[i];
            if p.of(side).is_some() {
                continue; // two of one name on a side: the first one is synced
            }
            let held = l
                .songs
                .iter()
                .map(|s| family(s))
                .filter(|f| shared.contains(f))
                .collect();
            match side {
                Side::Computer => p.computer = Some(held),
                Side::Phone => p.phone = Some(held),
            }
            p.raw[side as usize] = l.songs.len();
        }
    }
    Lists { pairs, shared }
}

// ---------- the plan with the answers ----------

#[derive(Debug, Clone, Default)]
pub struct Actions {
    pub transfers: Vec<Transfer>,
    /// The changes to each side's playlists, with paths as compared: see `ListOp::real`.
    pub computer_lists: Vec<ListOp>,
    pub phone_lists: Vec<ListOp>,
    /// To add to `Memory::left` when the sync has gone through.
    pub left: BTreeMap<String, String>,
}

impl Actions {
    pub fn lists(&self, side: Side) -> &[ListOp] {
        match side {
            Side::Computer => &self.computer_lists,
            Side::Phone => &self.phone_lists,
        }
    }
    fn lists_mut(&mut self, side: Side) -> &mut Vec<ListOp> {
        match side {
            Side::Computer => &mut self.computer_lists,
            Side::Phone => &mut self.phone_lists,
        }
    }
}

/// What each of `a` has that `b` does not, counting a song listed twice twice.
fn missing(a: &[String], b: &[String]) -> Vec<String> {
    let mut have: HashMap<&str, i64> = HashMap::new();
    for x in b {
        *have.entry(x).or_default() += 1;
    }
    a.iter()
        .filter(|x| {
            let n = have.entry(x.as_str()).or_default();
            *n -= 1;
            *n < 0
        })
        .cloned()
        .collect()
}

struct Sender<'a> {
    plan: &'a Plan,
    transfers: Vec<Transfer>,
    /// Keys of the real names and places taken on each side, with what is planned.
    taken: [HashSet<String>; 2],
}

impl Sender<'_> {
    fn send(&mut self, from: Side, f: &SyncFile, place: &str, replace: Option<&SyncFile>) {
        if !self.plan.may_give(from, f) {
            return;
        }
        let to = from.other();
        let options = self.plan.options;
        // a copy goes by the name the replaced file really has, else by the name it is compared by
        // a paired copy is not replaced: its name holds Opus. The file then goes beside it.
        let replace = replace.filter(|old| old.path == old.real);
        let real = replace.map_or_else(|| place.to_string(), |old| old.real.clone());
        let encode = options.compress
            && from == options.main
            && replace.is_none()
            && !f.plain
            && kind_of(&f.real) == Some(Kind::Song)
            && lossless_name(&f.real);
        let opus = encode.then(|| {
            let s = paths::split(place);
            let name = format!("{}{}.opus", s.dir, s.stem);
            let taken = &self.taken[to as usize];
            if taken.contains(&key(&name)) {
                copy_name(&name, from.suffix(), |k| taken.contains(k))
            } else {
                name
            }
        });
        self.taken[to as usize].insert(key(&real));
        if let Some(o) = &opus {
            self.taken[to as usize].insert(key(o));
        }
        self.transfers.push(Transfer {
            from,
            path: f.real.clone(),
            place: place.to_string(),
            to: real,
            opus,
            size: f.size,
            replace: replace.is_some(),
        });
    }
}

pub fn resolve(p: &Plan, choices: &HashMap<String, Choice>) -> Actions {
    let names = |m: &Manifest| -> HashSet<String> {
        m.files
            .iter()
            .flat_map(|f| [key(&f.path), key(&f.real)])
            .collect()
    };
    let mut out = Actions::default();
    let mut sender = Sender {
        plan: p,
        transfers: Vec::new(),
        taken: [names(&p.computer), names(&p.phone)],
    };
    for (from, f) in &p.copy {
        sender.send(*from, f, &f.path, None);
    }

    for c in &p.conflicts {
        let Conflict::File {
            id,
            computer,
            phone,
            computer_there,
            phone_there,
        } = c
        else {
            continue;
        };
        match choices
            .get(id)
            .copied()
            .unwrap_or_else(|| c.default_choice())
        {
            Choice::Skip => {
                out.left.insert(id.clone(), stamp(computer, phone));
            }
            Choice::Phone => sender.send(Side::Phone, phone, &computer.path, Some(computer)),
            Choice::Computer => sender.send(Side::Computer, computer, &phone.path, Some(phone)),
            Choice::Both | Choice::Combine => {
                for (from, f, there) in [
                    (Side::Phone, phone, *phone_there),
                    (Side::Computer, computer, *computer_there),
                ] {
                    if !there {
                        let taken = &sender.taken[from.other() as usize];
                        let name = copy_name(&f.path, from.suffix(), |k| taken.contains(k));
                        sender.send(from, f, &name, None);
                    }
                }
            }
        }
    }
    out.transfers = sender.transfers;

    // where each side will have a song: the file of the same name, else any of its family
    let after = |side: Side| {
        let mut all: Vec<String> = p
            .manifest(side)
            .files
            .iter()
            .filter(|f| f.size > 0)
            .map(|f| f.path.clone())
            .collect();
        all.extend(
            out.transfers
                .iter()
                .filter(|t| t.from != side)
                .map(|t| t.place.clone()),
        );
        let exact: HashMap<String, String> = all.iter().map(|x| (key(x), x.clone())).collect();
        let mut fam: HashMap<String, String> = HashMap::new();
        for x in &all {
            let f = family(x);
            if !fam.contains_key(&f) || key(x) == f {
                fam.insert(f, x.clone());
            }
        }
        (exact, fam)
    };
    let at = [after(Side::Computer), after(Side::Phone)];
    // The other side's songs (given as families) as paths on `side`. `source` is the list they come from.
    let paths_on = |side: Side, fams: &[String], source: &[String]| -> Vec<String> {
        let mut spare: Vec<&String> = source.iter().collect();
        let (exact, fam) = &at[side as usize];
        fams.iter()
            .filter_map(|f| {
                let from = spare
                    .iter()
                    .position(|x| &family(x) == f)
                    .map(|i| spare.remove(i));
                from.and_then(|x| exact.get(&key(x)))
                    .or_else(|| fam.get(f))
                    .cloned()
            })
            .collect()
    };
    let source = |side: Side, name: &str| -> Vec<String> {
        p.manifest(side)
            .playlists
            .iter()
            .find(|l| key(l.name.trim()) == key(name))
            .map(|l| l.songs.clone())
            .unwrap_or_default()
    };

    let lists = list_pairs(p);
    let mut names: [HashSet<String>; 2] = Side::BOTH.map(|side| {
        p.manifest(side)
            .playlists
            .iter()
            .map(|l| key(l.name.trim()))
            .collect()
    });
    for l in &lists.pairs {
        for side in Side::BOTH {
            let from = side.other();
            // a playlist only one side has, unless the other has its songs under a "keep both" name already
            if l.of(side).is_none()
                && let Some(songs) = l.of(from)
                && !lists.has(side, &l.name, songs)
                && (!songs.is_empty() || l.raw[from as usize] == 0)
            {
                let songs = paths_on(side, songs, &source(from, &l.name));
                out.lists_mut(side).push(ListOp::Create {
                    name: l.name.clone(),
                    songs,
                });
            }
        }
    }
    for c in &p.conflicts {
        let Conflict::List {
            id,
            name,
            computer,
            phone,
        } = c
        else {
            continue;
        };
        let list = [computer, phone];
        match choices
            .get(id)
            .copied()
            .unwrap_or_else(|| c.default_choice())
        {
            Choice::Combine => {
                let end_computer = [computer.clone(), missing(phone, computer)].concat();
                let end_phone = [phone.clone(), missing(computer, phone)].concat();
                for side in Side::BOTH {
                    let extra = missing(list[side.other() as usize], list[side as usize]);
                    if !extra.is_empty() {
                        let songs = paths_on(side, &extra, &source(side.other(), name));
                        out.lists_mut(side).push(ListOp::Add {
                            name: name.clone(),
                            songs,
                        });
                    }
                }
                // each keeps its own order: not asked again while both stay like this
                if end_computer != end_phone {
                    out.left
                        .insert(id.clone(), both_json(&end_computer, &end_phone));
                }
            }
            Choice::Both => {
                for side in Side::BOTH {
                    let from = side.other();
                    let theirs = list[from as usize];
                    if lists.has(side, name, theirs) {
                        continue;
                    }
                    let new =
                        copy_list_name(name, from.suffix(), |k| names[side as usize].contains(k));
                    names[side as usize].insert(key(&new));
                    let songs = paths_on(side, theirs, &source(from, name));
                    out.lists_mut(side)
                        .push(ListOp::Create { name: new, songs });
                }
            }
            Choice::Skip => {
                out.left.insert(id.clone(), both_json(computer, phone));
            }
            choice => {
                let by = if choice == Choice::Computer {
                    Side::Computer
                } else {
                    Side::Phone
                };
                let to = by.other();
                let songs = paths_on(to, list[by as usize], &source(by, name));
                out.lists_mut(to).push(ListOp::Set {
                    name: name.clone(),
                    songs,
                    over: lists.shared.iter().cloned().collect(),
                });
            }
        }
    }

    // likes only ever gather
    for side in Side::BOTH {
        let mut liked: HashSet<String> = p.manifest(side).likes.iter().map(|s| family(s)).collect();
        let songs: Vec<String> = p
            .manifest(side.other())
            .likes
            .iter()
            .filter(|x| lists.shared.contains(&family(x)) && liked.insert(family(x)))
            .cloned()
            .collect();
        if !songs.is_empty() {
            let fams: Vec<String> = songs.iter().map(|s| family(s)).collect();
            let songs = paths_on(side, &fams, &songs);
            out.lists_mut(side).push(ListOp::Add {
                name: LIKES.to_string(),
                songs,
            });
        }
    }
    out
}

/// A playlist after an op. `ids` are its songs now, `path_of` the path of one inside the synced folder, `id_of` the song at a
/// path.
pub fn apply_op(
    ids: &[i64],
    op: &ListOp,
    path_of: impl Fn(i64) -> Option<String>,
    id_of: impl Fn(&str) -> Option<i64>,
) -> Vec<i64> {
    let want: Vec<i64> = op.songs().iter().filter_map(|s| id_of(s)).collect();
    match op {
        ListOp::Create { .. } => want,
        ListOp::Add { .. } => {
            let have: HashSet<i64> = ids.iter().copied().collect();
            ids.iter()
                .copied()
                .chain(want.into_iter().filter(|x| !have.contains(x)))
                .collect()
        }
        ListOp::Set { over, .. } => {
            let over: HashSet<&String> = over.iter().collect();
            let wanted: HashSet<i64> = want.iter().copied().collect();
            let keep = ids.iter().copied().filter(|&id| {
                path_of(id).is_none_or(|p| !over.contains(&family(&p))) && !wanted.contains(&id)
            });
            want.iter().copied().chain(keep).collect()
        }
    }
}
