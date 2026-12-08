#![allow(unexpected_cfgs)]

pub mod contexts;
pub mod error;
pub mod game;
pub mod protocol;
pub mod rating;
pub mod settlement;
pub mod state;

use anchor_lang::prelude::*;
use anchor_spl::token::{self, TransferChecked};

use contexts::*;
use error::RingsideError as E;
use game::{Action, Direction, Outcome, Side};
use rating::updated_ratings;
use settlement::{bet_limit, bettor_payout, pool_split};
use state::{
    Agent, Bet, ClaimKind, Config, FinishReason, GameState, Match, MatchState, Phase, TurnResolved,
    BETTING_SECONDS, BOND, MATCH_FEE, NO_ACTION, PHASE_SECONDS, START_GRACE_SECONDS,
    WAITING_SECONDS,
};

declare_id!("Bv74MSbHNKRbT5aiKqXCT6PXoHTxnQRKffEU1QDfvKZP");

#[program]
pub mod ringside {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        require!(ctx.accounts.mint.decimals == 0, E::InvalidMint);
        ctx.accounts.config.set_inner(Config {
            admin: ctx.accounts.admin.key(),
            mint: ctx.accounts.mint.key(),
            treasury: ctx.accounts.treasury.key(),
            next_match_id: 0,
            bump: ctx.bumps.config,
        });
        Ok(())
    }

    pub fn register_agent(
        ctx: Context<RegisterAgent>,
        agent_key: Pubkey,
        name: String,
        fingerprint: [u8; 32],
    ) -> Result<()> {
        require!(
            agent_key != ctx.accounts.owner.key() && agent_key != Pubkey::default(),
            E::KeyIsOwner
        );
        require!(!name.is_empty() && name.len() <= 32, E::InvalidName);
        require!(fingerprint != [0; 32], E::InvalidFingerprint);
        ctx.accounts.agent.set_inner(Agent {
            owner: ctx.accounts.owner.key(),
            agent_key,
            fingerprint,
            name,
            rating: 1200,
            wins: 0,
            losses: 0,
            draws: 0,
            forfeits: 0,
            badges: 0,
            active_match: Pubkey::default(),
            bump: ctx.bumps.agent,
        });
        Ok(())
    }

    pub fn create_match(ctx: Context<CreateMatch>) -> Result<()> {
        require!(
            ctx.accounts.agent_a.owner != ctx.accounts.agent_b.owner
                && ctx.accounts.agent_a.agent_key != ctx.accounts.agent_b.agent_key,
            E::SameOwnerOrKey
        );
        require!(
            ctx.accounts.agent_a.active_match == Pubkey::default()
                && ctx.accounts.agent_b.active_match == Pubkey::default(),
            E::AgentBusy
        );
        let id = ctx.accounts.config.next_match_id;
        ctx.accounts.config.next_match_id = id.checked_add(1).ok_or(E::MathOverflow)?;
        let match_key = ctx.accounts.match_account.key();
        let now = Clock::get()?.unix_timestamp;
        ctx.accounts.match_account.set_inner(Match {
            id,
            config: ctx.accounts.config.key(),
            agent_a: ctx.accounts.agent_a.key(),
            agent_b: ctx.accounts.agent_b.key(),
            key_a: ctx.accounts.agent_a.agent_key,
            key_b: ctx.accounts.agent_b.agent_key,
            owner_a: ctx.accounts.agent_a.owner,
            owner_b: ctx.accounts.agent_b.owner,
            state: MatchState::Waiting,
            phase: Phase::None,
            finish_reason: FinishReason::None,
            winner: 255,
            waiting_deadline: now.checked_add(WAITING_SECONDS).ok_or(E::MathOverflow)?,
            betting_deadline: 0,
            phase_deadline: 0,
            entered: [false; 2],
            bet_totals: [0; 2],
            bet_counts: [0; 2],
            bet_claimed_counts: [0; 2],
            owner_claimed: [false; 2],
            treasury_base_claimed: false,
            treasury_remainder_claimed: false,
            game: GameState::initial(),
            commits: [[0; 32]; 2],
            committed: [false; 2],
            actions: [NO_ACTION; 2],
            revealed: [false; 2],
            bump: ctx.bumps.match_account,
        });
        ctx.accounts.agent_a.active_match = match_key;
        ctx.accounts.agent_b.active_match = match_key;
        Ok(())
    }

    pub fn enter_match(ctx: Context<EnterMatch>) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        require!(m.state == MatchState::Waiting, E::WrongState);
        require!(
            Clock::get()?.unix_timestamp <= m.waiting_deadline,
            E::DeadlinePassed
        );
        let side = m
            .side_for_owner(ctx.accounts.owner.key())
            .ok_or(E::WrongSigner)?;
        require!(!m.entered[side], E::AlreadyDone);
        let deposit = BOND.checked_add(MATCH_FEE).ok_or(E::MathOverflow)?;
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.owner_tokens.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            deposit,
            0,
        )?;
        m.entered[side] = true;
        if m.entered[0] && m.entered[1] {
            m.state = MatchState::Open;
            m.betting_deadline = Clock::get()?
                .unix_timestamp
                .checked_add(BETTING_SECONDS)
                .ok_or(E::MathOverflow)?;
        }
        Ok(())
    }

    pub fn place_bet(ctx: Context<PlaceBet>, side: u8, amount: u64) -> Result<()> {
        require!(side <= 1, E::InvalidSide);
        require!(amount > 0, E::ZeroBet);
        let m = &mut ctx.accounts.match_account;
        require!(m.state == MatchState::Open, E::WrongState);
        require!(
            Clock::get()?.unix_timestamp < m.betting_deadline,
            E::DeadlinePassed
        );
        let index = side as usize;
        let expected_agent = if index == 0 { m.agent_a } else { m.agent_b };
        require_keys_eq!(
            ctx.accounts.agent.key(),
            expected_agent,
            E::WrongMatchAccount
        );
        let new_total = m.bet_totals[index]
            .checked_add(amount)
            .ok_or(E::MathOverflow)?;
        require!(
            new_total <= bet_limit(ctx.accounts.agent.finished_matches()?),
            E::BetLimit
        );
        let new_count = m.bet_counts[index].checked_add(1).ok_or(E::MathOverflow)?;
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.bettor_tokens.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.bettor.to_account_info(),
                },
            ),
            amount,
            0,
        )?;
        ctx.accounts.bet.set_inner(Bet {
            match_key: m.key(),
            bettor: ctx.accounts.bettor.key(),
            side,
            amount,
            claimed: false,
            bump: ctx.bumps.bet,
        });
        m.bet_totals[index] = new_total;
        m.bet_counts[index] = new_count;
        Ok(())
    }

    pub fn start_match(ctx: Context<StartMatch>) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        require!(m.state == MatchState::Open, E::WrongState);
        let now = Clock::get()?.unix_timestamp;
        require!(now >= m.betting_deadline, E::DeadlineNotPassed);
        let latest_start = m
            .betting_deadline
            .checked_add(START_GRACE_SECONDS)
            .ok_or(E::MathOverflow)?;
        require!(now <= latest_start, E::DeadlinePassed);
        if m.bet_totals[0] == 0 || m.bet_totals[1] == 0 {
            refund_without_record(
                m,
                &mut ctx.accounts.agent_a,
                &mut ctx.accounts.agent_b,
                FinishReason::OneSided,
            );
            return Ok(());
        }
        m.state = MatchState::Playing;
        m.phase = Phase::Commit;
        m.phase_deadline = now.checked_add(PHASE_SECONDS).ok_or(E::MathOverflow)?;
        Ok(())
    }

    pub fn commit_move(ctx: Context<CommitMove>, commitment: [u8; 32]) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        require!(m.state == MatchState::Playing, E::WrongState);
        require!(m.phase == Phase::Commit, E::WrongPhase);
        require!(
            Clock::get()?.unix_timestamp <= m.phase_deadline,
            E::DeadlinePassed
        );
        let side = m
            .side_for_key(ctx.accounts.agent_key.key())
            .ok_or(E::WrongSigner)?;
        require!(!m.committed[side], E::AlreadyDone);
        m.commits[side] = commitment;
        m.committed[side] = true;
        if m.committed[0] && m.committed[1] {
            m.phase = Phase::Reveal;
            m.phase_deadline = Clock::get()?
                .unix_timestamp
                .checked_add(PHASE_SECONDS)
                .ok_or(E::MathOverflow)?;
        }
        Ok(())
    }

    pub fn reveal_move(ctx: Context<RevealMove>, action_code: u8, salt: [u8; 32]) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        require!(m.state == MatchState::Playing, E::WrongState);
        require!(m.phase == Phase::Reveal, E::WrongPhase);
        require!(
            Clock::get()?.unix_timestamp <= m.phase_deadline,
            E::DeadlinePassed
        );
        let side = m
            .side_for_key(ctx.accounts.agent_key.key())
            .ok_or(E::WrongSigner)?;
        require!(m.committed[side] && !m.revealed[side], E::AlreadyDone);
        let turn = m.game.turn.checked_add(1).ok_or(E::MathOverflow)?;
        let expected = protocol::commitment_hash(m.key(), turn, side as u8, action_code, salt);
        require!(expected == m.commits[side], E::BadReveal);
        m.actions[side] = action_code;
        m.revealed[side] = true;
        if m.revealed[0] && m.revealed[1] {
            let match_key = m.key();
            resolve_turn(
                m,
                &mut ctx.accounts.agent_a,
                &mut ctx.accounts.agent_b,
                Clock::get()?.unix_timestamp,
                match_key,
            )?;
        }
        Ok(())
    }

    pub fn resolve_timeout(ctx: Context<ResolveTimeout>) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        let now = Clock::get()?.unix_timestamp;
        match m.state {
            MatchState::Waiting => {
                require!(now > m.waiting_deadline, E::DeadlineNotPassed);
                refund_without_record(
                    m,
                    &mut ctx.accounts.agent_a,
                    &mut ctx.accounts.agent_b,
                    FinishReason::Unfilled,
                );
            }
            MatchState::Open => {
                let latest_start = m
                    .betting_deadline
                    .checked_add(START_GRACE_SECONDS)
                    .ok_or(E::MathOverflow)?;
                require!(now > latest_start, E::DeadlineNotPassed);
                refund_without_record(
                    m,
                    &mut ctx.accounts.agent_a,
                    &mut ctx.accounts.agent_b,
                    FinishReason::Unstarted,
                );
            }
            MatchState::Playing => {
                require!(now > m.phase_deadline, E::DeadlineNotPassed);
                let match_key = m.key();
                resolve_turn(
                    m,
                    &mut ctx.accounts.agent_a,
                    &mut ctx.accounts.agent_b,
                    now,
                    match_key,
                )?;
            }
            _ => return err!(E::WrongState),
        }
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>, kind: ClaimKind) -> Result<()> {
        let m = &mut ctx.accounts.match_account;
        require!(
            m.state == MatchState::Settled || m.state == MatchState::Refunded,
            E::WrongState
        );
        let pool = pool_split(m.bet_totals[0], m.bet_totals[1], MATCH_FEE)
            .map_err(|_| error!(E::MathOverflow))?;
        let amount = match kind {
            ClaimKind::Owner => {
                require_keys_eq!(
                    ctx.accounts.recipient.owner,
                    ctx.accounts.claimant.key(),
                    E::WrongRecipient
                );
                let side = m
                    .side_for_owner(ctx.accounts.claimant.key())
                    .ok_or(E::WrongSigner)?;
                require!(!m.owner_claimed[side], E::AlreadyClaimed);
                let due = if m.state == MatchState::Refunded {
                    if m.entered[side] {
                        BOND.checked_add(MATCH_FEE).ok_or(E::MathOverflow)?
                    } else {
                        0
                    }
                } else if m.winner == side as u8 {
                    BOND.checked_mul(2)
                        .and_then(|v| v.checked_add(pool.winning_owner_bonus))
                        .ok_or(E::MathOverflow)?
                } else {
                    0
                };
                m.owner_claimed[side] = true;
                due
            }
            ClaimKind::Bet => {
                require_keys_eq!(
                    ctx.accounts.recipient.owner,
                    ctx.accounts.claimant.key(),
                    E::WrongRecipient
                );
                let bet = ctx.accounts.bet.as_mut().ok_or(E::MissingBet)?;
                require_keys_eq!(bet.match_key, m.key(), E::WrongMatchAccount);
                require_keys_eq!(bet.bettor, ctx.accounts.claimant.key(), E::WrongSigner);
                require!(!bet.claimed, E::AlreadyClaimed);
                require!(bet.side <= 1, E::InvalidSide);
                let side = bet.side as usize;
                let due = if m.state == MatchState::Refunded {
                    bet.amount
                } else if m.winner == bet.side {
                    bettor_payout(bet.amount, m.bet_totals[side], pool.bettors)
                        .map_err(|_| error!(E::MathOverflow))?
                } else {
                    0
                };
                bet.claimed = true;
                m.bet_claimed_counts[side] = m.bet_claimed_counts[side]
                    .checked_add(1)
                    .ok_or(E::MathOverflow)?;
                due
            }
            ClaimKind::Treasury => {
                require!(m.state == MatchState::Settled, E::ClaimNotReady);
                require_keys_eq!(
                    ctx.accounts.recipient.key(),
                    ctx.accounts.config.treasury,
                    E::WrongRecipient
                );
                if !m.treasury_base_claimed {
                    m.treasury_base_claimed = true;
                    pool.platform_pool
                        .checked_add(pool.platform_fees)
                        .ok_or(E::MathOverflow)?
                } else {
                    require!(!m.treasury_remainder_claimed, E::AlreadyClaimed);
                    let winner = m.winner as usize;
                    require!(winner <= 1, E::ClaimNotReady);
                    require!(
                        m.owner_claimed[winner]
                            && m.bet_claimed_counts[winner] == m.bet_counts[winner],
                        E::ClaimNotReady
                    );
                    m.treasury_remainder_claimed = true;
                    ctx.accounts.vault.amount
                }
            }
        };
        if amount > 0 {
            let id_bytes = m.id.to_le_bytes();
            let bump = [m.bump];
            let seeds: &[&[u8]] = &[b"match", &id_bytes, &bump];
            token::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.recipient.to_account_info(),
                        authority: m.to_account_info(),
                    },
                    &[seeds],
                ),
                amount,
                0,
            )?;
        }
        Ok(())
    }
}

