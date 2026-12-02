//! The helper's own log, `sf4-net.log` in the folder the launcher and game log
//! to. It records what the game's log cannot see: which paths a game
//! connection opened, which one carried the game, and how a link ended. Two
//! files of at most `MAX_BYTES` each are kept. It names peers by their short
//! id and paths by kind, never an address, a key, a ticket or an invitation.
//! Nothing is written until `start` names a folder, so tests and the Linux
//! room host write nothing.
use std::{
    fmt, fs,
    io::{self, Write},
    net::IpAddr,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::Duration,
};

use iroh::{TransportAddr, endpoint::Connection};
use tokio::time::Instant;

pub const FILE: &str = "sf4-net.log";
/// The file before the current one; each rotation replaces it.
pub const PREVIOUS: &str = "sf4-net.1.log";
pub const MAX_BYTES: u64 = 512 * 1024;

static LOG: OnceLock<Mutex<RollingFile>> = OnceLock::new();

/// Opens the log in `directory`, which must exist. Only the first call counts.
pub fn start(directory: &Path) -> io::Result<()> {
    let file = RollingFile::open(directory, MAX_BYTES)?;
    let _ = LOG.set(Mutex::new(file));
    Ok(())
}

/// Whether `start` opened a log.
pub fn active() -> bool {
    LOG.get().is_some()
}

/// One line, stamped with the local time and this process's id.
pub fn write(message: fmt::Arguments) {
    let Some(log) = LOG.get() else {
        return;
    };
    let line = format!("[{}] [{}] {message}\n", Clock::now(), std::process::id());
    if let Ok(mut log) = log.lock() {
        log.write(&line);
    }
}

/// `format!`-style line in the helper log; nothing without one.
#[macro_export]
macro_rules! helper_log {
    ($($arg:tt)*) => {
        $crate::helper_log::write(format_args!($($arg)*))
    };
}

pub(crate) struct RollingFile {
    path: PathBuf,
    previous: PathBuf,
    file: Option<fs::File>,
    size: u64,
    limit: u64,
}

impl RollingFile {
    pub(crate) fn open(directory: &Path, limit: u64) -> io::Result<Self> {
        let path = directory.join(FILE);
        let file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)?;
        let size = file.metadata()?.len();
        Ok(Self {
            previous: directory.join(PREVIOUS),
            path,
            file: Some(file),
            size,
            limit,
        })
    }

    pub(crate) fn write(&mut self, line: &str) {
        if self.size + line.len() as u64 > self.limit {
            self.rotate();
        }
        if let Some(file) = &mut self.file
            && file.write_all(line.as_bytes()).is_ok()
        {
            self.size += line.len() as u64;
        }
    }

    /// Moves the current file over the previous one and starts a new one.
    /// Another game's helper may hold the file open; the move then fails and
    /// this file goes on, to try again after another `limit` bytes.
    fn rotate(&mut self) {
        self.file = None;
        let moved = fs::rename(&self.path, &self.previous).is_ok();
        let reopened = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path);
        self.file = reopened.ok();
        self.size = if moved {
            self.file
                .as_ref()
                .and_then(|file| file.metadata().ok())
                .map_or(0, |metadata| metadata.len())
        } else {
            0
        };
    }
}

/// A wall-clock time to the millisecond: local on Windows, as the game's
/// log, and UTC elsewhere.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) struct Clock {
    pub year: u32,
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
    pub milli: u32,
}

impl Clock {
    #[cfg(windows)]
    fn now() -> Self {
        use windows_sys::Win32::{Foundation::SYSTEMTIME, System::SystemInformation::GetLocalTime};
        // SAFETY: GetLocalTime only fills the structure it is given.
        let time = unsafe {
            let mut time: SYSTEMTIME = std::mem::zeroed();
            GetLocalTime(&mut time);
            time
        };
        Self {
            year: time.wYear.into(),
            month: time.wMonth.into(),
            day: time.wDay.into(),
            hour: time.wHour.into(),
            minute: time.wMinute.into(),
            second: time.wSecond.into(),
            milli: time.wMilliseconds.into(),
        }
    }

    #[cfg(not(windows))]
    fn now() -> Self {
        let since = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        Self::utc(since)
    }

