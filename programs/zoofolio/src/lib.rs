//! Pawkaroo's on-chain half.
//!
//! A parent familiar is a Token-2022 mint with the `NonTransferable` extension,
//! one per wallet, gated by that wallet's Seeker Genesis Token. An offspring is
//! an ordinary Token-2022 mint, because that is the part allowed to change
//! hands. The genome and the lineage live in the familiar account, not in token
//! metadata, so the binding is readable without a metadata program.
//!
//! Tokens are held in a program-derived token account (`["token", familiar]`)
//! rather than an ATA: this program cannot sign for an ATA address, and keeping
//! the account derived from the familiar makes adoption a single instruction.
//! The wallet is still the token authority and can move or burn its offspring.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    program::{invoke, invoke_signed},
    program_pack::Pack,
    system_instruction,
    sysvar::rent::Rent,
    sysvar::Sysvar,
};
use spl_token_2022::{
    extension::{ExtensionType, StateWithExtensions},
    instruction as token_ix,
    state::{Account as TokenAccount, Mint},
    ID as TOKEN_2022_ID,
};

declare_id!("Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz");

pub const CONFIG_SEED: &[u8] = b"config";
pub const FAMILIAR_SEED: &[u8] = b"familiar";
pub const PARENT_MINT_SEED: &[u8] = b"parent-mint";
pub const OFFSPRING_SEED: &[u8] = b"offspring";
pub const OFFSPRING_MINT_SEED: &[u8] = b"offspring-mint";
pub const TOKEN_SEED: &[u8] = b"token";

#[program]
pub mod zoofolio {
    use super::*;

    /// One configuration per deployment: which mint counts as a Genesis Token,
    /// and whether wallets without one are allowed in the open tier.
    pub fn initialize(ctx: Context<Initialize>, genesis_mint: Pubkey, open_tier: bool) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.genesis_mint = genesis_mint;
        config.open_tier = open_tier;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    /// Adopt the signer's one soulbound parent, bound to the asset it was read
    /// from. `require_genesis` is the tier choice: true demands a Seeker Genesis
    /// Token and ignores nothing, false is the open tier and is only accepted
    /// when the configuration allows it. The genesis account slot must still be
    /// filled in open-tier calls, because an instruction cannot omit a middle
    /// account; it is simply not read.
    pub fn adopt(
        ctx: Context<Adopt>,
        asset_id: String,
        genome_hash: [u8; 32],
        require_genesis: bool,
    ) -> Result<()> {
        require!(!asset_id.is_empty() && asset_id.len() <= 64, ZooError::BadAssetId);

        let config = &ctx.accounts.config;
        if require_genesis {
            verify_genesis(
                &ctx.accounts.genesis_token_account,
                &config.genesis_mint,
                &ctx.accounts.owner.key(),
            )?;
        } else {
            require!(config.open_tier, ZooError::OpenTierClosed);
        }

        let owner = ctx.accounts.owner.to_account_info();
        let mint = ctx.accounts.mint.to_account_info();
        let token_account = ctx.accounts.token_account.to_account_info();
        let authority = ctx.accounts.config.to_account_info();

        let mint_bump = [ctx.bumps.mint];
        let token_bump = [ctx.bumps.token_account];
        let config_bump = [config.bump];
        issue_token(
            &ctx.accounts.system_program.to_account_info(),
            &owner,
            &mint,
            &token_account,
            &authority,
            &Rent::get()?,
            ExtensionType::try_calculate_account_len::<Mint>(&[ExtensionType::NonTransferable])
                .map_err(|_| ZooError::MintLayout)?,
            &[&[PARENT_MINT_SEED, owner.key.as_ref(), &mint_bump]],
            &[&[TOKEN_SEED, ctx.accounts.familiar.key().as_ref(), &token_bump]],
            &[&[CONFIG_SEED, &config_bump]],
            true,
        )?;

        let familiar = &mut ctx.accounts.familiar;
        familiar.owner = ctx.accounts.owner.key();
        familiar.mint = mint.key();
        familiar.asset_id = asset_id;
        familiar.genome_hash = genome_hash;
        familiar.generation = 1;
        familiar.lineage_hash = [0u8; 32];
        familiar.parent_a = Pubkey::default();
        familiar.partner_asset_id = String::new();
        familiar.partner_genome_hash = [0u8; 32];
        familiar.bump = ctx.bumps.familiar;
        Ok(())
    }

