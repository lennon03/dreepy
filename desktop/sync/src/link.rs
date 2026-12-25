//! The lasting link with the phone (`docs/next/LINK.md`): pairing, sealed requests and finding the phone again. The phone's
//! end is `android/.../link/LinkServer.java`: keep them in step.

use std::{
    io::{Read, Write},
    net::{SocketAddr, TcpStream, UdpSocket},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use aes_gcm::{
    Aes256Gcm, KeyInit,
    aead::{Aead, Payload},
};
use anyhow::{Context, Result, anyhow, bail};
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, Mac};
use p256::{PublicKey, ecdh::EphemeralSecret, elliptic_curve::sec1::ToEncodedPoint};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

pub const LINK_PORT: u16 = 47820;
pub const DISCOVERY_PORT: u16 = 47821;
const MAX_ANSWER: u64 = 16 * 1024 * 1024;

/// What pairing leaves on this side.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Keys {
    /// How both sides call this pairing (16 hex digits).
    pub peer: String,
    /// Computer to phone, and back.
    pub send: String,
    pub receive: String,
}

fn hmac(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("any length");
    mac.update(data);
    mac.finalize().into_bytes().into()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What the computer promises before it sees the phone's key, so that nobody in between can steer the number shown.
pub fn commitment(public: &[u8], nonce: &[u8], name: &str) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(public);
    h.update(nonce);
    h.update(name.as_bytes());
    h.finalize().into()
}

/// The keys both sides get, and the six digits both show.
pub fn derive(
    shared: &[u8],
    computer: (&[u8], &[u8]),
    phone: (&[u8], &[u8]),
    name: &str,
) -> (Keys, u32) {
    let mut h = Sha256::new();
    h.update(b"dreepy-link-v1");
    for part in [computer.0, computer.1, phone.0, phone.1, name.as_bytes()] {
        h.update(part);
    }
    let transcript: [u8; 32] = h.finalize().into();
    let root = hmac(&transcript, shared);
    let number = hmac(&root, b"sas");
    let keys = Keys {
        peer: hex(&Sha256::digest(transcript)[..8]),
        send: hex(&hmac(&root, b"c2s")),
        receive: hex(&hmac(&root, b"s2c")),
    };
    (keys, u32::from_be_bytes(number[..4].try_into().expect("four")) % 1_000_000)
}

fn cipher(key_hex: &str) -> Result<Aes256Gcm> {
    let key: Vec<u8> = (0..key_hex.len() / 2)
        .map(|i| u8::from_str_radix(key_hex.get(2 * i..2 * i + 2).unwrap_or("zz"), 16))
        .collect::<Result<_, _>>()
        .context("the pairing is damaged")?;
    Aes256Gcm::new_from_slice(&key).map_err(|_| anyhow!("the pairing is damaged"))
}

/// nonce (12 random bytes) followed by AES-256-GCM of `plain`, bound to `aad`.
pub fn seal(key_hex: &str, aad: &str, plain: &[u8]) -> Result<Vec<u8>> {
    let mut nonce = [0u8; 12];
    getrandom::fill(&mut nonce).map_err(|e| anyhow!("no random numbers: {e}"))?;
    let sealed = cipher(key_hex)?
        .encrypt((&nonce).into(), Payload { msg: plain, aad: aad.as_bytes() })
        .map_err(|_| anyhow!("could not seal"))?;
    Ok([nonce.as_slice(), &sealed].concat())
}

pub fn open(key_hex: &str, aad: &str, sealed: &[u8]) -> Result<Vec<u8>> {
    if sealed.len() < 28 {
        bail!("too short");
    }
    let nonce: [u8; 12] = sealed[..12].try_into()?;
    cipher(key_hex)?
        .decrypt((&nonce).into(), Payload { msg: &sealed[12..], aad: aad.as_bytes() })
        .map_err(|_| anyhow!("the answer is not from the paired phone"))
}

/// One POST; gives the status and the body.
fn post(address: SocketAddr, path: &str, headers: &str, body: &[u8], patience: Duration) -> Result<(u16, Vec<u8>)> {
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(5))?;
    stream.set_read_timeout(Some(patience))?;
    stream.set_write_timeout(Some(Duration::from_secs(20)))?;
    let head = format!(
        "POST {path} HTTP/1.1\r\nHost: {address}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    let mut all = Vec::new();
    stream.take(MAX_ANSWER).read_to_end(&mut all)?;
    let split = all.windows(4).position(|w| w == b"\r\n\r\n").context("no answer")?;
    let status = std::str::from_utf8(&all[..split])?
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .context("no status")?;
    Ok((status, all[split + 4..].to_vec()))
}

