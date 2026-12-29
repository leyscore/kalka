// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Asking a bucket: any storage that speaks as Amazon's S3. Requests are signed with the person's key
//! (AWS Signature Version 4), which never travels itself.
use crate::{Ask, Verb};
use aws_lc_rs::{digest, hmac};
use std::fmt::Write;
use kalka_here::{SystemTime, UNIX_EPOCH};

/// A bucket and what opens it. It has no `Debug`, so that no key ends in a log.
#[derive(Clone)]
pub struct Bucket {
    /// Of the service, without the bucket: `https://s3.eu-west-3.amazonaws.com`.
    pub address: String,
    pub name: String,
    /// Empty for the one the address says.
    pub region: String,
    pub key: String,
    pub secret: String,
}

impl Bucket {
    /// Something to ask of the object of this name, or of the bucket itself when it is empty.
    pub fn ask(&self, verb: Verb, object: &str, query: &[(&str, &str)], body: Vec<u8>) -> Ask {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        self.signed(verb, object, query, body, now)
    }
    fn signed(&self, verb: Verb, object: &str, query: &[(&str, &str)], body: Vec<u8>, now: u64) -> Ask {
        let address = self.address.trim_end_matches('/');
        let (host, base) = match address.split_once("://").map_or(address, |a| a.1) {
            a if a.contains('/') => a.split_at(a.find('/').unwrap_or(a.len())),
            a => (a, ""),
        };
        let mut path = base.to_string();
        for part in std::iter::once(self.name.as_str()).filter(|n| !n.is_empty()).chain(object.split('/').filter(|_| !object.is_empty())) {
            path.push('/');
            path.push_str(&encoded(part))
        }
        if path.is_empty() {
            path.push('/')
        }
        let mut query: Vec<String> = query.iter().map(|(k, v)| format!("{}={}", encoded(k), encoded(v))).collect();
        query.sort();
        let query = query.join("&");

        let at = stamp(now);
        let day = &at[..8];
        let sum = hex(digest::digest(&digest::SHA256, &body).as_ref());
        let region = if self.region.is_empty() { region_of(host) } else { self.region.clone() };
        let names = "host;x-amz-content-sha256;x-amz-date";
        // A host is signed as it is sent: without the port the scheme has anyway.
        let host = host.strip_suffix(if address.starts_with("http://") { ":80" } else { ":443" }).unwrap_or(host);
        let request = format!("{verb}\n{path}\n{query}\nhost:{host}\nx-amz-content-sha256:{sum}\nx-amz-date:{at}\n\n{names}\n{sum}");
        let scope = format!("{day}/{region}/s3/aws4_request");
        let words = format!("AWS4-HMAC-SHA256\n{at}\n{scope}\n{}", hex(digest::digest(&digest::SHA256, request.as_bytes()).as_ref()));
        let mut key = format!("AWS4{}", self.secret).into_bytes();
        for part in [day, &region, "s3", "aws4_request", &words] {
            key = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, &key), part.as_bytes()).as_ref().to_vec()
        }
        let proof = format!("AWS4-HMAC-SHA256 Credential={}/{scope},SignedHeaders={names},Signature={}", self.key, hex(&key));

        let scheme = address.split_once("://").map_or("https", |a| a.0);
        let end = if query.is_empty() { String::new() } else { format!("?{query}") };
        let mut ask = Ask::new(verb, format!("{scheme}://{host}{path}{end}")).header("x-amz-date", at.clone()).header("x-amz-content-sha256", sum).secret("authorization", proof);
        if !body.is_empty() {
            ask = ask.body("application/octet-stream", body)
        }
        ask
    }
}

/// The region an address names, so that people rarely have to know it.
fn region_of(host: &str) -> String {
    let host = host.split(':').next().unwrap_or(host).to_ascii_lowercase();
    if host.ends_with(".r2.cloudflarestorage.com") {
        return "auto".into();
    }
    for tail in [".backblazeb2.com", ".amazonaws.com"] {
        let Some(s) = host.strip_suffix(tail) else { continue };
        // `s3.eu-west-1`, `s3-eu-west-1`, or a bucket before either.
        let r = s.rsplit_once(".s3").map_or(s.strip_prefix("s3").unwrap_or(""), |a| a.1);
        let r = r.trim_start_matches(['.', '-']);
        if !r.is_empty() && !r.contains('.') {
            return r.into();
        }
    }
    // A server of one's own signs with any region, as long as there is one.
    "us-east-1".into()
}

/// As S3 wants the parts of an address: all but letters, digits and `-._~` as `%XX`.
pub fn encoded(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(b as char),
            _ => _ = write!(out, "%{b:02X}"),
        }
    }
    out
}
fn hex(b: &[u8]) -> String {
    b.iter().fold(String::new(), |mut s, b| {
        _ = write!(s, "{b:02x}");
        s
    })
}
/// `20130524T000000Z`, from the seconds since 1970.
pub(crate) fn stamp(at: u64) -> String {
    let (days, s) = ((at / 86_400) as i64, at % 86_400);
    // Days since the first of March of the year 0, where a leap day is the last of its year.
    let z = days + 719_468;
    let era = z / 146_097;
    let of_era = z % 146_097;
    let year = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year + year / 4 - year / 100);
    let m = (5 * of_year + 2) / 153;
    let day = of_year - (153 * m + 2) / 5 + 1;
    let month = if m < 10 { m + 3 } else { m - 9 };
    let year = year + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}T{:02}{:02}{:02}Z", s / 3600, s / 60 % 60, s % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The examples of Amazon's own documentation.
    #[test]
    fn requests_are_signed_as_amazon_shows() {
        let b = Bucket {
            address: "https://examplebucket.s3.amazonaws.com".into(),
            name: String::new(),
            region: String::new(),
            key: "AKIAIOSFODNN7EXAMPLE".into(),
            secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
        };
        let of = |a: Ask| a.headers.into_iter().find(|h| h.0 == "authorization").unwrap().1.split("Signature=").nth(1).unwrap().to_string();
        let a = b.signed(Verb::GET, "", &[("lifecycle", "")], vec![], 1_369_353_600);
        assert_eq!(a.address, "https://examplebucket.s3.amazonaws.com/?lifecycle=");
        assert_eq!(of(a), "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
        let a = b.signed(Verb::GET, "", &[("prefix", "J"), ("max-keys", "2")], vec![], 1_369_353_600);
        assert_eq!(of(a), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
    }
    #[test]
    fn addresses_say_their_region() {
        for (host, region) in [
            ("abc.r2.cloudflarestorage.com", "auto"),
            ("s3.eu-west-3.amazonaws.com", "eu-west-3"),
            ("s3-eu-west-1.amazonaws.com", "eu-west-1"),
            ("mine.s3.us-west-2.amazonaws.com", "us-west-2"),
            ("s3.us-west-004.backblazeb2.com", "us-west-004"),
            ("s3.amazonaws.com", "us-east-1"),
            ("localhost:9000", "us-east-1"),
        ] {
            assert_eq!(region_of(host), region, "{host}")
        }
    }
    #[test]
    fn names_are_written_for_an_address() {
        let b = Bucket { address: "http://localhost:9000/api/".into(), name: "a b".into(), region: String::new(), key: "k".into(), secret: "s".into() };
        assert_eq!(b.ask(Verb::GET, "é/x+y", &[], vec![]).address, "http://localhost:9000/api/a%20b/%C3%A9/x%2By");
        assert_eq!((stamp(951_782_400), stamp(1_798_156_799)), ("20000229T000000Z".into(), "20261224T235959Z".into()));
    }
}
