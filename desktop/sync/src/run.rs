//! The computer drives a sync: compare, show, then move the files and change the playlists on both sides. The port of
//! `web/core/sync/run.ts`, with the compressed copies. The computer's own playlists are read and changed by the caller (the
//! player), through `Setup` and `Outcome`.

use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, atomic::AtomicBool, atomic::Ordering},
};

use anyhow::{Context as _, bail};
use serde_json::{Value, json};

use crate::{
    client::{Client, PHONE_PORT, SyncError, Trouble, parse_address},
    encode, files,
    paths::{Kind, key, kind_of},
    plan::{
        Actions, ListOp, Made, Manifest, Memory, Options, Plan, Side, SyncFile, SyncList, Transfer,
        clean_manifest, need_prints, pair, plan, remember_same,
    },
    probe,
};

/// What a sync is run with.
#[derive(Debug, Clone)]
pub struct Setup {
    pub address: String,
    pub code: String,
    /// The library folder on this computer.
    pub folder: PathBuf,
    pub options: Options,
    /// Bitrate of the compressed copies, kb/s.
    pub kbps: u32,
    /// Where what was settled is kept.
    pub memory_file: PathBuf,
    /// The computer's playlists and Liked Songs, with paths inside `folder`.
    pub playlists: Vec<SyncList>,
    pub likes: Vec<String>,
}

pub struct Session {
    client: Client,
    setup: Setup,
    pub plan: Plan,
    memory: Memory,
    memory_key: String,
    /// The computer's files by the key of their path.
    local: HashMap<String, PathBuf>,
    /// Files of this computer the phone cannot hold under their names.
    pub bad: Vec<String>,
}

pub fn compare(
    setup: Setup,
    cancel: Arc<AtomicBool>,
    on_step: &mut dyn FnMut(String),
) -> anyhow::Result<Session> {
    let at = parse_address(&setup.address).with_context(|| {
        format!(
            "That is not an address of your network. It looks like 192.168.1.20, or 192.168.1.20:{PHONE_PORT}."
        )
    })?;
    let client = Client::new(at, &setup.code, cancel.clone());
    on_step("Connecting to the phone…".into());
    let hello = client.hello()?;
    if hello.app != "dreepy" || hello.v != 1 {
        bail!("The phone's Dreepy does not fit this one. Update the app.");
    }
    on_step("Reading the phone's library…".into());
    let (mut phone, rejected) = clean_manifest(&client.app("manifest", &json!({}))?);
    phone.writable = hello.writable;

    on_step("Reading this computer's library…".into());
    let (listed, bad) = files::list_files(&setup.folder)?;
    let mut computer = Manifest {
        writable: true,
        playlists: setup.playlists.clone(),
        likes: setup.likes.clone(),
        ..Default::default()
    };
    let mut local = HashMap::new();
    let total = listed.len();
    for (i, f) in listed.into_iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(SyncError::cancelled().into());
        }
        if i % 100 == 99 {
            on_step(format!("Reading this computer's library… {i} / {total}"));
        }
        let mut file = SyncFile::new(f.path.clone(), f.size, f.mtime);
        if kind_of(&f.path) == Some(Kind::Song) && f.size > 0 {
            let facts = probe::facts(&f.file, &f.path);
            file.sec = facts.sec;
            file.copy = facts.copy;
            file.plain = facts.plain();
        } else {
            file.plain = true;
        }
        local.insert(key(&f.path), f.file);
        computer.files.push(file);
    }

    let memory_key = format!("{}|{}", phone.device, setup.folder.display());
    let mut memory = read_memories(&setup.memory_file)
        .remove(&memory_key)
        .unwrap_or_default();
    pair(&mut computer, &mut phone, &memory);

    let (mine, theirs) = need_prints(&computer, &phone, &memory);
    if !mine.is_empty() {
        let mut prints = HashMap::new();
        for (i, path) in mine.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err(SyncError::cancelled().into());
            }
            if i % 20 == 0 {
                on_step(format!("Comparing {i} / {} files…", mine.len()));
            }
            // unread: it counts as different, which only asks
            if let Some(file) = local.get(&key(path))
                && let Ok(print) = files::fingerprint(file)
            {
                prints.insert(path.clone(), print);
            }
        }
        for f in computer.files.iter_mut().filter(|f| f.path == f.real) {
            f.print = prints.get(&f.real).cloned();
        }
        on_step("Comparing with the phone…".into());
        let answer = client.app("prints", &json!({ "paths": theirs }))?;
        for f in phone.files.iter_mut().filter(|f| f.path == f.real) {
            if let Some(print) = answer["prints"][&f.real].as_str() {
                f.print = Some(print.into());
            }
        }
    }
    remember_same(&computer, &phone, &mut memory);
    save_memory(&setup.memory_file, &memory_key, &memory)?;
    let plan = plan(computer, phone, &memory, setup.options, rejected);
    Ok(Session {
        client,
        setup,
        plan,
        memory,
        memory_key,
        local,
        bad,
    })
}

