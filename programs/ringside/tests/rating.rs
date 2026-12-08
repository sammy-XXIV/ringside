use ringside::rating::updated_ratings;

#[test]
fn equal_ratings_move_sixteen_for_a_win() {
    assert_eq!(updated_ratings(1200, 1200, 0).unwrap(), (1216, 1184));
}

#[test]
fn equal_ratings_do_not_move_for_a_draw() {
    assert_eq!(updated_ratings(1200, 1200, 2).unwrap(), (1200, 1200));
}

#[test]
fn stronger_agent_gains_less_for_expected_win() {
    let (a, b) = updated_ratings(1400, 1200, 0).unwrap();
    assert!(a > 1400 && a < 1416);
    assert!(b < 1200 && b > 1184);
}
