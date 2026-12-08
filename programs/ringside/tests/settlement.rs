use ringside::settlement::{bet_limit, bettor_payout, pool_split, MathError};

#[test]
fn example_pool_splits_190_6_4() {
    let split = pool_split(100, 100, 5).unwrap();
    assert_eq!(split.bettors, 190);
    assert_eq!(split.winning_owner_bonus, 6);
    assert_eq!(split.platform_pool, 4);
    assert_eq!(split.platform_fees, 10);
}

#[test]
fn winning_bettors_split_proportionally() {
    let split = pool_split(30, 70, 5).unwrap();
    assert_eq!(bettor_payout(10, 30, split.bettors).unwrap(), 31);
    assert_eq!(bettor_payout(20, 30, split.bettors).unwrap(), 63);
    // The one-token rounding remainder stays in the vault for the platform.
    assert_eq!(split.bettors - 31 - 63, 1);
}

#[test]
fn unproven_agents_have_half_the_limit() {
    assert_eq!(bet_limit(0), 50);
    assert_eq!(bet_limit(4), 50);
    assert_eq!(bet_limit(5), 100);
}

#[test]
fn pool_addition_overflow_is_rejected() {
    assert_eq!(pool_split(u64::MAX, 1, 5), Err(MathError::Overflow));
}

#[test]
fn zero_winning_bets_cannot_be_divided() {
    assert_eq!(bettor_payout(10, 0, 190), Err(MathError::ZeroWinningStake));
}

#[test]
fn fee_total_overflow_is_rejected() {
    assert_eq!(pool_split(100, 100, u64::MAX), Err(MathError::Overflow));
}