fn read_memories(file: &Path) -> BTreeMap<String, Memory> {
    fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_memory(file: &Path, name: &str, memory: &Memory) -> anyhow::Result<()> {
    let mut all = read_memories(file);
    all.insert(name.into(), memory.clone());
    let dir = file.parent().context("no folder for the sync memory")?;
    fs::create_dir_all(dir)?;
    let part = file.with_extension("json.part");
    fs::write(&part, serde_json::to_vec(&all)?)?;
    fs::rename(part, file)?;
    Ok(())
}

#[derive(Debug, Clone, Default)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
    pub bytes: u64,
    pub total_bytes: u64,
    pub file: String,
    pub encoding: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Outcome {
    pub to_phone: usize,
    pub to_computer: usize,
    /// How many of those are Opus copies.
    pub compressed: usize,
    pub lists: usize,
    pub failed: Vec<(String, String)>,
    /// Why it stopped before the end.
    pub stopped: Option<String>,
    /// The changes to make to this computer's playlists, after its library has read what arrived.
    pub computer_lists: Vec<ListOp>,
    /// The songs that arrived on this computer, as paths inside the folder.
    pub received: Vec<String>,
}

impl Session {
    /// Set to stop what runs.
    pub fn cancel_flag(&self) -> Arc<AtomicBool> {
        self.client.cancel.clone()
    }

    pub fn folder(&self) -> &Path {
        &self.setup.folder
    }

    /// The differences kept on purpose are asked about again.
    pub fn forget(&mut self) {
        self.memory.left.clear();
        let _ = save_memory(&self.setup.memory_file, &self.memory_key, &self.memory);
        let p = &mut self.plan;
        *p = plan(
            p.computer.clone(),
            p.phone.clone(),
            &self.memory,
            p.options,
            std::mem::take(&mut p.rejected),
        );
    }

    /// Call once the computer's playlists are changed too: what was answered "leave it" is not asked again.
    pub fn finish(&mut self, actions: &Actions, outcome: &Outcome) {
        if outcome.stopped.is_none() && outcome.failed.is_empty() {
            self.memory.left.extend(actions.left.clone());
        }
        let _ = save_memory(&self.setup.memory_file, &self.memory_key, &self.memory);
    }

    /// Moves the files and changes the phone's playlists.
    pub fn execute(
        &mut self,
        actions: &Actions,
        on_progress: &mut dyn FnMut(&Progress),
    ) -> Outcome {
        let mut out = Outcome::default();
        let mut p = Progress {
            total: actions.transfers.len(),
            total_bytes: actions.transfers.iter().map(|t| t.size).sum(),
            ..Default::default()
        };
        let mut tables = [
            self.plan.table(Side::Computer),
            self.plan.table(Side::Phone),
        ];
        let result = (|| -> anyhow::Result<()> {
            for t in &actions.transfers {
                if self.client.cancel.load(Ordering::Relaxed) {
                    return Err(SyncError::cancelled().into());
                }
                p.file = t.to.clone();
                p.encoding = false;
                on_progress(&p);
                let before = p.bytes;
                let moved = match t.from {
                    Side::Computer => self.send(t, &mut p, on_progress),
                    Side::Phone => self.fetch(t, &mut p, on_progress),
                };
                match moved {
                    Ok(Some((name, compressed))) => {
                        tables[t.from.other() as usize].insert(key(&t.place), name.clone());
                        out.compressed += usize::from(compressed);
                        match t.from {
                            Side::Computer => out.to_phone += 1,
                            Side::Phone => {
                                out.to_computer += 1;
                                if kind_of(&name) == Some(Kind::Song) {
                                    out.received.push(name);
                                }
                            }
                        }
                    }
                    Ok(None) => {} // a copy that does not belong on the main library
                    Err(e) => {
                        if self.client.cancel.load(Ordering::Relaxed) {
                            return Err(SyncError::cancelled().into());
                        }
                        // one bad file does not stop the rest; a phone that is gone does
                        match e.downcast_ref::<SyncError>() {
                            Some(s) if s.trouble != Trouble::Server => return Err(e),
                            Some(_) => {}
                            None => {
                                self.client.hello()?;
                            }
                        }
                        out.failed.push((t.to.clone(), format!("{e:#}")));
                    }
                }
                p.bytes = before + t.size;
                p.done += 1;
                on_progress(&p);
            }
            p.file.clear();
            let real = |side: Side| -> Vec<ListOp> {
                actions
                    .lists(side)
                    .iter()
                    .map(|op| op.real(&tables[side as usize]))
                    .collect()
            };
            // the phone first: if it cannot be reached now, nothing here says the playlists are done
            let phone = real(Side::Phone);
            self.client.app(
                "apply",
                &json!({ "ops": serde_json::to_value(&phone).unwrap_or(Value::Null), "rescan": out.to_phone > 0 }),
            )?;
            out.computer_lists = real(Side::Computer);
            out.lists = out.computer_lists.len() + phone.len();
            Ok(())
        })();
        if let Err(e) = result {
            out.stopped = Some(format!("{e:#}"));
        }
        let _ = save_memory(&self.setup.memory_file, &self.memory_key, &self.memory);
        out
    }

    fn scratch(&self) -> anyhow::Result<PathBuf> {
        let dir = self
            .setup
            .memory_file
            .parent()
            .context("no folder to work in")?
            .join("dreepy-sync-work");
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    fn encode(&self, source: &Path, name: &str, out: &Path) -> anyhow::Result<()> {
        let print = files::fingerprint(source)?;
        encode::encode(
            source,
            name,
            out,
            self.setup.kbps,
            &print,
            &self.client.cancel,
        )
    }

    /// To the phone. Gives the name it got and whether it is a compressed copy.
    fn send(
        &mut self,
        t: &Transfer,
        p: &mut Progress,
        on_progress: &mut dyn FnMut(&Progress),
    ) -> anyhow::Result<Option<(String, bool)>> {
        let source = self
            .local
            .get(&key(&t.path))
            .context("the file is not there any more")?
            .clone();
        if fs::metadata(&source)?.len() != t.size {
            bail!("the file changed meanwhile");
        }
        if let Some(opus) = &t.opus {
            p.encoding = true;
            p.file = opus.clone();
            on_progress(p);
            let temp = files::Temp(files::temp_name(&self.scratch()?));
            self.encode(&source, &t.path, &temp.0)?;
            let size = fs::metadata(&temp.0)?.len();
            p.encoding = false;
            on_progress(p);
            self.client.put(opus, &temp.0, false, &mut |_| {})?;
            self.memory.made.insert(
                Memory::made_key(Side::Phone, opus),
                Made {
                    size,
                    of: key(&t.path),
                },
            );
            return Ok(Some((opus.clone(), true)));
        }
        self.client.put(&t.to, &source, t.replace, &mut |n| {
            p.bytes += n;
            on_progress(p);
        })?;
        Ok(Some((t.to.clone(), false)))
    }

    /// To this computer.
    fn fetch(
        &mut self,
        t: &Transfer,
        p: &mut Progress,
        on_progress: &mut dyn FnMut(&Progress),
    ) -> anyhow::Result<Option<(String, bool)>> {
        // the temporary files go before the folders made for them
        let (dir, name, _made) = files::folder_for(&self.setup.folder, &t.to)?;
        let mut answer = self.client.get(&t.path)?;
        if answer.length != t.size {
            bail!("the file changed meanwhile");
        }
        let temp = files::receive(&dir, &mut answer, t.size, &mut |n| {
            p.bytes += n;
            on_progress(p);
        })?;
        let facts = probe::facts(&temp.0, &t.path);
        if facts.copy && t.from != self.setup.options.main {
            self.memory.made.insert(
                Memory::made_key(t.from, &t.path),
                Made {
                    size: t.size,
                    of: String::new(),
                },
            );
            return Ok(None);
        }
        if let Some(opus) = &t.opus
            && !facts.plain()
        {
            p.encoding = true;
            p.file = opus.clone();
            on_progress(p);
            let copy = files::Temp(files::temp_name(&dir));
            self.encode(&temp.0, &t.path, &copy.0)?;
            let size = fs::metadata(&copy.0)?.len();
            let (_, opus_name, _) = files::folder_for(&self.setup.folder, opus)?;
            files::put_in_place(&copy, &dir, &opus_name, false)?;
            self.memory.made.insert(
                Memory::made_key(Side::Computer, opus),
                Made {
                    size,
                    of: key(&t.path),
                },
            );
            return Ok(Some((opus.clone(), true)));
        }
        files::put_in_place(&temp, &dir, &name, t.replace)?;
        Ok(Some((t.to.clone(), false)))
    }
}