    /// The UTC calendar time `since` the Unix epoch (Howard Hinnant's
    /// days-to-civil).
    #[cfg_attr(windows, allow(dead_code))]
    pub(crate) fn utc(since: Duration) -> Self {
        let seconds = since.as_secs();
        let days = (seconds / 86_400) as i64 + 719_468;
        let era = days.div_euclid(146_097);
        let of_era = days.rem_euclid(146_097);
        let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
        let day_of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
        let shifted_month = (5 * day_of_year + 2) / 153;
        let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
        let month = if shifted_month < 10 {
            shifted_month + 3
        } else {
            shifted_month - 9
        };
        let year = year_of_era + era * 400 + i64::from(month <= 2);
        let of_day = seconds % 86_400;
        Self {
            year: year as u32,
            month: month as u32,
            day: day as u32,
            hour: (of_day / 3600) as u32,
            minute: (of_day / 60 % 60) as u32,
            second: (of_day % 60) as u32,
            milli: since.subsec_millis(),
        }
    }
}

impl fmt::Display for Clock {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}",
            self.year, self.month, self.day, self.hour, self.minute, self.second, self.milli
        )
    }
}

/// A path's kind, never its address: "direct ipv4 lan", "direct ipv6
/// public", "relay:eu".
pub(crate) fn describe(remote: &TransportAddr) -> String {
    match remote {
        TransportAddr::Ip(address) => {
            let family = if address.is_ipv4() { "ipv4" } else { "ipv6" };
            format!("direct {family} {}", scope(address.ip()))
        }
        TransportAddr::Relay(relay) => format!("relay:{}", crate::invite::relay_name(relay)),
        _ => "other".into(),
    }
}

/// Which kind of network an address is on.
pub(crate) fn scope(address: IpAddr) -> &'static str {
    let address = match address {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        v4 => v4,
    };
    match address {
        IpAddr::V4(v4) if v4.is_loopback() => "loopback",
        IpAddr::V4(v4) if v4.is_private() => "lan",
        IpAddr::V4(v4) if v4.is_link_local() => "link",
        // RFC 6598 shared address space, which carrier-grade NAT uses.
        IpAddr::V4(v4) if v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 64 => "cgnat",
        IpAddr::V4(_) => "public",
        IpAddr::V6(v6) if v6.is_loopback() => "loopback",
        IpAddr::V6(v6) if v6.is_unique_local() => "lan",
        IpAddr::V6(v6) if v6.is_unicast_link_local() => "link",
        IpAddr::V6(_) => "public",
    }
}

/// At most `max` lines per `window`; the next line let through after a full
/// window says how many were left out.
pub(crate) struct Limit {
    window: Duration,
    max: u32,
    started: Option<Instant>,
    used: u32,
    suppressed: u32,
}

impl Limit {
    pub(crate) fn new(window: Duration, max: u32) -> Self {
        Self {
            window,
            max,
            started: None,
            used: 0,
            suppressed: 0,
        }
    }

    /// `Some(left out before it)` when a line at `now` may be written.
    pub(crate) fn admit(&mut self, now: Instant) -> Option<u32> {
        if self
            .started
            .is_none_or(|started| now.duration_since(started) >= self.window)
        {
            self.started = Some(now);
            self.used = 0;
        }
        if self.used >= self.max {
            self.suppressed += 1;
            return None;
        }
        self.used += 1;
        Some(std::mem::take(&mut self.suppressed))
    }
}

/// Path events of one game connection: at most this many lines a minute.
const PATH_LINES_PER_MINUTE: u32 = 30;

