use anchor_lang::prelude::*;

use crate::game::{Fighter, Game, Outcome, Position, Side};

pub const BOND: u64 = 100;
pub const MATCH_FEE: u64 = 5;
pub const WAITING_SECONDS: i64 = 180;
pub const BETTING_SECONDS: i64 = 30;
pub const START_GRACE_SECONDS: i64 = 30;
pub const PHASE_SECONDS: i64 = 30;
pub const NO_ACTION: u8 = 255;

#[account]
pub struct Config {
    pub admin: Pubkey,
    pub mint: Pubkey,
    pub treasury: Pubkey,
    pub next_match_id: u64,
    pub bump: u8,
}

impl Config {
    pub const SPACE: usize = 8 + 32 * 3 + 8 + 1;
}

#[account]
pub struct Agent {
    pub owner: Pubkey,
    pub agent_key: Pubkey,
    pub fingerprint: [u8; 32],
    pub name: String,
    pub rating: i32,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub forfeits: u32,
    pub badges: u32,
    pub active_match: Pubkey,
    pub bump: u8,
}

impl Agent {
    pub const SPACE: usize = 256;

    pub fn finished_matches(&self) -> Result<u32> {
        self.wins
            .checked_add(self.losses)
            .and_then(|value| value.checked_add(self.draws))
            .ok_or_else(|| error!(crate::error::RingsideError::MathOverflow))
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Eq, PartialEq)]
pub enum MatchState {
    Waiting,
    Open,
    Playing,
    Settled,
    Refunded,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Eq, PartialEq)]
pub enum Phase {
    None,
    Commit,
    Reveal,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Eq, PartialEq)]
pub enum FinishReason {
    None,
    Rules,
    ForfeitA,
    ForfeitB,
    Draw,
    DoubleTimeout,
    Unfilled,
    Unstarted,
    OneSided,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Eq, PartialEq)]
pub enum ClaimKind {
    Owner,
    Bet,
    Treasury,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Eq, PartialEq)]
pub struct GameState {
    pub a_x: u8,
    pub a_y: u8,
    pub a_health: u8,
    pub a_shots: u8,
    pub b_x: u8,
    pub b_y: u8,
    pub b_health: u8,
    pub b_shots: u8,
    pub pack_available: bool,
    pub turn: u8,
}

impl GameState {
    pub fn initial() -> Self {
        Self::from_game(Game::new())
    }

    pub fn from_game(game: Game) -> Self {
        Self {
            a_x: game.a.position.x,
            a_y: game.a.position.y,
            a_health: game.a.health,
            a_shots: game.a.shots,
            b_x: game.b.position.x,
            b_y: game.b.position.y,
            b_health: game.b.health,
            b_shots: game.b.shots,
            pack_available: game.pack_available,
            turn: game.turn,
        }
    }

    pub fn to_game(self) -> Game {
        Game {
            a: Fighter {
                position: Position {
                    x: self.a_x,
                    y: self.a_y,
                },
                health: self.a_health,
                shots: self.a_shots,
            },
            b: Fighter {
                position: Position {
                    x: self.b_x,
                    y: self.b_y,
                },
                health: self.b_health,
                shots: self.b_shots,
            },
            pack_available: self.pack_available,
            turn: self.turn,
            outcome: None,
        }
    }
}

#[account]
pub struct Match {
    pub id: u64,
    pub config: Pubkey,
    pub agent_a: Pubkey,
    pub agent_b: Pubkey,
    pub key_a: Pubkey,
    pub key_b: Pubkey,
    pub owner_a: Pubkey,
    pub owner_b: Pubkey,
    pub state: MatchState,
    pub phase: Phase,
    pub finish_reason: FinishReason,
    pub winner: u8,
    pub waiting_deadline: i64,
    pub betting_deadline: i64,
    pub phase_deadline: i64,
    pub entered: [bool; 2],
    pub bet_totals: [u64; 2],
    pub bet_counts: [u32; 2],
    pub bet_claimed_counts: [u32; 2],
    pub owner_claimed: [bool; 2],
    pub treasury_base_claimed: bool,
    pub treasury_remainder_claimed: bool,
    pub game: GameState,
    pub commits: [[u8; 32]; 2],
    pub committed: [bool; 2],
    pub actions: [u8; 2],
    pub revealed: [bool; 2],
    pub bump: u8,
}

impl Match {
    pub const SPACE: usize = 1024;

    pub fn side_for_key(&self, key: Pubkey) -> Option<usize> {
        if key == self.key_a {
            Some(0)
        } else if key == self.key_b {
            Some(1)
        } else {
            None
        }
    }

    pub fn side_for_owner(&self, key: Pubkey) -> Option<usize> {
        if key == self.owner_a {
            Some(0)
        } else if key == self.owner_b {
            Some(1)
        } else {
            None
        }
    }

    pub fn apply_game(&mut self, game: Game) {
        self.game = GameState::from_game(game);
        self.winner = match game.outcome {
            Some(Outcome::Winner(Side::A)) => 0,
            Some(Outcome::Winner(Side::B)) => 1,
            Some(Outcome::Draw) => 2,
            _ => 255,
        };
    }
}

#[account]
pub struct Bet {
    pub match_key: Pubkey,
    pub bettor: Pubkey,
    pub side: u8,
    pub amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

impl Bet {
    pub const SPACE: usize = 128;
}

#[event]
pub struct TurnResolved {
    pub match_key: Pubkey,
    pub turn: u8,
    pub action_a: u8,
    pub action_b: u8,
    pub a_x: u8,
    pub a_y: u8,
    pub a_health: u8,
    pub a_shots: u8,
    pub b_x: u8,
    pub b_y: u8,
    pub b_health: u8,
    pub b_shots: u8,
    pub pack_available: bool,
    pub winner: u8,
}
