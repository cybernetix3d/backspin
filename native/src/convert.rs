//! Float samples to the byte layouts sound devices take.
//! `src` is interleaved with `src_ch` channels per frame; `dst` is interleaved
//! with `dst_ch`. Extra destination channels are silent; extra source channels
//! are dropped. Values outside -1..1 are clipped.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SampleKind {
    /// 24-bit signed, 3 bytes, little endian.
    I24,
    /// 16-bit signed, little endian.
    I16,
    /// 32-bit float, little endian.
    F32,
}

impl SampleKind {
    pub fn bytes(self) -> usize {
        match self {
            SampleKind::I24 => 3,
            SampleKind::I16 => 2,
            SampleKind::F32 => 4,
        }
    }
}

pub fn convert(src: &[f32], src_ch: usize, dst: &mut [u8], dst_ch: usize, kind: SampleKind) {
    let width = kind.bytes();
    let frames = (src.len() / src_ch).min(dst.len() / (dst_ch * width));
    for f in 0..frames {
        for c in 0..dst_ch {
            let v = if c < src_ch { src[f * src_ch + c] } else { 0.0 };
            let v = if v.is_nan() { 0.0 } else { v.clamp(-1.0, 1.0) };
            let at = (f * dst_ch + c) * width;
            match kind {
                SampleKind::I24 => {
                    let i = (v as f64 * 8_388_607.0).round() as i32;
                    let b = i.to_le_bytes();
                    dst[at] = b[0];
                    dst[at + 1] = b[1];
                    dst[at + 2] = b[2];
                }
                SampleKind::I16 => {
                    let i = (v * 32_767.0).round() as i16;
                    dst[at..at + 2].copy_from_slice(&i.to_le_bytes());
                }
                SampleKind::F32 => {
                    dst[at..at + 4].copy_from_slice(&v.to_le_bytes());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn i24_full_scale_zero_and_negative() {
        let mut dst = [0u8; 9];
        convert(&[1.0, 0.0, -1.0], 3, &mut dst, 3, SampleKind::I24);
        assert_eq!(&dst[0..3], &[0xFF, 0xFF, 0x7F]); // +8388607
        assert_eq!(&dst[3..6], &[0x00, 0x00, 0x00]);
        assert_eq!(&dst[6..9], &[0x01, 0x00, 0x80]); // -8388607
    }

    #[test]
    fn clips_out_of_range_and_silences_nan() {
        let mut dst = [0u8; 6];
        convert(&[2.5, -9.0, f32::NAN], 3, &mut dst, 3, SampleKind::I16);
        assert_eq!(i16::from_le_bytes([dst[0], dst[1]]), 32767);
        assert_eq!(i16::from_le_bytes([dst[2], dst[3]]), -32767);
        assert_eq!(i16::from_le_bytes([dst[4], dst[5]]), 0);
    }

    #[test]
    fn f32_passes_through() {
        let mut dst = [0u8; 8];
        convert(&[0.25, -0.5], 2, &mut dst, 2, SampleKind::F32);
        assert_eq!(f32::from_le_bytes(dst[0..4].try_into().unwrap()), 0.25);
        assert_eq!(f32::from_le_bytes(dst[4..8].try_into().unwrap()), -0.5);
    }

    #[test]
    fn fewer_device_channels_drops_the_extra_source_channels() {
        // 4-channel source (master L R, phones L R) into a stereo device.
        let mut dst = [0u8; 4];
        convert(&[0.5, -0.5, 1.0, 1.0], 4, &mut dst, 2, SampleKind::I16);
        assert_eq!(i16::from_le_bytes([dst[0], dst[1]]), 16384);
        assert_eq!(i16::from_le_bytes([dst[2], dst[3]]), -16384);
    }

    #[test]
    fn more_device_channels_are_silent() {
        let mut dst = [0xAAu8; 8];
        convert(&[1.0, 1.0], 2, &mut dst, 4, SampleKind::I16);
        assert_eq!(i16::from_le_bytes([dst[4], dst[5]]), 0);
        assert_eq!(i16::from_le_bytes([dst[6], dst[7]]), 0);
    }
}