/// Logs `connection`'s path events (opened, selected, closed) until it
/// closes: holepunching and every move between relay and direct during the
/// game. Nothing is spawned without a log.
pub(crate) fn watch_paths(connection: &Connection, tag: String) {
    use iroh::endpoint::PathEvent;
    use n0_future::StreamExt;
    if !active() {
        return;
    }
    let mut events = connection.path_events();
    let watched = connection.clone();
    tokio::spawn(async move {
        let mut limit = Limit::new(Duration::from_secs(60), PATH_LINES_PER_MINUTE);
        while let Some(event) = events.next().await {
            let line = match &event {
                PathEvent::Opened { remote_addr, .. } => {
                    format!("path opened {}", describe(remote_addr))
                }
                PathEvent::Selected {
                    id, remote_addr, ..
                } => {
                    let rtt = watched
                        .paths()
                        .get(*id)
                        .map_or(0, |path| path.rtt().as_millis());
                    format!("path selected {} rtt={rtt}ms", describe(remote_addr))
                }
                PathEvent::Closed {
                    remote_addr,
                    last_stats,
                    ..
                } => format!(
                    "path closed {} rtt={}ms lost={} congestion={} sent={} received={}",
                    describe(remote_addr),
                    last_stats.rtt.as_millis(),
                    last_stats.lost_packets,
                    last_stats.congestion_events,
                    last_stats.udp_tx.datagrams,
                    last_stats.udp_rx.datagrams
                ),
                PathEvent::Lagged { missed, .. } => format!("path events missed={missed}"),
                _ => continue,
            };
            match limit.admit(Instant::now()) {
                Some(0) => crate::helper_log!("{tag}: {line}"),
                Some(left_out) => {
                    crate::helper_log!("{tag}: {line} ({left_out} earlier path lines left out)")
                }
                None => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    #[test]
    fn the_file_rotates_into_one_previous_file() {
        let directory = std::env::temp_dir().join(format!("sf4-net-log-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).unwrap();
        let mut log = RollingFile::open(&directory, 100).unwrap();
        let line = format!("{}\n", "a".repeat(39));
        for _ in 0..2 {
            log.write(&line);
        }
        assert!(!directory.join(PREVIOUS).exists());
        log.write(&line);
        log.write("b\n");
        assert_eq!(
            fs::read_to_string(directory.join(PREVIOUS)).unwrap(),
            line.repeat(2)
        );
        assert_eq!(
            fs::read_to_string(directory.join(FILE)).unwrap(),
            format!("{line}b\n")
        );
        for _ in 0..6 {
            log.write(&line);
        }
        let total: u64 = fs::read_dir(&directory)
            .unwrap()
            .map(|entry| entry.unwrap().metadata().unwrap().len())
            .sum();
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 2);
        assert!(total <= 200, "{total}");
        // A reopened log goes on from the size it finds.
        drop(log);
        let reopened = RollingFile::open(&directory, 100).unwrap();
        assert_eq!(
            reopened.size,
            fs::metadata(directory.join(FILE)).unwrap().len()
        );
        fs::remove_dir_all(&directory).unwrap();
    }

    #[test]
    fn utc_calendar_and_format() {
        // 2026-12-02 21:18:17.016 UTC.
        let clock = Clock::utc(Duration::from_millis(1_796_246_297_016));
        assert_eq!(clock.to_string(), "2026-12-02 21:18:17.016");
        assert_eq!(
            Clock::utc(Duration::ZERO).to_string(),
            "1970-01-01 00:00:00.000"
        );
        // A leap day.
        let leap = Clock::utc(Duration::from_secs(1_709_164_800));
        assert_eq!((leap.year, leap.month, leap.day), (2024, 2, 29));
    }

    #[test]
    fn paths_are_named_by_kind_never_by_address() {
        let lan = TransportAddr::Ip((Ipv4Addr::new(192, 168, 0, 12), 50_000).into());
        assert_eq!(describe(&lan), "direct ipv4 lan");
        let public = TransportAddr::Ip((Ipv4Addr::new(81, 2, 3, 4), 50_000).into());
        assert_eq!(describe(&public), "direct ipv4 public");
        let v6 = TransportAddr::Ip((Ipv6Addr::new(0x2a02, 1, 2, 3, 4, 5, 6, 7), 1).into());
        assert_eq!(describe(&v6), "direct ipv6 public");
        let relay = crate::invite::relay_map().urls::<Vec<_>>().remove(0);
        let name = crate::invite::relay_name(&relay);
        assert_eq!(
            describe(&TransportAddr::Relay(relay)),
            format!("relay:{name}")
        );
        assert_eq!(scope(Ipv4Addr::new(100, 72, 1, 1).into()), "cgnat");
        assert_eq!(scope(Ipv4Addr::new(100, 128, 1, 1).into()), "public");
        assert_eq!(scope(Ipv4Addr::new(169, 254, 1, 1).into()), "link");
        assert_eq!(scope("fd00::1".parse().unwrap()), "lan");
        assert_eq!(scope("fe80::1".parse().unwrap()), "link");
        assert_eq!(scope("::ffff:10.0.0.1".parse().unwrap()), "lan");
    }

    #[test]
    fn a_burst_is_cut_and_the_next_window_says_how_much() {
        let start = Instant::now();
        let mut limit = Limit::new(Duration::from_secs(60), 3);
        let admitted: Vec<_> = (0..10).map(|_| limit.admit(start)).collect();
        assert_eq!(admitted[..3], [Some(0), Some(0), Some(0)]);
        assert!(admitted[3..].iter().all(Option::is_none));
        assert_eq!(limit.admit(start + Duration::from_secs(59)), None);
        assert_eq!(limit.admit(start + Duration::from_secs(60)), Some(8));
        assert_eq!(limit.admit(start + Duration::from_secs(61)), Some(0));
    }
}
