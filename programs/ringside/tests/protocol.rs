use anchor_lang::prelude::Pubkey;
use ringside::protocol::commitment_hash;

#[test]
fn commit_preimage_has_exact_fixed_width_encoding() {
    let hash = commitment_hash(Pubkey::new_from_array([1; 32]), 1, 0, 12, [7; 32]);
    assert_eq!(
        hash,
        [
            0x6d, 0x35, 0xe8, 0xe4, 0xea, 0xb7, 0xf0, 0x22, 0xe9, 0x34, 0xb8, 0x11, 0xc1, 0xa2,
            0x5b, 0xd2, 0x16, 0x5a, 0x1d, 0x12, 0xc9, 0x5c, 0x03, 0x19, 0x3a, 0xcc, 0x37, 0xdd,
            0x93, 0xe6, 0x1e, 0x43,
        ]
    );
}

#[test]
fn changed_action_changes_commitment() {
    let key = Pubkey::new_from_array([1; 32]);
    assert_ne!(
        commitment_hash(key, 1, 0, 12, [7; 32]),
        commitment_hash(key, 1, 0, 11, [7; 32])
    );
}
