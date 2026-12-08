//! Deterministic Ringside game rules. This crate has no wallet or clock access.

pub const BOARD_SIZE: u8 = 7;
pub const MAX_TURNS: u8 = 15;
pub const MAX_HEALTH: u8 = 100;
pub const INITIAL_SHOTS: u8 = 3;
pub const HEALTH_PACK: Position = Position { x: 3, y: 3 };

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Position {
    pub x: u8,
    pub y: u8,
}

impl Position {
    fn step(self, direction: Direction) -> Option<Self> {
        let (x, y) = match direction {
            Direction::Up => (self.x as i16, self.y as i16 - 1),
            Direction::Down => (self.x as i16, self.y as i16 + 1),
            Direction::Left => (self.x as i16 - 1, self.y as i16),
            Direction::Right => (self.x as i16 + 1, self.y as i16),
        };
        if x < 0 || y < 0 || x >= BOARD_SIZE as i16 || y >= BOARD_SIZE as i16 {
            None
        } else {
            Some(Self {
                x: x as u8,
                y: y as u8,
            })
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Side {
    A,
    B,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Direction {
    Up,
    Down,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Action {
    Move(Direction),
    Strike(Direction),
    Shoot(Direction),
    Block,
    Illegal,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Winner(Side),
    Draw,
    Aborted,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum GameError {
    Finished,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Fighter {
    pub position: Position,
    pub health: u8,
    pub shots: u8,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Game {
    pub a: Fighter,
    pub b: Fighter,
    pub pack_available: bool,
    /// Number of turns already resolved.
    pub turn: u8,
    pub outcome: Option<Outcome>,
}

impl Default for Game {
    fn default() -> Self {
        Self::new()
    }
}

impl Game {
    pub fn new() -> Self {
        Self {
            a: Fighter {
                position: Position { x: 1, y: 3 },
                health: MAX_HEALTH,
                shots: INITIAL_SHOTS,
            },
            b: Fighter {
                position: Position { x: 5, y: 3 },
                health: MAX_HEALTH,
                shots: INITIAL_SHOTS,
            },
            pack_available: true,
            turn: 0,
            outcome: None,
        }
    }

    /// Resolve actions after the commit/reveal protocol has completed.
    /// `None` represents an agent that missed its deadline.
    pub fn resolve_turn(
        &mut self,
        a_action: Option<Action>,
        b_action: Option<Action>,
    ) -> Result<(), GameError> {
        if self.outcome.is_some() || self.turn >= MAX_TURNS {
            return Err(GameError::Finished);
        }

        let a_invalid = a_action.is_some_and(|action| !legal(self.a, action));
        let b_invalid = b_action.is_some_and(|action| !legal(self.b, action));
        let a_missed = a_action.is_none();
        let b_missed = b_action.is_none();

        if a_missed || b_missed || a_invalid || b_invalid {
            self.turn += 1;
            self.outcome = Some(match (a_missed, b_missed, a_invalid, b_invalid) {
                (true, true, _, _) => Outcome::Aborted,
                (_, _, true, true) => Outcome::Draw,
                (true, _, _, true) | (_, true, true, _) => Outcome::Draw,
                (true, _, _, _) | (_, _, true, _) => Outcome::Winner(Side::B),
                (_, true, _, _) | (_, _, _, true) => Outcome::Winner(Side::A),
                _ => unreachable!(),
            });
            return Ok(());
        }

        let a_action = a_action.unwrap();
        let b_action = b_action.unwrap();
        let a_old = self.a.position;
        let b_old = self.b.position;
        let a_target = move_target(a_old, a_action).unwrap_or(a_old);
        let b_target = move_target(b_old, b_action).unwrap_or(b_old);

        // A direct swap or both targeting the same square is canceled.
        if a_target != b_target && !(a_target == b_old && b_target == a_old) {
            self.a.position = a_target;
            self.b.position = b_target;
        }

        if self.pack_available {
            if self.a.position == HEALTH_PACK {
                self.a.health = self.a.health.saturating_add(20).min(MAX_HEALTH);
                self.pack_available = false;
            } else if self.b.position == HEALTH_PACK {
                self.b.health = self.b.health.saturating_add(20).min(MAX_HEALTH);
                self.pack_available = false;
            }
        }

        let damage_to_b = attack_damage(self.a.position, self.b.position, a_action);
        let damage_to_a = attack_damage(self.b.position, self.a.position, b_action);
        if matches!(a_action, Action::Shoot(_)) {
            self.a.shots -= 1;
        }
        if matches!(b_action, Action::Shoot(_)) {
            self.b.shots -= 1;
        }
        self.a.health = self
            .a
            .health
            .saturating_sub(if matches!(a_action, Action::Block) {
                damage_to_a / 2
            } else {
                damage_to_a
            });
        self.b.health = self
            .b
            .health
            .saturating_sub(if matches!(b_action, Action::Block) {
                damage_to_b / 2
            } else {
                damage_to_b
            });

        self.turn += 1;
        self.outcome = match (self.a.health == 0, self.b.health == 0) {
            (true, true) => Some(Outcome::Draw),
            (true, false) => Some(Outcome::Winner(Side::B)),
            (false, true) => Some(Outcome::Winner(Side::A)),
            (false, false) if self.turn == MAX_TURNS => {
                Some(compare_health(self.a.health, self.b.health))
            }
            _ => None,
        };
        Ok(())
    }
}

fn is_wall(position: Position) -> bool {
    position == (Position { x: 3, y: 1 }) || position == (Position { x: 3, y: 5 })
}

fn legal(fighter: Fighter, action: Action) -> bool {
    match action {
        Action::Move(direction) => fighter
            .position
            .step(direction)
            .is_some_and(|p| !is_wall(p)),
        Action::Shoot(_) => fighter.shots > 0,
        Action::Strike(_) | Action::Block => true,
        Action::Illegal => false,
    }
}

pub fn action_is_legal(game: &Game, side: Side, action: Action) -> bool {
    let fighter = if side == Side::A { game.a } else { game.b };
    legal(fighter, action)
}

fn move_target(position: Position, action: Action) -> Option<Position> {
    if let Action::Move(direction) = action {
        position.step(direction)
    } else {
        None
    }
}

fn attack_damage(attacker: Position, target: Position, action: Action) -> u8 {
    match action {
        Action::Strike(direction) => {
            if attacker.step(direction) == Some(target) {
                20
            } else {
                0
            }
        }
        Action::Shoot(direction) => {
            let mut square = attacker;
            while let Some(next) = square.step(direction) {
                if is_wall(next) {
                    break;
                }
                if next == target {
                    return 10;
                }
                square = next;
            }
            0
        }
        Action::Move(_) | Action::Block | Action::Illegal => 0,
    }
}

fn compare_health(a: u8, b: u8) -> Outcome {
    if a > b {
        Outcome::Winner(Side::A)
    } else if b > a {
        Outcome::Winner(Side::B)
    } else {
        Outcome::Draw
    }
}
