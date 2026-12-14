//! Whether a paired computer answers, for the phone app's can't-reach screen.

use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

/// The host and port a dashboard link points at: its own port, else 80 for http and 443 for https.
/// None when it is not an http(s) link.
pub fn host_and_port(link: &str) -> Option<(String, u16)> {
    let url = tauri::Url::parse(link.trim()).ok()?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return None;
    }
    let host = url.host_str()?.trim_matches(|c| c == '[' || c == ']').to_string();
    Some((host, url.port_or_known_default()?))
}

/// Whether something answers at the link's address within `wait`.
pub fn answers(link: &str, wait: Duration) -> bool {
    let Some((host, port)) = host_and_port(link) else { return false };
    let Ok(addrs) = (host.as_str(), port).to_socket_addrs() else { return false };
    addrs.into_iter().any(|a| TcpStream::connect_timeout(&a, wait).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn reads_the_address_of_a_sign_in_link() {
        assert_eq!(host_and_port("http://192.168.1.20:4747/pair?key=abc"), Some(("192.168.1.20".into(), 4747)));
        assert_eq!(host_and_port(" https://desk.tail1234.ts.net/ "), Some(("desk.tail1234.ts.net".into(), 443)));
        assert_eq!(host_and_port("http://desk.local/"), Some(("desk.local".into(), 80)));
        assert_eq!(host_and_port("http://[fd7a::1]:4747/"), Some(("fd7a::1".into(), 4747)));
    }

    #[test]
    fn refuses_what_is_not_a_web_address() {
        assert_eq!(host_and_port("file:///etc/passwd"), None);
        assert_eq!(host_and_port("javascript:alert(1)"), None);
        assert_eq!(host_and_port("not a link"), None);
    }

    #[test]
    fn tells_a_listening_port_from_a_closed_one() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(answers(&format!("http://127.0.0.1:{port}/"), Duration::from_secs(1)));
        drop(listener);
        assert!(!answers(&format!("http://127.0.0.1:{port}/"), Duration::from_millis(500)));
        assert!(!answers("nonsense", Duration::from_millis(100)));
    }
}