/// Pairing messages are lines of `name=value`.
fn fields(body: &[u8]) -> std::collections::HashMap<String, String> {
    String::from_utf8_lossy(body)
        .lines()
        .filter_map(|l| l.split_once('=').map(|(a, b)| (a.to_string(), b.to_string())))
        .collect()
}

#[derive(Debug, Clone)]
pub struct Paired {
    pub keys: Keys,
    pub phone_id: String,
    pub phone_name: String,
}

/// Pairs with a phone that has its pairing window open. `show` gets the six digits to compare with the phone's, then this
/// waits until the user there answers. `stop` gives up.
pub fn pair(address: SocketAddr, name: &str, show: impl FnOnce(u32), stop: &dyn Fn() -> bool) -> Result<Paired> {
    let name: String = name.chars().filter(|c| !c.is_control()).take(40).collect();
    let secret = EphemeralSecret::random(&mut p256::elliptic_curve::rand_core::OsRng);
    let public = secret.public_key().to_encoded_point(false).as_bytes().to_vec();
    let mut nonce = [0u8; 32];
    getrandom::fill(&mut nonce).map_err(|e| anyhow!("no random numbers: {e}"))?;
    let ask = |path: &str, body: String| -> Result<std::collections::HashMap<String, String>> {
        let (status, answer) = post(address, path, "", body.as_bytes(), Duration::from_secs(10))?;
        match status {
            200 => Ok(fields(&answer)),
            403 => bail!("The phone is not waiting for a pairing. Open \"Pair a computer\" on the phone first."),
            429 => bail!("Too many tries. Start pairing again on the phone."),
            _ => bail!("The phone refused (HTTP {status})."),
        }
    };
    let commit = STANDARD.encode(commitment(&public, &nonce, &name));
    let hello = ask("/pair/hello", format!("commit={commit}\n"))?;
    let get = |k: &str| hello.get(k).cloned().with_context(|| format!("the phone sent no {k}"));
    let session = get("session")?;
    let phone_public = STANDARD.decode(get("pub")?)?;
    let phone_nonce = STANDARD.decode(get("nonce")?)?;
    let their = PublicKey::from_sec1_bytes(&phone_public).map_err(|_| anyhow!("the phone's key is not a key"))?;
    let shared = secret.diffie_hellman(&their);
    let (keys, number) = derive(shared.raw_secret_bytes(), (&public, &nonce), (&phone_public, &phone_nonce), &name);
    ask(
        "/pair/reveal",
        format!("session={session}\npub={}\nnonce={}\nname={name}\n", STANDARD.encode(&public), STANDARD.encode(nonce)),
    )?;
    show(number);
    let until = Instant::now() + Duration::from_secs(120);
    while Instant::now() < until && !stop() {
        match ask("/pair/status", format!("session={session}\n"))?.get("state").map(String::as_str) {
            Some("accepted") => {
                return Ok(Paired { keys, phone_id: get("id")?, phone_name: get("name")? });
            }
            Some("waiting") => std::thread::sleep(Duration::from_millis(700)),
            _ => bail!("Refused on the phone."),
        }
    }
    bail!("No answer on the phone.")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkTrouble {
    /// Not reachable now: try again later.
    Away,
    /// The phone no longer knows this pairing.
    Unpaired,
}

impl std::fmt::Display for LinkTrouble {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            LinkTrouble::Away => "The phone is not reachable.",
            LinkTrouble::Unpaired => "The phone no longer knows this computer. Pair again.",
        })
    }
}
impl std::error::Error for LinkTrouble {}

/// The counter every request carries: never the same or smaller twice.
fn counter(last: u64) -> u64 {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    now.max(last + 1)
}

/// A paired phone.
#[derive(Debug, Clone)]
pub struct Link {
    pub address: SocketAddr,
    pub keys: Keys,
    last: std::sync::Arc<std::sync::Mutex<u64>>,
}

impl Link {
    pub fn new(address: SocketAddr, keys: Keys) -> Self {
        Link { address, keys, last: Default::default() }
    }