    /// Breed the signer's parent with a second asset. The partner is an asset,
    /// not a familiar: the app derives its genome off chain, and only the
    /// signer's own parent needs to exist on chain. The partner genome hash is
    /// part of the offspring's seeds, so the same pair always maps to the same
    /// child account, and a repeat breed fails instead of minting twice.
    pub fn breed(
        ctx: Context<Breed>,
        asset_id: String,
        genome_hash: [u8; 32],
        lineage_hash: [u8; 32],
        partner_asset_id: String,
        partner_genome_hash: [u8; 32],
    ) -> Result<()> {
        require!(!asset_id.is_empty() && asset_id.len() <= 64, ZooError::BadAssetId);
        require!(
            !partner_asset_id.is_empty() && partner_asset_id.len() <= 64,
            ZooError::BadAssetId
        );
        require!(
            ctx.accounts.parent.asset_id != partner_asset_id,
            ZooError::SelfBreed
        );

        let owner = ctx.accounts.owner.to_account_info();
        let mint = ctx.accounts.mint.to_account_info();
        let token_account = ctx.accounts.token_account.to_account_info();
        let authority = ctx.accounts.config.to_account_info();

        let mint_bump = [ctx.bumps.mint];
        let token_bump = [ctx.bumps.token_account];
        let config_bump = [ctx.accounts.config.bump];
        issue_token(
            &ctx.accounts.system_program.to_account_info(),
            &owner,
            &mint,
            &token_account,
            &authority,
            &Rent::get()?,
            Mint::LEN,
            &[&[
                OFFSPRING_MINT_SEED,
                ctx.accounts.parent.key().as_ref(),
                partner_genome_hash.as_slice(),
                &mint_bump,
            ]],
            &[&[TOKEN_SEED, ctx.accounts.familiar.key().as_ref(), &token_bump]],
            &[&[CONFIG_SEED, &config_bump]],
            false,
        )?;

        let familiar = &mut ctx.accounts.familiar;
        familiar.owner = ctx.accounts.owner.key();
        familiar.mint = mint.key();
        familiar.asset_id = asset_id;
        familiar.genome_hash = genome_hash;
        familiar.generation = 2;
        familiar.lineage_hash = lineage_hash;
        familiar.parent_a = ctx.accounts.parent.key();
        familiar.partner_asset_id = partner_asset_id;
        familiar.partner_genome_hash = partner_genome_hash;
        familiar.bump = ctx.bumps.familiar;
        Ok(())
    }
}

/// The Genesis Token check: a real Token-2022 account, holding that exact mint,
/// owned by this wallet, with at least one token. Anything else is a refusal.
fn verify_genesis(account: &UncheckedAccount, genesis_mint: &Pubkey, owner: &Pubkey) -> Result<()> {
    require_keys_eq!(*account.owner, TOKEN_2022_ID, ZooError::GenesisRequired);
    let data = account.try_borrow_data()?;
    let token = StateWithExtensions::<TokenAccount>::unpack(&data).map_err(|_| ZooError::GenesisRequired)?;
    require_keys_eq!(token.base.mint, *genesis_mint, ZooError::GenesisRequired);
    require_keys_eq!(token.base.owner, *owner, ZooError::GenesisRequired);
    require!(token.base.amount >= 1, ZooError::GenesisRequired);
    Ok(())
}