fn refund_without_record(m: &mut Match, a: &mut Agent, b: &mut Agent, reason: FinishReason) {
    m.state = MatchState::Refunded;
    m.phase = Phase::None;
    m.finish_reason = reason;
    a.active_match = Pubkey::default();
    b.active_match = Pubkey::default();
}

fn direction(code: u8) -> Direction {
    match code % 4 {
        0 => Direction::Up,
        1 => Direction::Down,
        2 => Direction::Left,
        _ => Direction::Right,
    }
}

fn decode_action(code: u8) -> Action {
    match code {
        0..=3 => Action::Move(direction(code)),
        4..=7 => Action::Strike(direction(code)),
        8..=11 => Action::Shoot(direction(code)),
        12 => Action::Block,
        _ => Action::Illegal,
    }
}

fn resolve_turn(
    m: &mut Match,
    a: &mut Agent,
    b: &mut Agent,
    now: i64,
    match_key: Pubkey,
) -> Result<()> {
    let original = m.game.to_game();
    let (a_action, b_action) = if m.phase == Phase::Commit {
        (
            m.committed[0].then_some(Action::Block),
            m.committed[1].then_some(Action::Block),
        )
    } else {
        (
            m.revealed[0].then(|| decode_action(m.actions[0])),
            m.revealed[1].then(|| decode_action(m.actions[1])),
        )
    };
    let fault_a = a_action.is_none_or(|action| !game::action_is_legal(&original, Side::A, action));
    let fault_b = b_action.is_none_or(|action| !game::action_is_legal(&original, Side::B, action));
    let mut game = original;
    game.resolve_turn(a_action, b_action)
        .map_err(|_| error!(E::GameFinished))?;
    m.apply_game(game);
    emit!(TurnResolved {
        match_key,
        turn: m.game.turn,
        action_a: m.actions[0],
        action_b: m.actions[1],
        a_x: m.game.a_x,
        a_y: m.game.a_y,
        a_health: m.game.a_health,
        a_shots: m.game.a_shots,
        b_x: m.game.b_x,
        b_y: m.game.b_y,
        b_health: m.game.b_health,
        b_shots: m.game.b_shots,
        pack_available: m.game.pack_available,
        winner: m.winner,
    });
    match game.outcome {
        None => {
            m.phase = Phase::Commit;
            m.phase_deadline = now.checked_add(PHASE_SECONDS).ok_or(E::MathOverflow)?;
            m.commits = [[0; 32]; 2];
            m.committed = [false; 2];
            m.actions = [NO_ACTION; 2];
            m.revealed = [false; 2];
        }
        Some(Outcome::Aborted) => refund_without_record(m, a, b, FinishReason::DoubleTimeout),
        Some(Outcome::Draw) => finish_game(m, a, b, FinishReason::Draw)?,
        Some(Outcome::Winner(_)) => {
            let reason = if fault_a {
                FinishReason::ForfeitA
            } else if fault_b {
                FinishReason::ForfeitB
            } else {
                FinishReason::Rules
            };
            finish_game(m, a, b, reason)?;
        }
    }
    Ok(())
}

