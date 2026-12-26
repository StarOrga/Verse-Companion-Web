//! Which list the gallery rotation runs on, and when it is asked for again.
//!
//! Pure decisions, no Win32 and no network: `main.rs` does the requests and hands
//! the answers in. A request that FAILED (`None`) and one that answered "nothing"
//! (`Some` of an empty list) are different things here. Treating them alike is
//! what once pinned the whole gallery over a narrowed selection until the next
//! start, after a single dropped connection.

use std::time::Duration;

/// How long a good list is used before it is fetched again. The app runs for
/// weeks; without this, art published meanwhile never appears.
pub const REFRESH: Duration = Duration::from_secs(3 * 60 * 60);
/// How soon a failed request is repeated while something else is on show.
pub const RETRY: Duration = Duration::from_secs(5 * 60);

/// Whether a list is what the user picked, or the full gallery in its place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Selected,
    Fallback,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Listing {
    pub urls: Vec<String>,
    pub kind: Kind,
    /// When to ask again.
    pub next: Duration,
}

/// Turn the answers into the next list. `None` = nothing new was learned: keep the
/// current list and ask again after [`RETRY`].
///
/// `selection` is the answer for the configured selection, `gallery` fetches the
/// full gallery and is only called when the selection cannot be shown; the plain
/// "all images" selection passes the gallery itself as `selection`.
pub fn decide(
    selection: Option<Vec<String>>,
    have_list: bool,
    gallery: impl FnOnce() -> Option<Vec<String>>,
) -> Option<Listing> {
    let failed = selection.is_none();
    if let Some(urls) = selection.filter(|u| !u.is_empty()) {
        return Some(Listing { urls, kind: Kind::Selected, next: REFRESH });
    }
    if failed && have_list {
        return None;
    }
    let urls = gallery().filter(|u| !u.is_empty())?;
    Some(Listing { urls, kind: Kind::Fallback, next: if failed { RETRY } else { REFRESH } })
}

/// The order after a refresh: what is new comes first, then the rest goes on from
/// where the rotation stood (`shown` images of `old` were already handed out), so a
/// refresh neither repeats the images just seen nor hides the new ones behind a
/// full round.
pub fn merge(old: &[String], shown: usize, fresh: Vec<String>) -> Vec<String> {
    let at = if old.is_empty() { 0 } else { shown % old.len() };
    let mut out: Vec<String> = fresh.iter().filter(|u| !old.contains(u)).cloned().collect();
    out.extend(old[at..].iter().chain(&old[..at]).filter(|u| fresh.contains(u)).cloned());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }
    fn no_gallery() -> Option<Vec<String>> {
        panic!("the gallery must not be asked for")
    }

    #[test]
    fn a_selection_with_images_is_shown_and_refreshed_later() {
        let l = decide(Some(v(&["a"])), true, no_gallery).unwrap();
        assert_eq!((l.kind, l.next), (Kind::Selected, REFRESH));
    }

    #[test]
    fn a_failed_selection_shows_the_gallery_but_is_retried_soon() {
        let l = decide(None, false, || Some(v(&["g"]))).unwrap();
        assert_eq!((l.urls, l.kind, l.next), (v(&["g"]), Kind::Fallback, RETRY));
    }

    #[test]
    fn a_failure_never_replaces_a_list_that_works() {
        assert_eq!(decide(None, true, no_gallery), None);
    }

    #[test]
    fn an_empty_selection_is_an_answer_not_a_failure() {
        let l = decide(Some(Vec::new()), true, || Some(v(&["g"]))).unwrap();
        assert_eq!((l.kind, l.next), (Kind::Fallback, REFRESH));
    }

    #[test]
    fn nothing_reachable_means_nothing_new() {
        assert_eq!(decide(None, false, || None), None);
        assert_eq!(decide(Some(Vec::new()), false, || Some(Vec::new())), None);
    }

    #[test]
    fn new_images_come_first_and_the_round_goes_on() {
        // a and b were shown; n is new, c is gone.
        assert_eq!(merge(&v(&["a", "b", "c", "d"]), 2, v(&["n", "a", "b", "d"])), v(&["n", "d", "a", "b"]));
        // Nothing new: the order simply continues, also past a full round.
        assert_eq!(merge(&v(&["a", "b", "c"]), 4, v(&["a", "b", "c"])), v(&["b", "c", "a"]));
        assert_eq!(merge(&[], 0, v(&["a", "b"])), v(&["a", "b"]));
    }
}
