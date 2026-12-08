//! Checked payout arithmetic shared by the program and local preview code.

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MathError {
    Overflow,
    ZeroWinningStake,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct PoolSplit {
    pub bettors: u64,
    pub winning_owner_bonus: u64,
    /// The whole-pool 2% share plus any percentage-division remainder.
    pub platform_pool: u64,
    pub platform_fees: u64,
}

/// Token amounts are base units; the caller is responsible for using a test mint.
pub fn pool_split(bet_a: u64, bet_b: u64, fee_each: u64) -> Result<PoolSplit, MathError> {
    let pool = bet_a.checked_add(bet_b).ok_or(MathError::Overflow)?;
    let bettors = percentage(pool, 95)?;
    let winning_owner_bonus = percentage(pool, 3)?;
    let platform_pool = pool
        .checked_sub(bettors)
        .and_then(|value| value.checked_sub(winning_owner_bonus))
        .ok_or(MathError::Overflow)?;
    let platform_fees = fee_each.checked_mul(2).ok_or(MathError::Overflow)?;
    Ok(PoolSplit {
        bettors,
        winning_owner_bonus,
        platform_pool,
        platform_fees,
    })
}

pub fn bettor_payout(
    stake: u64,
    total_winning_stake: u64,
    bettor_pool: u64,
) -> Result<u64, MathError> {
    if total_winning_stake == 0 {
        return Err(MathError::ZeroWinningStake);
    }
    let numerator = (bettor_pool as u128)
        .checked_mul(stake as u128)
        .ok_or(MathError::Overflow)?;
    u64::try_from(numerator / total_winning_stake as u128).map_err(|_| MathError::Overflow)
}

pub fn bet_limit(finished_matches: u32) -> u64 {
    if finished_matches < 5 {
        50
    } else {
        100
    }
}

fn percentage(amount: u64, percent: u64) -> Result<u64, MathError> {
    let numerator = (amount as u128)
        .checked_mul(percent as u128)
        .ok_or(MathError::Overflow)?;
    u64::try_from(numerator / 100).map_err(|_| MathError::Overflow)
}
