use ringside::game::{Action, Direction as D, Game, GameError, Outcome, Position, Side};

fn p(x: u8, y: u8) -> Position {
    Position { x, y }
}

#[test]
fn initial_board_and_resources() {
    let g = Game::new();
    assert_eq!(g.a.position, p(1, 3));
    assert_eq!(g.b.position, p(5, 3));
    assert_eq!((g.a.health, g.b.health), (100, 100));
    assert_eq!((g.a.shots, g.b.shots), (3, 3));
    assert_eq!((g.turn, g.pack_available, g.outcome), (0, true, None));
}

#[test]
fn move_changes_one_coordinate() {
    let mut g = Game::new();
    g.resolve_turn(Some(Action::Move(D::Up)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.a.position, p(1, 2));
    assert_eq!(g.turn, 1);
}

#[test]
fn move_off_board_forfeits() {
    let mut g = Game::new();
    g.a.position = p(0, 0);
    g.resolve_turn(Some(Action::Move(D::Left)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn move_into_wall_forfeits() {
    let mut g = Game::new();
    g.a.position = p(2, 1);
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn two_moves_to_same_square_cancel() {
    let mut g = Game::new();
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Move(D::Left)))
        .unwrap();
    assert_eq!((g.a.position, g.b.position), (p(1, 3), p(3, 3)));
}

#[test]
fn swap_moves_cancel() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Move(D::Left)))
        .unwrap();
    assert_eq!((g.a.position, g.b.position), (p(2, 3), p(3, 3)));
}

#[test]
fn moving_into_stationary_opponent_stays_put() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.a.position, p(2, 3));
    assert_eq!(g.outcome, None);
}

#[test]
fn moving_into_a_square_the_opponent_vacates_succeeds() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Move(D::Right)))
        .unwrap();
    assert_eq!((g.a.position, g.b.position), (p(3, 3), p(4, 3)));
}

#[test]
fn health_pack_heals_once_and_caps_at_100() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.a.health = 90;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.a.health, 100);
    assert!(!g.pack_available);
    g.a.health = 70;
    g.resolve_turn(Some(Action::Block), Some(Action::Block))
        .unwrap();
    assert_eq!(g.a.health, 70);
}

#[test]
fn health_pack_heals_before_attacks() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(4, 3);
    g.a.health = 80;
    g.resolve_turn(Some(Action::Move(D::Right)), Some(Action::Strike(D::Left)))
        .unwrap();
    assert_eq!(g.a.position, p(3, 3));
    assert_eq!(g.a.health, 80);
    assert!(!g.pack_available);
}

#[test]
fn strike_hits_adjacent_opponent_for_20() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Strike(D::Right)), Some(Action::Strike(D::Up)))
        .unwrap();
    assert_eq!(g.b.health, 80);
}

#[test]
fn strike_into_empty_square_is_legal() {
    let mut g = Game::new();
    g.resolve_turn(Some(Action::Strike(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, None);
    assert_eq!(g.b.health, 100);
}

#[test]
fn shoot_hits_in_line_and_spends_one_shot() {
    let mut g = Game::new();
    g.resolve_turn(Some(Action::Shoot(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.b.health, 95);
    assert_eq!(g.a.shots, 2);
}

#[test]
fn wall_stops_a_shot() {
    let mut g = Game::new();
    g.a.position = p(3, 0);
    g.b.position = p(3, 2);
    g.resolve_turn(Some(Action::Shoot(D::Down)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.b.health, 100);
    assert_eq!(g.a.shots, 2);
}

#[test]
fn a_missed_shot_still_spends_ammo() {
    let mut g = Game::new();
    g.resolve_turn(Some(Action::Shoot(D::Up)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.b.health, 100);
    assert_eq!(g.a.shots, 2);
}

#[test]
fn shooting_without_ammo_forfeits() {
    let mut g = Game::new();
    g.a.shots = 0;
    g.resolve_turn(Some(Action::Shoot(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn movement_resolves_before_attack() {
    let mut g = Game::new();
    g.a.position = p(1, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Strike(D::Right)), Some(Action::Move(D::Left)))
        .unwrap();
    assert_eq!(g.b.position, p(2, 3));
    assert_eq!(g.b.health, 80);
}

#[test]
fn two_attacks_apply_simultaneously() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(
        Some(Action::Strike(D::Right)),
        Some(Action::Strike(D::Left)),
    )
    .unwrap();
    assert_eq!((g.a.health, g.b.health), (80, 80));
}

#[test]
fn block_halves_strike_damage() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.pack_available = false;
    g.resolve_turn(Some(Action::Strike(D::Right)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.b.health, 90);
}

#[test]
fn knockout_wins() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.b.health = 20;
    g.pack_available = false;
    g.resolve_turn(Some(Action::Strike(D::Right)), Some(Action::Strike(D::Up)))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::A)));
    assert_eq!(g.b.health, 0);
}

#[test]
fn double_knockout_draws() {
    let mut g = Game::new();
    g.a.position = p(2, 3);
    g.b.position = p(3, 3);
    g.a.health = 20;
    g.b.health = 20;
    g.pack_available = false;
    g.resolve_turn(
        Some(Action::Strike(D::Right)),
        Some(Action::Strike(D::Left)),
    )
    .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Draw));
}

#[test]
fn turn_15_uses_higher_health() {
    let mut g = Game::new();
    g.turn = 14;
    g.a.health = 80;
    g.b.health = 90;
    g.resolve_turn(Some(Action::Block), Some(Action::Block))
        .unwrap();
    assert_eq!(g.turn, 15);
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn turn_15_equal_health_draws() {
    let mut g = Game::new();
    g.turn = 14;
    g.resolve_turn(Some(Action::Block), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Draw));
}

#[test]
fn one_illegal_action_forfeits() {
    let mut g = Game::new();
    g.a.position = p(0, 0);
    g.resolve_turn(Some(Action::Move(D::Left)), Some(Action::Block))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn both_illegal_actions_draw() {
    let mut g = Game::new();
    g.a.position = p(0, 0);
    g.b.position = p(6, 6);
    g.resolve_turn(Some(Action::Move(D::Left)), Some(Action::Move(D::Right)))
        .unwrap();
    assert_eq!(g.outcome, Some(Outcome::Draw));
}

#[test]
fn one_missed_deadline_forfeits() {
    let mut g = Game::new();
    g.resolve_turn(None, Some(Action::Block)).unwrap();
    assert_eq!(g.outcome, Some(Outcome::Winner(Side::B)));
}

#[test]
fn both_missed_deadlines_abort() {
    let mut g = Game::new();
    g.resolve_turn(None, None).unwrap();
    assert_eq!(g.outcome, Some(Outcome::Aborted));
}

#[test]
fn illegal_action_and_opponent_timeout_draw() {
    let mut g = Game::new();
    g.a.position = p(0, 0);
    g.resolve_turn(Some(Action::Move(D::Left)), None).unwrap();
    assert_eq!(g.outcome, Some(Outcome::Draw));
}

#[test]
fn settled_game_rejects_another_turn() {
    let mut g = Game::new();
    g.resolve_turn(None, None).unwrap();
    assert_eq!(
        g.resolve_turn(Some(Action::Block), Some(Action::Block)),
        Err(GameError::Finished)
    );
}
