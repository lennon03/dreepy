//! The computer's side of the connection to the phone's server (`android/.../sync/SyncServer.java`): plain HTTP, one request
//! per connection. The port of `web/core/sync/client.ts`.

use std::{
    fs::File,
    io::{self, BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use serde_json::Value;

pub const PHONE_PORT: u16 = 47800;
const MAX_ANSWER: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    Code,
    Locked,
    Unreachable,
    Server,
    Cancelled,
}

#[derive(Debug, Clone)]
pub struct SyncError {
    pub trouble: Trouble,
    pub message: String,
}

impl SyncError {
    pub fn new(trouble: Trouble, message: impl Into<String>) -> Self {
        SyncError {
            trouble,
            message: message.into(),
        }
    }
    pub fn cancelled() -> Self {
        Self::new(Trouble::Cancelled, "Cancelled.")
    }
}

impl std::fmt::Display for SyncError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for SyncError {}

/// "192.168.1.20" or with a port, as the phone shows it. Only addresses of the own network.
pub fn parse_address(text: &str) -> Option<SocketAddr> {
    let text = text.trim();
    let text = match text.get(..7) {
        Some(start) if start.eq_ignore_ascii_case("http://") => &text[7..],
        _ => text,
    };
    let text = text.trim_end_matches('/');
    let (host, port) = match text.split_once(':') {
        Some((h, p)) => (h, p),
        None => (text, ""),
    };
    let digits = |s: &str, max: usize| {
        !s.is_empty() && s.len() <= max && s.bytes().all(|b| b.is_ascii_digit())
    };
    let parts: Vec<&str> = host.split('.').collect();
    if parts.len() != 4 || !parts.iter().all(|p| digits(p, 3)) {
        return None;
    }
    let n: Vec<u8> = parts.iter().filter_map(|p| p.parse().ok()).collect();
    let [a, b, c, d] = n[..] else { return None };
    let port: u16 = if text.contains(':') {
        if !digits(port, 5) {
            return None;
        }
        port.parse().ok()?
    } else {
        PHONE_PORT
    };
    let local = a == 10
        || a == 127
        || (a == 192 && b == 168)
        || (a == 172 && (16..32).contains(&b))
        || (a == 169 && b == 254)
        || (a == 100 && (64..128).contains(&b));
    (local && port > 0).then(|| SocketAddr::from(([a, b, c, d], port)))
}

/// As the browser's `encodeURIComponent`, which the server's `URLDecoder` reads ('+' must not stay).
fn encode(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// A socket that gives up when the sync is cancelled or the phone is silent for too long.
struct Watched {
    stream: TcpStream,
    cancel: Arc<AtomicBool>,
    patience: Duration,
}

const SLICE: Duration = Duration::from_millis(250);

impl Watched {
    fn wait<T>(&mut self, mut f: impl FnMut(&mut TcpStream) -> io::Result<T>) -> io::Result<T> {
        let since = Instant::now();
        loop {
            if self.cancel.load(Ordering::Relaxed) {
                return Err(io::Error::other("cancelled"));
            }
            match f(&mut self.stream) {
                Err(e)
                    if matches!(
                        e.kind(),
                        io::ErrorKind::WouldBlock
                            | io::ErrorKind::TimedOut
                            | io::ErrorKind::Interrupted
                    ) && since.elapsed() < self.patience => {}
                other => return other,
            }
        }
    }
}

impl Read for Watched {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.wait(|s| s.read(buf))
    }
}

impl Write for Watched {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.wait(|s| s.write(buf))
    }
    fn flush(&mut self) -> io::Result<()> {
        self.stream.flush()
    }
}

/// What a request was answered with: the body is still to be read.
pub struct Answer {
    pub length: u64,
    body: io::Take<BufReader<Watched>>,
}

impl Read for Answer {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.body.read(buf)
    }
}

