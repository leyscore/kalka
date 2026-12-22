//! Raw DEFLATE, as the chunks of a `.fig` file use it.

/// Inflates raw DEFLATE data, with no zlib or gzip header, as `fflate.inflateSync` does.
pub fn inflate_raw(input: &[u8]) -> Result<Vec<u8>, String> {
    miniz_oxide::inflate::decompress_to_vec(input).map_err(|error| format!("{error:?}"))
}

/// Deflates to raw DEFLATE data, with no zlib or gzip header.
pub fn deflate_raw(input: &[u8], level: u8) -> Vec<u8> {
    miniz_oxide::deflate::compress_to_vec(input, level.min(10))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deflate_round_trip() {
        let text = b"kalka kalka kalka kalka kalka kalka".repeat(100);
        assert_eq!(inflate_raw(&deflate_raw(&text, 6)).unwrap(), text);
    }

    #[test]
    fn inflate_rejects_garbage() {
        assert!(inflate_raw(&[0xff, 0xff, 0xff]).is_err());
    }
}
