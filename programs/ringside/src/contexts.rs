use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::state::{Agent, Bet, Config, Match};

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(init, payer = admin, space = Config::SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(token::mint = mint, token::authority = admin)]
    pub treasury: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(agent_key: Pubkey, name: String, fingerprint: [u8; 32])]
pub struct RegisterAgent<'info> {
    #[account(init, payer = owner, space = Agent::SPACE, seeds = [b"agent", agent_key.as_ref()], bump)]
    pub agent: Account<'info, Agent>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateMatch<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"agent", agent_a.agent_key.as_ref()], bump = agent_a.bump)]
    pub agent_a: Account<'info, Agent>,
    #[account(mut, seeds = [b"agent", agent_b.agent_key.as_ref()], bump = agent_b.bump)]
    pub agent_b: Account<'info, Agent>,
    #[account(init, payer = admin, space = Match::SPACE, seeds = [b"match", config.next_match_id.to_le_bytes().as_ref()], bump)]
    pub match_account: Account<'info, Match>,
    #[account(init, payer = admin, seeds = [b"vault", match_account.key().as_ref()], bump, token::mint = mint, token::authority = match_account)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.mint)]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct EnterMatch<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump, has_one = config)]
    pub match_account: Account<'info, Match>,
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = owner)]
    pub owner_tokens: Account<'info, TokenAccount>,
    #[account(mut, seeds = [b"vault", match_account.key().as_ref()], bump, token::mint = mint, token::authority = match_account)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.mint)]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(side: u8, amount: u64)]
pub struct PlaceBet<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump, has_one = config)]
    pub match_account: Account<'info, Match>,
    #[account(seeds = [b"agent", agent.agent_key.as_ref()], bump = agent.bump)]
    pub agent: Account<'info, Agent>,
    #[account(init, payer = bettor, space = Bet::SPACE, seeds = [b"bet", match_account.key().as_ref(), bettor.key().as_ref(), &[side]], bump)]
    pub bet: Account<'info, Bet>,
    #[account(mut)]
    pub bettor: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = bettor)]
    pub bettor_tokens: Account<'info, TokenAccount>,
    #[account(mut, seeds = [b"vault", match_account.key().as_ref()], bump, token::mint = mint, token::authority = match_account)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.mint)]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct StartMatch<'info> {
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump)]
    pub match_account: Account<'info, Match>,
    #[account(mut, address = match_account.agent_a)]
    pub agent_a: Account<'info, Agent>,
    #[account(mut, address = match_account.agent_b)]
    pub agent_b: Account<'info, Agent>,
    pub caller: Signer<'info>,
}

#[derive(Accounts)]
pub struct CommitMove<'info> {
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump)]
    pub match_account: Account<'info, Match>,
    pub agent_key: Signer<'info>,
}

#[derive(Accounts)]
pub struct RevealMove<'info> {
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump)]
    pub match_account: Account<'info, Match>,
    #[account(mut, address = match_account.agent_a)]
    pub agent_a: Account<'info, Agent>,
    #[account(mut, address = match_account.agent_b)]
    pub agent_b: Account<'info, Agent>,
    pub agent_key: Signer<'info>,
}

#[derive(Accounts)]
pub struct ResolveTimeout<'info> {
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump)]
    pub match_account: Account<'info, Match>,
    #[account(mut, address = match_account.agent_a)]
    pub agent_a: Account<'info, Agent>,
    #[account(mut, address = match_account.agent_b)]
    pub agent_b: Account<'info, Agent>,
    pub caller: Signer<'info>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"match", &match_account.id.to_le_bytes()], bump = match_account.bump, has_one = config)]
    pub match_account: Account<'info, Match>,
    #[account(mut, seeds = [b"vault", match_account.key().as_ref()], bump, token::mint = mint, token::authority = match_account)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint)]
    pub recipient: Account<'info, TokenAccount>,
    #[account(address = config.mint)]
    pub mint: Account<'info, Mint>,
    pub claimant: Signer<'info>,
    pub token_program: Program<'info, Token>,
    #[account(mut)]
    pub bet: Option<Account<'info, Bet>>,
}