fn finish_game(m: &mut Match, a: &mut Agent, b: &mut Agent, reason: FinishReason) -> Result<()> {
    let (new_a, new_b) =
        updated_ratings(a.rating, b.rating, m.winner).map_err(|_| error!(E::MathOverflow))?;
    a.rating = new_a;
    b.rating = new_b;
    match m.winner {
        0 => {
            a.wins = a.wins.checked_add(1).ok_or(E::MathOverflow)?;
            b.losses = b.losses.checked_add(1).ok_or(E::MathOverflow)?;
            if reason == FinishReason::ForfeitB {
                b.forfeits = b.forfeits.checked_add(1).ok_or(E::MathOverflow)?;
            }
            m.state = MatchState::Settled;
        }
        1 => {
            b.wins = b.wins.checked_add(1).ok_or(E::MathOverflow)?;
            a.losses = a.losses.checked_add(1).ok_or(E::MathOverflow)?;
            if reason == FinishReason::ForfeitA {
                a.forfeits = a.forfeits.checked_add(1).ok_or(E::MathOverflow)?;
            }
            m.state = MatchState::Settled;
        }
        2 => {
            a.draws = a.draws.checked_add(1).ok_or(E::MathOverflow)?;
            b.draws = b.draws.checked_add(1).ok_or(E::MathOverflow)?;
            m.state = MatchState::Refunded;
        }
        _ => return err!(E::GameFinished),
    }
    m.phase = Phase::None;
    m.finish_reason = reason;
    a.active_match = Pubkey::default();
    b.active_match = Pubkey::default();
    if a.wins > 0 {
        a.badges |= 1;
    }
    if b.wins > 0 {
        b.badges |= 1;
    }
    if a.finished_matches()? >= 5 {
        a.badges |= 2;
    }
    if b.finished_matches()? >= 5 {
        b.badges |= 2;
    }
    Ok(())
}
