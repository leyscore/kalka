//! A layer's dev resources (`importDevResources`): the web links Figma's record keeps for
//! developers, named after the link when unnamed.

use super::record::Record;
use crate::json::Json;

/// Whether the URL parser would read `url` as an `http:` or `https:` address with a host, as
/// `isDevResourceURL` asks. The checks follow the WHATWG URL parser for special schemes: tabs
/// and newlines are ignored, surrounding control characters and spaces trimmed, any slashes
/// after the scheme skipped, and the host must be non-empty, free of forbidden characters and
/// followed by a valid port, if any.
pub fn is_dev_resource_url(url: &str) -> bool {
    let cleaned: String = url
        .trim_matches(|ch: char| ch <= ' ')
        .chars()
        .filter(|ch| !matches!(ch, '\t' | '\n' | '\r'))
        .collect();
    let Some((scheme, rest)) = cleaned.split_once(':') else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }
    let rest = rest.trim_start_matches(['/', '\\']);
    let authority = rest.split(['/', '\\', '?', '#']).next().unwrap_or_default();
    let host_and_port = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    let (host, port) = if host_and_port.starts_with('[') {
        match host_and_port.find(']') {
            Some(end) => (&host_and_port[..=end], &host_and_port[end + 1..]),
            None => return false,
        }
    } else {
        match host_and_port.find(':') {
            Some(colon) => (&host_and_port[..colon], &host_and_port[colon..]),
            None => (host_and_port, ""),
        }
    };
    let port_valid = match port.strip_prefix(':') {
        None => port.is_empty(),
        Some(digits) => {
            digits.chars().all(|ch| ch.is_ascii_digit())
                && digits
                    .parse::<u64>()
                    .map_or(digits.is_empty(), |n| n <= 65535)
        }
    };
    let host_valid = if host.starts_with('[') {
        host.len() > 2
            && host[1..host.len() - 1]
                .chars()
                .all(|ch| ch.is_ascii_hexdigit() || matches!(ch, ':' | '.'))
    } else {
        !host.is_empty()
            && !host.chars().any(|ch| {
                ch <= ' '
                    || ch == '\u{7f}'
                    || matches!(
                        ch,
                        '#' | '%'
                            | '/'
                            | ':'
                            | '<'
                            | '>'
                            | '?'
                            | '@'
                            | '['
                            | '\\'
                            | ']'
                            | '^'
                            | '|'
                    )
            })
    };
    port_valid && host_valid
}

pub fn write(json: &mut Json, record: &Record) {
    let Some(links) = record
        .get("developerRelatedLinks")
        .and_then(|value| value.items())
    else {
        return;
    };
    let resources: Vec<(&str, &str)> = links
        .filter_map(|link| {
            let link = link.object()?;
            let url = link.get("linkUrl")?.text()?;
            if url.is_empty() || !is_dev_resource_url(url) {
                return None;
            }
            let name = link
                .get("linkName")
                .and_then(|name| name.text())
                .unwrap_or_default();
            Some((name, url))
        })
        .collect();
    // A layer without any keeps the field unset.
    if resources.is_empty() {
        return;
    }
    json.key("devResources").begin_array();
    for (name, url) in resources {
        json.begin_object()
            .key("name")
            .string(name)
            .key("url")
            .string(url)
            .end_object();
    }
    json.end_array();
}

#[cfg(test)]
mod tests {
    use super::is_dev_resource_url;

    #[test]
    fn accepts_web_addresses_only() {
        for url in [
            "https://example.com",
            "HTTP://example.com:8080/a?b#c",
            " https:example.com",
            "https://user:pass@host/x",
            "http://[::1]/",
        ] {
            assert!(is_dev_resource_url(url), "{url}");
        }
        for url in [
            "ftp://example.com",
            "https://",
            "https://exa mple.com",
            "https://host:99999",
            "mailto:a@b.c",
            "example.com",
        ] {
            assert!(!is_dev_resource_url(url), "{url}");
        }
    }
}
