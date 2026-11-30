// AI-authored (Claude Code), feature 009.
/**
 * Whether the wallet is open. Server only. It stays closed unless WALLET_ENABLED is
 * exactly "true": real customers must not be led to send money before the release
 * checks of Phase 9, while no admin screen and no way to spend it may exist.
 * The navigation may be rendered at build time, so restart or rebuild after a change.
 */
export const walletEnabled = () => process.env.WALLET_ENABLED === 'true';
