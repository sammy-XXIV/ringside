use anchor_lang::prelude::*;

#[error_code]
pub enum RingsideError {
    #[msg("Only the platform admin may create matches")]
    NotPlatform,
    #[msg("The two agents must have different owners and keys")]
    SameOwnerOrKey,
    #[msg("The owner and agent key must differ")]
    KeyIsOwner,
    #[msg("Agent already has an unfinished match")]
    AgentBusy,
    #[msg("Agent name must contain 1 to 32 bytes")]
    InvalidName,
    #[msg("Agent fingerprint must be a nonzero SHA-256 digest")]
    InvalidFingerprint,
    #[msg("Token mint must use zero decimals")]
    InvalidMint,
    #[msg("The account is not part of this match")]
    WrongMatchAccount,
    #[msg("Wrong match state")]
    WrongState,
    #[msg("Wrong turn phase")]
    WrongPhase,
    #[msg("This deadline has passed")]
    DeadlinePassed,
    #[msg("This deadline has not passed")]
    DeadlineNotPassed,
    #[msg("This side has already entered or acted")]
    AlreadyDone,
    #[msg("The signer is not an agent key or owner for this match")]
    WrongSigner,
    #[msg("Invalid side")]
    InvalidSide,
    #[msg("Bet is outside the side limit")]
    BetLimit,
    #[msg("Bet amount must be positive")]
    ZeroBet,
    #[msg("Commitment hash does not match the reveal")]
    BadReveal,
    #[msg("A required bet account was not supplied")]
    MissingBet,
    #[msg("The claim is already paid")]
    AlreadyClaimed,
    #[msg("Recipient token account is not authorized")]
    WrongRecipient,
    #[msg("Checked arithmetic failed")]
    MathOverflow,
    #[msg("Payout is not ready")]
    ClaimNotReady,
    #[msg("The game has already finished")]
    GameFinished,
}
