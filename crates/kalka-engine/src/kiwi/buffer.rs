//! A cursor over Kiwi bytes.

pub struct Reader<'a> {
    pub data: &'a [u8],
    pub pos: usize,
}

pub type ReadResult<T> = Result<T, String>;

fn truncated() -> String {
    "Kiwi data ends in the middle of a value".to_string()
}

impl<'a> Reader<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Reader { data, pos: 0 }
    }

    #[inline(always)]
    pub fn byte(&mut self) -> ReadResult<u8> {
        let value = *self.data.get(self.pos).ok_or_else(truncated)?;
        self.pos += 1;
        Ok(value)
    }

    /// A 32-bit unsigned LEB128 value, as Kiwi writes `uint`, lengths and field IDs.
    #[inline(always)]
    pub fn var_uint(&mut self) -> ReadResult<u32> {
        // Most IDs, lengths and enum values fit in one byte.
        if let Some(&byte) = self.data.get(self.pos) {
            if byte < 128 {
                self.pos += 1;
                return Ok(u32::from(byte));
            }
        }
        let mut value: u32 = 0;
        let mut shift = 0;
        loop {
            let byte = self.byte()?;
            value |= u32::from(byte & 127) << shift;
            shift += 7;
            if byte & 128 == 0 || shift >= 35 {
                return Ok(value);
            }
        }
    }

    /// A signed 32-bit value, zigzag encoded over `var_uint`.
    pub fn var_int(&mut self) -> ReadResult<i32> {
        let value = self.var_uint()?;
        Ok(if value & 1 != 0 {
            !(value >> 1) as i32
        } else {
            (value >> 1) as i32
        })
    }

    /// Kiwi's float: one zero byte for 0, otherwise four bytes.
    #[inline(always)]
    pub fn skip_var_float(&mut self) -> ReadResult<()> {
        let first = self.byte()?;
        if first != 0 {
            self.skip(3)?;
        }
        Ok(())
    }

    /// Kiwi's float, as `ByteBuffer.readVarFloat` reads it.
    #[inline(always)]
    pub fn var_float(&mut self) -> ReadResult<f32> {
        let first = self.byte()?;
        if first == 0 {
            return Ok(0.0);
        }
        let rest = self
            .data
            .get(self.pos..self.pos + 3)
            .ok_or_else(truncated)?;
        self.pos += 3;
        let bits = u32::from_le_bytes([first, rest[0], rest[1], rest[2]]);
        Ok(f32::from_bits(bits.rotate_left(23)))
    }

    /// A 64-bit LEB128 value, as `ByteBuffer.readVarUint64` reads it.
    pub fn var_uint64(&mut self) -> ReadResult<u64> {
        let mut value: u64 = 0;
        let mut shift = 0;
        let mut byte = self.byte()?;
        while byte & 128 != 0 && shift < 56 {
            value |= u64::from(byte & 127) << shift;
            shift += 7;
            byte = self.byte()?;
        }
        Ok(value | (u64::from(byte) << shift))
    }

    /// A 64-bit LEB128 value: at most nine bytes, the ninth taken whole.
    pub fn skip_var_uint64(&mut self) -> ReadResult<()> {
        for _ in 0..8 {
            if self.byte()? & 128 == 0 {
                return Ok(());
            }
        }
        self.byte()?;
        Ok(())
    }

    /// The bytes of a NUL-terminated string, without the terminator, which is passed.
    pub fn string(&mut self) -> ReadResult<&'a [u8]> {
        let rest = self.data.get(self.pos..).ok_or_else(truncated)?;
        let end = rest
            .iter()
            .position(|&byte| byte == 0)
            .ok_or_else(truncated)?;
        self.pos += end + 1;
        Ok(&rest[..end])
    }

    #[inline(always)]
    pub fn skip(&mut self, count: usize) -> ReadResult<()> {
        let end = self.pos.checked_add(count).ok_or_else(truncated)?;
        if end > self.data.len() {
            return Err(truncated());
        }
        self.pos = end;
        Ok(())
    }
}

/// Appends `value` as a 32-bit unsigned LEB128 value.
pub fn write_var_uint(out: &mut Vec<u8>, mut value: u32) {
    loop {
        let byte = (value & 127) as u8;
        value >>= 7;
        if value == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 128);
    }
}