/// Create the mint, initialise it, create the holder token account and mint one
/// token into it. Both instructions go through this, so a parent and an
/// offspring differ in exactly one flag: the `NonTransferable` extension.
#[allow(clippy::too_many_arguments)]
fn issue_token<'info>(
    system_program: &AccountInfo<'info>,
    owner: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    token_account: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    rent: &Rent,
    mint_space: usize,
    mint_seeds: &[&[&[u8]]],
    token_seeds: &[&[&[u8]]],
    authority_seeds: &[&[&[u8]]],
    non_transferable: bool,
) -> Result<()> {
    if !mint.data_is_empty() || !token_account.data_is_empty() {
        return Err(ZooError::MintAlreadyInitialized.into());
    }

    invoke_signed(
        &system_instruction::create_account(
            owner.key,
            mint.key,
            rent.minimum_balance(mint_space),
            mint_space as u64,
            &TOKEN_2022_ID,
        ),
        &[owner.clone(), mint.clone(), system_program.clone()],
        mint_seeds,
    )?;

    if non_transferable {
        invoke(
            &token_ix::initialize_non_transferable_mint(&TOKEN_2022_ID, mint.key)?,
            &[mint.clone()],
        )?;
    }
    invoke(
        &token_ix::initialize_mint2(&TOKEN_2022_ID, mint.key, authority.key, None, 0)?,
        &[mint.clone()],
    )?;

    // A non-transferable mint forces two extensions on every holder account, so
    // the account has to be allocated for them before it is initialised.
    let token_space = if non_transferable {
        ExtensionType::try_calculate_account_len::<TokenAccount>(&[
            ExtensionType::ImmutableOwner,
            ExtensionType::NonTransferableAccount,
        ])
        .map_err(|_| ZooError::MintLayout)?
    } else {
        TokenAccount::LEN
    };
    invoke_signed(
        &system_instruction::create_account(
            owner.key,
            token_account.key,
            rent.minimum_balance(token_space),
            token_space as u64,
            &TOKEN_2022_ID,
        ),
        &[owner.clone(), token_account.clone(), system_program.clone()],
        token_seeds,
    )?;
    invoke(
        &token_ix::initialize_account3(&TOKEN_2022_ID, token_account.key, mint.key, owner.key)?,
        &[token_account.clone(), mint.clone()],
    )?;

    invoke_signed(
        &token_ix::mint_to(&TOKEN_2022_ID, mint.key, token_account.key, authority.key, &[], 1)?,
        &[mint.clone(), token_account.clone(), authority.clone()],
        authority_seeds,
    )?;
    Ok(())
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::LEN, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Adopt<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = owner,
        space = 8 + Familiar::LEN,
        seeds = [FAMILIAR_SEED, owner.key().as_ref()],
        bump
    )]
    pub familiar: Account<'info, Familiar>,
    /// CHECK: created by this instruction as a Token-2022 mint, then initialised.
    #[account(mut, seeds = [PARENT_MINT_SEED, owner.key().as_ref()], bump)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: created by this instruction as the familiar's token account.
    #[account(mut, seeds = [TOKEN_SEED, familiar.key().as_ref()], bump)]
    pub token_account: UncheckedAccount<'info>,
    /// CHECK: the Seeker Genesis Token account, verified in the handler when the
    /// genesis tier is requested and ignored in the open tier.
    pub genesis_token_account: UncheckedAccount<'info>,
    /// CHECK: the Token-2022 program this instruction calls into.
    #[account(constraint = token_program.key() == TOKEN_2022_ID @ ZooError::BadTokenProgram)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(asset_id: String, genome_hash: [u8; 32], lineage_hash: [u8; 32], partner_asset_id: String, partner_genome_hash: [u8; 32])]
pub struct Breed<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        constraint = parent.owner == owner.key() @ ZooError::NotOwner,
        constraint = parent.generation == 1 @ ZooError::ParentGeneration,
    )]
    pub parent: Account<'info, Familiar>,
    #[account(
        init,
        payer = owner,
        space = 8 + Familiar::LEN,
        seeds = [OFFSPRING_SEED, parent.key().as_ref(), partner_genome_hash.as_ref()],
        bump
    )]
    pub familiar: Account<'info, Familiar>,
    /// CHECK: created by this instruction as a Token-2022 mint, then initialised.
    #[account(
        mut,
        seeds = [OFFSPRING_MINT_SEED, parent.key().as_ref(), partner_genome_hash.as_ref()],
        bump
    )]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: created by this instruction as the familiar's token account.
    #[account(mut, seeds = [TOKEN_SEED, familiar.key().as_ref()], bump)]
    pub token_account: UncheckedAccount<'info>,
    /// CHECK: the Token-2022 program this instruction calls into.
    #[account(constraint = token_program.key() == TOKEN_2022_ID @ ZooError::BadTokenProgram)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[account]
pub struct Config {
    pub admin: Pubkey,
    pub genesis_mint: Pubkey,
    pub open_tier: bool,
    pub bump: u8,
}

impl Config {
    pub const LEN: usize = 32 + 32 + 1 + 1;
}

#[account]
pub struct Familiar {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub asset_id: String,
    pub genome_hash: [u8; 32],
    pub generation: u8,
    pub lineage_hash: [u8; 32],
    pub parent_a: Pubkey,
    pub partner_asset_id: String,
    pub partner_genome_hash: [u8; 32],
    pub bump: u8,
}

impl Familiar {
    /// Fixed size, so a long asset id cannot make adoption unrentable later.
    pub const LEN: usize = 32 + 32 + (4 + 64) + 32 + 1 + 32 + 32 + (4 + 64) + 32 + 1;
}

#[error_code]
pub enum ZooError {
    #[msg("a familiar is already adopted by this wallet")]
    AlreadyAdopted,
    #[msg("a Seeker Genesis Token is required to adopt")]
    GenesisRequired,
    #[msg("the open tier is closed on this deployment")]
    OpenTierClosed,
    #[msg("this wallet does not own that familiar")]
    NotOwner,
    #[msg("only generation-one familiars can breed")]
    ParentGeneration,
    #[msg("a familiar cannot breed with the asset it was born from")]
    SelfBreed,
    #[msg("the mint account already exists")]
    MintAlreadyInitialized,
    #[msg("the mint layout could not be computed")]
    MintLayout,
    #[msg("the token program must be Token-2022")]
    BadTokenProgram,
    #[msg("the asset id must be 1 to 64 characters")]
    BadAssetId,
}
