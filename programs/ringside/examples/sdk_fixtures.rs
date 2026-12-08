use ringside::game::{Action, Direction as D, Game, Outcome, Position, Side};
use serde_json::{json, Value};

fn position(x: u8, y: u8) -> Position {
    Position { x, y }
}
fn action(code: Option<u8>) -> Option<Action> {
    code.map(|code| match code {
        0..=3 => Action::Move(direction(code)),
        4..=7 => Action::Strike(direction(code)),
        8..=11 => Action::Shoot(direction(code)),
        12 => Action::Block,
        _ => Action::Illegal,
    })
}
fn direction(code: u8) -> D {
    match code % 4 {
        0 => D::Up,
        1 => D::Down,
        2 => D::Left,
        _ => D::Right,
    }
}
fn value(g: Game) -> Value {
    json!({
        "a": {"position": {"x": g.a.position.x, "y": g.a.position.y}, "health": g.a.health, "shots": g.a.shots},
        "b": {"position": {"x": g.b.position.x, "y": g.b.position.y}, "health": g.b.health, "shots": g.b.shots},
        "packAvailable": g.pack_available, "turn": g.turn,
        "outcome": match g.outcome { None => Value::Null, Some(Outcome::Winner(Side::A)) => json!("A"), Some(Outcome::Winner(Side::B)) => json!("B"), Some(Outcome::Draw) => json!("Draw"), Some(Outcome::Aborted) => json!("Aborted") }
    })
}
fn fixture(name: &str, game: Game, a: Option<u8>, b: Option<u8>) {
    let initial = value(game);
    let mut resolved = game;
    resolved.resolve_turn(action(a), action(b)).unwrap();
    println!(
        "{}",
        json!({"name": name, "input": initial, "a": a, "b": b, "expected": value(resolved)})
    );
}
fn main() {
    fixture("initial moves", Game::new(), Some(3), Some(2));
    fixture("shot halved by block", Game::new(), Some(11), Some(12));
    let mut g = Game::new();
    g.a.position = position(2, 3);
    g.b.position = position(3, 3);
    g.pack_available = false;
    fixture("strike halved by block", g, Some(7), Some(12));
    let mut g = Game::new();
    g.a.position = position(2, 3);
    g.b.position = position(4, 3);
    fixture("same-square collision", g, Some(3), Some(2));
    let mut g = Game::new();
    g.a.position = position(2, 3);
    g.b.position = position(3, 3);
    fixture("swap collision", g, Some(3), Some(2));
    let mut g = Game::new();
    g.a.position = position(2, 3);
    g.a.health = 60;
    fixture("health pack", g, Some(3), Some(12));
    let mut g = Game::new();
    g.a.position = position(3, 0);
    fixture("move into wall forfeits", g, Some(1), Some(12));
    let mut g = Game::new();
    g.a.position = position(2, 1);
    g.b.position = position(4, 1);
    fixture("wall stops shot", g, Some(11), Some(12));
    let mut g = Game::new();
    g.a.position = position(2, 3);
    g.b.position = position(3, 3);
    g.a.health = 20;
    g.b.health = 20;
    g.pack_available = false;
    fixture("double knockout", g, Some(7), Some(6));
    let mut g = Game::new();
    g.turn = 14;
    fixture("turn limit draw", g, Some(12), Some(12));
    let mut g = Game::new();
    g.turn = 14;
    g.a.health = 80;
    g.b.health = 90;
    fixture("turn limit higher health", g, Some(12), Some(12));
    fixture("double miss aborts", Game::new(), None, None);
    fixture("illegal and miss draw", Game::new(), Some(255), None);
    let mut g = Game::new();
    g.a.shots = 0;
    fixture("empty shot forfeits", g, Some(11), Some(12));
    fixture("one miss forfeits", Game::new(), None, Some(12));
}
