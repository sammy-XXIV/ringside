use anchor_lang::prelude::Pubkey;
use solana_sha256_hasher::hashv;

/// SHA-256(match[32] || turn[1] || side[1] || action[1] || salt[32]).
pub fn commitment_hash(
    match_key: Pubkey,
    turn: u8,
    side: u8,
    action: u8,
    salt: [u8; 32],
) -> [u8; 32] {
    let match_bytes = match_key.to_bytes();
    hashv(&[
        match_bytes.as_ref(),
        &[turn],
        &[side],
        &[action],
        salt.as_ref(),
    ])
    .to_bytes()
}
