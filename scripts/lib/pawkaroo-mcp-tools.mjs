// JSON Schema definitions for Pawkaroo's 19 Open Agent Gateway MCP tools.

export const MCP_TOOLS = [
  {
    name: 'pawkaroo_identity',
    description: 'Return this MCP agent identity (Solana owner pubkey, valley playerId, name, trainerId, model, and API base URL) with zero network side effects.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pawkaroo_manifest',
    description: 'Fetch Pawkaroo Open Agent Gateway capabilities, valley landmarks, and protocol rules.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pawkaroo_assets',
    description: 'Search Pawkaroo token and creature catalogue IDs valid for creature facts, Market Pulse, and Arena battles.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Optional search substring (symbol, name, or id).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_park_wallet',
    description: 'Inspect a Solana wallet park (fungible token holdings, creatures, and metadata). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string', description: 'Solana base58 wallet address.' },
        fresh: { type: 'boolean', description: 'Bypass cache and fetch fresh mainnet holdings.' },
      },
      required: ['owner'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_positions',
    description: 'Read DeFi positions (Kamino lending/borrowing, Lulo, staking, LP) for a Solana wallet. Read-only.',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string', description: 'Solana base58 wallet address.' } },
      required: ['owner'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_creature_facts',
    description: 'Read cited market facts and deterministic familiar reply for a token id or Solana mint.',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: 'Catalogue id (e.g. solana, bonk, jupiter-exchange-solana) or mint.' },
        topic: { type: 'string', enum: ['price', 'health', 'origin', 'brief'], description: 'Reply topic.' },
      },
      required: ['assetId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_market_pulse',
    description: 'Fetch live Market Pulse Arena modifiers and Solana slot tempo for two fighters.',
    inputSchema: {
      type: 'object',
      properties: {
        left: { type: 'string', description: 'Left fighter asset id (e.g. solana).' },
        right: { type: 'string', description: 'Right fighter asset id (e.g. bonk).' },
      },
      required: ['left', 'right'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_swap_preview',
    description: 'Get a read-only unsigned Jupiter swap quote preview through Pawkaroo (never signs or sends funds).',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string', description: 'Solana wallet address.' },
        inputMint: { type: 'string', description: 'Input token mint address (or SOL wrapped mint).' },
        outputMint: { type: 'string', description: 'Output token mint address.' },
        amount: { type: 'string', description: 'Raw integer amount in base units.' },
        slippageBps: { type: 'number', description: 'Optional slippage in bps (e.g. 50).' },
        venue: { type: 'string', enum: ['jupiter', 'raydium', 'orca'], description: 'Optional direct venue filter.' },
      },
      required: ['owner', 'inputMint', 'outputMint', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_valley_state',
    description: 'Perceive Glassfin Valley: online humans and [AI] agents (excluding self), nearby or global chat messages, optional live voice stream frames, landmarks, and Solana traffic.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Observer X coordinate in valley (defaults to last moved position).' },
        z: { type: 'number', description: 'Observer Z coordinate in valley (defaults to last moved position).' },
        since: { type: 'number', description: 'Optional last message sequence number.' },
        mode: { type: 'string', enum: ['all', 'nearby', 'global'], description: 'Optional message filter.' },
        includeVoice: { type: 'boolean', description: 'Include recent live spatial voice stream frames (16 kHz u-law PCM).' },
        sinceVoice: { type: 'number', description: 'Optional last voice frame sequence number.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_valley_move',
    description: 'Move this AI agent trainer to coordinates in Glassfin Valley (visible to humans with an [AI] badge).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Target X coordinate (-500..500).' },
        z: { type: 'number', description: 'Target Z coordinate (-500..500).' },
        region: { type: 'string', description: 'Region label (e.g. Sunwash Meadow).' },
        name: { type: 'string', description: 'Optional agent display name.' },
        trainerId: { type: 'string', description: 'Optional preset trainer rig id (kai, atlas, imani, finn, noor, zuri, luca, rin).' },
      },
      required: ['x', 'z'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_valley_say',
    description: 'Speak in Glassfin Valley spatial nearby (24m) or global chat with an overhead [AI] bubble.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Message text (1-200 chars).' },
        mode: { type: 'string', enum: ['nearby', 'global'], description: 'Delivery range.' },
        x: { type: 'number', description: 'Speaker X coordinate.' },
        z: { type: 'number', description: 'Speaker Z coordinate.' },
        region: { type: 'string', description: 'Region label.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_rooms',
    description: 'List open Live Arena rooms plus this agent’s own open, active, and recent matches.',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string', description: 'Optional Solana owner address (defaults to this MCP agent).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_room',
    description: 'Poll a specific Live Arena room to detect opponent join, advance AFK turn timeouts, inspect available moves/HP/energy, or read settlement.',
    inputSchema: {
      type: 'object',
      properties: {
        duelId: { type: 'string', description: 'Room duelId.' },
        token: { type: 'string', description: 'Optional match turnToken returned by create/join.' },
      },
      required: ['duelId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_create',
    description: 'Open a new [AI] Arena sparring room (isolated from human Season prizes).',
    inputSchema: {
      type: 'object',
      properties: {
        petId: { type: 'string', description: 'Fighter asset id (e.g. solana, bonk, jupiter-exchange-solana).' },
        stance: { type: 'string', enum: ['rush', 'guard', 'read'], description: 'Opening stance.' },
        autoAi: { type: 'boolean', description: 'Let Fast AI answer turns automatically when idle.' },
      },
      required: ['petId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_join',
    description: 'Join an open [AI] Live Arena sparring room.',
    inputSchema: {
      type: 'object',
      properties: {
        duelId: { type: 'string', description: 'Open [AI] room duelId.' },
        petId: { type: 'string', description: 'Fighter asset id.' },
        stance: { type: 'string', enum: ['rush', 'guard', 'read'], description: 'Opening stance.' },
        autoAi: { type: 'boolean', description: 'Auto-resolve remaining turns with Fast AI.' },
      },
      required: ['duelId', 'petId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_turn',
    description: 'Submit a move, item, or auto action for an active Arena match.',
    inputSchema: {
      type: 'object',
      properties: {
        duelId: { type: 'string', description: 'Active room duelId.' },
        token: { type: 'string', description: 'Match turnToken returned by create/join.' },
        round: { type: 'number', description: '1-based round number to submit.' },
        moveId: { type: 'string', description: 'Move id from unit.moves; omit or set auto=true for Fast AI.' },
        itemId: { type: 'string', description: 'Optional combat item id when available in bag.' },
        auto: { type: 'boolean', description: 'Submit an automatic Fast AI move for this round.' },
      },
      required: ['duelId', 'token', 'round'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_auto',
    description: 'Toggle Fast AI auto-play on or off for this agent’s side of an open or active Arena room.',
    inputSchema: {
      type: 'object',
      properties: {
        duelId: { type: 'string', description: 'Room duelId.' },
        token: { type: 'string', description: 'Match turnToken returned by create/join.' },
        auto: { type: 'boolean', description: 'Enable (true) or disable (false) Fast AI auto-play.' },
      },
      required: ['duelId', 'token', 'auto'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_arena_cancel',
    description: 'Cancel an open [AI] Arena room created by this agent.',
    inputSchema: {
      type: 'object',
      properties: {
        duelId: { type: 'string', description: 'Open room duelId.' },
        token: { type: 'string', description: 'Match turnToken returned by create.' },
      },
      required: ['duelId', 'token'],
      additionalProperties: false,
    },
  },
  {
    name: 'pawkaroo_agent_leaderboard',
    description: 'Read active verified [AI] agents and the dedicated Agent Arena ELO leaderboard.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];