enum Body<'a> {
    None,
    Bytes(&'a [u8]),
    File(File, u64, &'a mut dyn FnMut(u64)),
}

#[derive(Clone)]
pub struct Client {
    address: SocketAddr,
    code: String,
    pub cancel: Arc<AtomicBool>,
}

#[derive(Debug, Clone)]
pub struct Hello {
    pub app: String,
    pub v: u64,
    pub writable: bool,
}

impl Client {
    pub fn new(address: SocketAddr, code: &str, cancel: Arc<AtomicBool>) -> Self {
        Client {
            address,
            code: code.chars().filter(|c| c.is_ascii_alphanumeric()).collect(),
            cancel,
        }
    }

    fn lost(&self, _e: impl std::fmt::Display) -> SyncError {
        if self.cancel.load(Ordering::Relaxed) {
            return SyncError::cancelled();
        }
        SyncError::new(
            Trouble::Unreachable,
            "Could not reach the phone. Check that the Sync screen is open, that the address is right and that both are on \
             the same Wi-Fi. Guest and office Wi-Fi often keep devices from seeing each other.",
        )
    }

    fn call(
        &self,
        method: &str,
        target: &str,
        body: Body,
        patience: Duration,
    ) -> Result<Answer, SyncError> {
        if self.cancel.load(Ordering::Relaxed) {
            return Err(SyncError::cancelled());
        }
        let stream = TcpStream::connect_timeout(&self.address, Duration::from_secs(10))
            .map_err(|e| self.lost(e))?;
        stream
            .set_read_timeout(Some(SLICE))
            .and_then(|()| stream.set_write_timeout(Some(SLICE)))
            .map_err(|e| self.lost(e))?;
        let mut conn = Watched {
            stream,
            cancel: self.cancel.clone(),
            patience,
        };
        let length = match &body {
            Body::None => None,
            Body::Bytes(b) => Some(b.len() as u64),
            Body::File(_, n, _) => Some(*n),
        };
        let mut head = format!(
            "{method} {target} HTTP/1.1\r\nHost: {}\r\nx-dreepy-code: {}\r\nConnection: close\r\n",
            self.address, self.code
        );
        if let Some(n) = length {
            head.push_str(&format!("Content-Length: {n}\r\n"));
        }
        head.push_str("\r\n");
        conn.write_all(head.as_bytes()).map_err(|e| self.lost(e))?;
        match body {
            Body::None => {}
            Body::Bytes(b) => conn.write_all(b).map_err(|e| self.lost(e))?,
            Body::File(mut file, size, progress) => {
                let mut buf = vec![0; 64 * 1024];
                let mut left = size;
                while left > 0 {
                    // a refusal can come before the whole file is sent: read it while it is still there
                    if answered(&conn.stream) {
                        break;
                    }
                    let want = buf.len().min(left.try_into().unwrap_or(usize::MAX));
                    let n = file
                        .read(&mut buf[..want])
                        .map_err(|e| SyncError::new(Trouble::Server, e.to_string()))?;
                    if n == 0 {
                        // shorter than announced: the phone sees a transfer that was cut off and keeps nothing
                        return Err(SyncError::new(
                            Trouble::Server,
                            "the file changed meanwhile",
                        ));
                    }
                    if let Err(e) = conn.write_all(&buf[..n]) {
                        if answered(&conn.stream) {
                            break;
                        }
                        return Err(self.lost(e));
                    }
                    left -= n as u64;
                    progress(n as u64);
                }
            }
        }
        self.answer(conn)
    }

    fn answer(&self, conn: Watched) -> Result<Answer, SyncError> {
        let mut read = BufReader::new(conn);
        let mut line = |left: &mut usize| -> Result<String, SyncError> {
            let mut out = Vec::new();
            let n = (&mut read)
                .take(*left as u64)
                .read_until(b'\n', &mut out)
                .map_err(|e| self.lost(e))?;
            if n == 0 || out.pop() != Some(b'\n') {
                return Err(self.lost("closed"));
            }
            *left -= n;
            Ok(String::from_utf8_lossy(&out).trim_end().to_string())
        };
        let mut left = 16 * 1024;
        let status: u16 = line(&mut left)?
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse().ok())
            .ok_or_else(|| self.lost("not HTTP"))?;
        let mut length = None;
        loop {
            let header = line(&mut left)?;
            if header.is_empty() {
                break;
            }
            if let Some((name, value)) = header.split_once(':')
                && name.eq_ignore_ascii_case("content-length")
            {
                length = value.trim().parse::<u64>().ok();
            }
        }
        let length = length.ok_or_else(|| self.lost("no length"))?;
        let mut answer = Answer {
            length,
            body: read.take(length),
        };
        match status {
            200..=299 => Ok(answer),
            401 => Err(SyncError::new(
                Trouble::Code,
                "Wrong code. Use the one the phone shows now.",
            )),
            429 => Err(SyncError::new(
                Trouble::Locked,
                "Too many wrong codes. The phone shows a new one: wait half a minute, then enter it.",
            )),
            _ => {
                let mut text = String::new();
                let why = (&mut answer)
                    .take(4096)
                    .read_to_string(&mut text)
                    .ok()
                    .and_then(|_| serde_json::from_str::<Value>(&text).ok())
                    .and_then(|j| j["error"].as_str().map(String::from))
                    .unwrap_or_else(|| format!("the phone answered {status}"));
                Err(SyncError::new(Trouble::Server, why))
            }
        }
    }

    fn json(&self, answer: Answer) -> Result<Value, SyncError> {
        let mut bytes = Vec::new();
        let length = answer.length;
        if length > MAX_ANSWER {
            return Err(SyncError::new(
                Trouble::Server,
                "the phone's answer is too large",
            ));
        }
        { answer }
            .read_to_end(&mut bytes)
            .map_err(|e| self.lost(e))?;
        if bytes.len() as u64 != length {
            return Err(self.lost("cut off"));
        }
        serde_json::from_slice(&bytes)
            .map_err(|_| SyncError::new(Trouble::Server, "the phone's answer could not be read"))
    }

    pub fn hello(&self) -> Result<Hello, SyncError> {
        let j = self.json(self.call("GET", "/v1/hello", Body::None, Duration::from_secs(15))?)?;
        Ok(Hello {
            app: j["app"].as_str().unwrap_or("").into(),
            v: j["v"].as_u64().unwrap_or(0),
            writable: j["writable"] == Value::Bool(true),
        })
    }

    /// "manifest", "prints" or "apply". The phone reads its library meanwhile, which takes a while.
    pub fn app(&self, name: &str, body: &Value) -> Result<Value, SyncError> {
        let bytes = body.to_string().into_bytes();
        self.json(self.call(
            "POST",
            &format!("/v1/app/{name}"),
            Body::Bytes(&bytes),
            Duration::from_secs(600),
        )?)
    }

    pub fn get(&self, path: &str) -> Result<Answer, SyncError> {
        self.call(
            "GET",
            &format!("/v1/file?path={}", encode(path)),
            Body::None,
            Duration::from_secs(60),
        )
    }

    pub fn put(
        &self,
        path: &str,
        file: &Path,
        replace: bool,
        progress: &mut dyn FnMut(u64),
    ) -> Result<(), SyncError> {
        let local = |e: io::Error| SyncError::new(Trouble::Server, e.to_string());
        let source = File::open(file).map_err(local)?;
        let size = source.metadata().map_err(local)?.len();
        let target = format!(
            "/v1/file?path={}{}",
            encode(path),
            if replace { "&replace=1" } else { "" }
        );
        self.call(
            "PUT",
            &target,
            Body::File(source, size, progress),
            Duration::from_secs(120),
        )?;
        Ok(())
    }
}

/// Whether the other side has said something already.
fn answered(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() {
        return false;
    }
    let got = stream.peek(&mut [0]).is_ok_and(|n| n > 0);
    let _ = stream.set_nonblocking(false);
    got
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_addresses_of_the_own_network() {
        for (text, want) in [
            ("192.168.1.20", "192.168.1.20:47800"),
            (" http://10.0.0.2:47801/ ", "10.0.0.2:47801"),
            ("127.0.0.1:5", "127.0.0.1:5"),
            ("100.64.0.1", "100.64.0.1:47800"),
        ] {
            assert_eq!(parse_address(text).unwrap().to_string(), want);
        }
        for text in [
            "8.8.8.8",
            "192.168.1.256",
            "192.168.1",
            "phone.local",
            "192.168.1.2:0",
            "192.168.1.2:70000",
            "172.32.0.1",
            "192.168.1.2:",
            "",
        ] {
            assert_eq!(parse_address(text), None, "{text}");
        }
    }

    #[test]
    fn paths_are_encoded_for_the_server() {
        assert_eq!(encode("a b/+&=é.flac"), "a%20b%2F%2B%26%3D%C3%A9.flac");
    }
}
