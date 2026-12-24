//! Head models that do not ship with the app, downloaded once and checked against their size and SHA-256.

use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use dreepy_core::{HrtfAsset, hrtf_valid};
use gpui::App;

use crate::dreepy::state;

use super::room::Status;

struct Running {
    id: String,
    bytes: u64,
    done: Arc<AtomicU64>,
}

enum Job {
    Running(Running),
    Failed(String),
}

static JOB: Mutex<Option<Job>> = Mutex::new(None);

pub fn status() -> Option<Status> {
    let job = JOB.lock().unwrap_or_else(|e| e.into_inner());
    Some(match job.as_ref()? {
        Job::Running(r) => Status::Loading {
            id: r.id.clone(),
            percent: r.done.load(Ordering::Relaxed) * 100 / r.bytes.max(1),
        },
        Job::Failed(e) => Status::Failed(e.clone()),
    })
}

/// Downloads `asset` into `dir` unless a download runs already.
pub fn start(cx: &mut App, asset: HrtfAsset, dir: PathBuf) {
    let done = Arc::new(AtomicU64::new(0));
    {
        let mut job = JOB.lock().unwrap_or_else(|e| e.into_inner());
        if matches!(*job, Some(Job::Running(_))) {
            return;
        }
        *job = Some(Job::Running(Running {
            id: asset.id.clone(),
            bytes: asset.bytes,
            done: done.clone(),
        }));
    }
    let task = crate::RUNTIME.spawn(async move {
        let bytes = fetch(&asset.url, asset.bytes, &done).await?;
        if !hrtf_valid(asset.id.clone(), bytes.clone()) {
            anyhow::bail!("the file is not the expected head model");
        }
        store(&dir, &asset.file, &bytes)?;
        Ok(())
    });
    cx.spawn(async move |cx| {
        while !task.is_finished() {
            cx.background_executor()
                .timer(Duration::from_millis(200))
                .await;
            cx.update(|cx| cx.refresh_windows());
        }
        let result: anyhow::Result<()> = task.await.unwrap_or_else(|e| Err(e.into()));
        *JOB.lock().unwrap_or_else(|e| e.into_inner()) = result.err().map(|e| {
            tracing::warn!("Dreepy's head model download: {e:?}");
            Job::Failed(e.to_string())
        });
        // Atmos songs take the head from now on
        state::spatial_changed();
        cx.update(|cx| cx.refresh_windows());
    })
    .detach();
}

/// The file at `url`, which must not be longer than `bytes`.
pub async fn fetch(url: &str, bytes: u64, done: &AtomicU64) -> anyhow::Result<Vec<u8>> {
    let client = zed_reqwest::Client::builder()
        .user_agent("Dreepy")
        .connect_timeout(Duration::from_secs(20))
        .build()?;
    let mut response = client.get(url).send().await?.error_for_status()?;
    let mut out = Vec::new();
    loop {
        let chunk = tokio::time::timeout(Duration::from_secs(60), response.chunk())
            .await
            .map_err(|_| anyhow::anyhow!("the server stopped answering"))??;
        let Some(chunk) = chunk else {
            break;
        };
        if (out.len() + chunk.len()) as u64 > bytes {
            anyhow::bail!("the file is larger than expected");
        }
        out.extend_from_slice(&chunk);
        done.store(out.len() as u64, Ordering::Relaxed);
    }
    Ok(out)
}

/// Writes the file whole or not at all.
fn store(dir: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let part = dir.join(format!("{name}.part"));
    std::fs::File::create(&part)?.write_all(bytes)?;
    std::fs::rename(part, dir.join(name))
}

#[cfg(test)]
mod tests {
    use std::{io::Read, net::TcpListener};

    use super::*;

    /// A server on this machine that answers one request with `body`.
    fn serve(body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/head", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.read(&mut [0; 4096]);
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body);
        });
        url
    }

    #[test]
    fn downloads_up_to_the_expected_size() {
        let done = AtomicU64::new(0);
        let got = crate::RUNTIME.block_on(fetch(&serve(b"head model"), 10, &done));
        assert_eq!(got.unwrap(), b"head model");
        assert_eq!(done.load(Ordering::Relaxed), 10);
        let too_long = crate::RUNTIME.block_on(fetch(&serve(b"head model"), 4, &done));
        assert!(too_long.is_err());
    }
}