    /// Sends `message` sealed and gives the phone's sealed answer.
    pub fn request(&self, message: &Value, patience: Duration) -> Result<Value> {
        for attempt in 0..2 {
            let t = {
                let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
                *last = counter(*last);
                *last
            };
            let mut plain = t.to_be_bytes().to_vec();
            serde_json::to_writer(&mut plain, message)?;
            let body = seal(&self.keys.send, &format!("dreepy-link c2s {}", self.keys.peer), &plain)?;
            let header = format!("x-dreepy-peer: {}\r\n", self.keys.peer);
            let (status, answer) =
                post(self.address, "/link", &header, &body, patience).map_err(|_| LinkTrouble::Away)?;
            match status {
                200 => {
                    let aad = format!("dreepy-link s2c {} {t}", self.keys.peer);
                    return Ok(serde_json::from_slice(&open(&self.keys.receive, &aad, &answer)?)?);
                }
                401 => return Err(LinkTrouble::Unpaired.into()),
                // our clock went back: go on from what the phone has seen
                409 if attempt == 0 => {
                    let seen = fields(&answer).get("last").and_then(|s| s.parse().ok()).unwrap_or(0u64);
                    let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
                    *last = seen.max(*last);
                }
                _ => bail!("The phone could not do that (HTTP {status})."),
            }
        }
        bail!("The phone refused the request.")
    }

    /// Asks the network where the phone is now (its address changes). Nothing secret is sent, and what comes back is only an
    /// address to try: a request there still has to open with the pairing's key.
    pub fn find(&self) -> Option<SocketAddr> {
        let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
        socket.set_broadcast(true).ok()?;
        socket.set_read_timeout(Some(Duration::from_millis(700))).ok()?;
        let asked = [b"DRLK".as_slice(), self.keys.peer.as_bytes()].concat();
        socket.send_to(&asked, ("255.255.255.255", DISCOVERY_PORT)).ok()?;
        let mut answer = [0u8; 64];
        let (n, from) = socket.recv_from(&mut answer).ok()?;
        (n == asked.len() + 2 && answer[..asked.len()] == asked[..]).then(|| {
            let port = u16::from_be_bytes([answer[n - 2], answer[n - 1]]);
            SocketAddr::new(from.ip(), port)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The same numbers as `LinkCryptoTest` on the phone.
    #[test]
    fn keys_and_number_are_the_ones_the_phone_gets() {
        let (keys, number) = derive(&[7; 32], (&[1; 65], &[2; 32]), (&[3; 65], &[4; 32]), "Desk");
        println!("{keys:?} {number}");
        assert_eq!(keys.peer.len(), 16);
        assert_ne!(keys.send, keys.receive);
        assert!(number < 1_000_000);
    }

    #[test]
    fn sealed_messages_open_only_with_the_key_and_their_place() {
        let key = "11".repeat(32);
        let sealed = seal(&key, "c2s a", b"hello").unwrap();
        assert_eq!(open(&key, "c2s a", &sealed).unwrap(), b"hello");
        assert!(open(&key, "c2s b", &sealed).is_err());
        assert!(open(&"22".repeat(32), "c2s a", &sealed).is_err());
        let mut touched = sealed.clone();
        *touched.last_mut().unwrap() ^= 1;
        assert!(open(&key, "c2s a", &touched).is_err());
    }
}

/// Against the phone's real server (`LinkServer.java`) run on this computer: `desktop/sync/link-test.sh`.
#[cfg(test)]
mod with_the_phones_server {
    use super::*;

    #[test]
    fn pairs_and_talks() {
        let Ok(address) = std::env::var("DREEPY_LINK_PHONE") else { return };
        let address: SocketAddr = address.parse().unwrap();
        let mut number = 0;
        let paired = pair(address, "Desk", |n| number = n, &|| false).unwrap();
        println!("number {number:06}");
        assert_eq!(paired.phone_name, "Test phone");
        let link = Link::new(address, paired.keys.clone());
        let patience = Duration::from_secs(10);
        let ask = serde_json::json!({"op": "echo", "text": "Björk"});
        for _ in 0..3 {
            assert_eq!(link.request(&ask, patience).unwrap()["text"], "Björk");
        }
        // a computer whose clock went back catches up
        let again = Link::new(address, paired.keys.clone());
        *again.last.lock().unwrap() = 0;
        assert!(again.request(&ask, patience).is_ok());
        // no key, no answer
        let mut wrong = paired.keys.clone();
        wrong.send = "00".repeat(32);
        assert_eq!(
            Link::new(address, wrong).request(&ask, patience).unwrap_err().downcast_ref::<LinkTrouble>(),
            Some(&LinkTrouble::Unpaired)
        );
    }
}
