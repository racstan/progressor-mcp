//! Starting Progressor's background process when the dashboard does not answer.

use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// The port of a Progressor from before it could be changed.
const OLD_PORT: u16 = 4747;

/// The port in the text of `~/.progressor/port`.
fn port_in(text: &str) -> Option<u16> {
    text.trim().parse().ok().filter(|p| *p > 0)
}

/// The port Progressor answers on, read each time: it can be changed in Settings, and a new
/// computer's is chosen when Progressor first starts.
pub fn port() -> u16 {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    home.and_then(|h| fs::read_to_string(PathBuf::from(h).join(".progressor").join("port")).ok())
        .and_then(|text| port_in(&text))
        .unwrap_or(OLD_PORT)
}

/// Whether something answers on the dashboard's port.
pub fn dashboard_is_up() -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port()).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

/// The commands that start the background process, in the order to try them: the installed
/// `progressor-mcp`, then npx, which fetches it.
pub fn start_commands() -> Vec<Vec<&'static str>> {
    vec![
        vec!["progressor-mcp", "start", "--background"],
        vec!["npx", "-y", "progressor-mcp", "start", "--background"],
    ]
}

fn run(args: &[&str]) -> bool {
    // On Windows these are .cmd shims, so they go through cmd.
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd");
        c.arg("/c").args(args).creation_flags(0x0800_0000); // no console window
        c
    };
    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = Command::new(args[0]);
        c.args(&args[1..]);
        c
    };
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

/// Makes sure the dashboard answers: starts Progressor if it does not, and waits up to
/// `wait` for it. Returns whether it is up.
pub fn ensure_running(wait: Duration) -> bool {
    if dashboard_is_up() {
        return true;
    }
    for args in start_commands() {
        // A command that fails (say, progressor-mcp isn't installed) is not waited for.
        if !run(&args) {
            continue;
        }
        let end = Instant::now() + wait;
        while Instant::now() < end {
            if dashboard_is_up() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_kept_port() {
        assert_eq!(port_in("23682\n"), Some(23682));
        assert_eq!(port_in("0"), None);
        assert_eq!(port_in("not a port"), None);
    }

    /// The capability's addresses match the dashboard on any port, and no other site.
    #[test]
    fn notifications_are_allowed_on_any_port_of_this_computer() {
        use std::str::FromStr;
        use tauri::utils::acl::RemoteUrlPattern;
        let file: serde_json::Value = serde_json::from_str(include_str!("../capabilities/dashboard.json")).unwrap();
        let allowed: Vec<_> = file["remote"]["urls"].as_array().unwrap().iter().map(|u| RemoteUrlPattern::from_str(u.as_str().unwrap()).unwrap()).collect();
        let ok = |u: &str| allowed.iter().any(|p| p.test(&tauri::Url::parse(u).unwrap()));
        assert!(ok("http://localhost:4747/?project=a"));
        assert!(ok("http://localhost:23682/"));
        assert!(!ok("http://example.com:23682/"));
    }

    #[test]
    fn tries_the_installed_command_before_npx() {
        let c = start_commands();
        assert_eq!(c[0][0], "progressor-mcp");
        assert_eq!(c[1][0], "npx");
        assert!(c.iter().all(|a| a.contains(&"--background")));
    }
}
