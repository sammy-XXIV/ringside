//! Integer Elo updates. Expected scores are in basis points for rating gaps
//! from -800 to +800, rounded to the nearest 100 points.

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RatingError {
    InvalidResult,
    Overflow,
}

const EXPECTED: [i32; 17] = [
    99, 175, 306, 532, 909, 1510, 2403, 3599, 5000, 6401, 7597, 8490, 9091, 9468, 9694, 9825, 9901,
];

/// Winner code is 0 for A, 1 for B, and 2 for a draw.
pub fn updated_ratings(a: i32, b: i32, winner: u8) -> Result<(i32, i32), RatingError> {
    let score_a = match winner {
        0 => 10_000,
        1 => 0,
        2 => 5_000,
        _ => return Err(RatingError::InvalidResult),
    };
    let diff = (a as i64 - b as i64).clamp(-800, 800) as i32;
    let bucket = ((diff + 850).div_euclid(100)) as usize;
    let expected_a = EXPECTED[bucket];
    let delta_a = 32 * (score_a - expected_a) / 10_000;
    let delta_b = 32 * ((10_000 - score_a) - (10_000 - expected_a)) / 10_000;
    Ok((
        a.checked_add(delta_a).ok_or(RatingError::Overflow)?,
        b.checked_add(delta_b).ok_or(RatingError::Overflow)?,
    ))
}
