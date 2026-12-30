import type { MatchState, PacingMode, PlayerColor } from '../../src/engine';
import type { RoomStatus } from '../../src/protocol';
import type { RoomRecord, StoredSeat } from './room-logic';

const MAX_ACTION_RECEIPTS_PER_PLAYER = 50;

interface RoomMetaRow extends Record<string, SqlStorageValue> {
  id: number;
  code: string;
  status: string;
  max_players: number;
  variant_id: string;
  pacing_mode: string;
  host_player_id: string;
  seq: number;
  match_json: string | null;
  expires_at_ms: number | null;
  cpu_step_at_ms: number | null;
  prompt_deadline_ms: number | null;
}

interface RoomSeatRow extends Record<string, SqlStorageValue> {
  seat_index: number;
  player_id: string;
  name: string;
  color: string;
  token_hash: string;
  ready: number;
  connected: number;
  bot_takeover: number;
  grace_deadline_ms: number | null;
}

interface ActionReceiptRow extends Record<string, SqlStorageValue> {
  response_json: string;
}

export function initRoomSchema(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS room_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      code TEXT NOT NULL,
      status TEXT NOT NULL,
      max_players INTEGER NOT NULL,
      variant_id TEXT NOT NULL,
      pacing_mode TEXT NOT NULL DEFAULT 'classic',
      host_player_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      match_json TEXT,
      expires_at_ms INTEGER,
      cpu_step_at_ms INTEGER,
      prompt_deadline_ms INTEGER
    );
    CREATE TABLE IF NOT EXISTS room_seats (
      seat_index INTEGER PRIMARY KEY,
      player_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      ready INTEGER NOT NULL,
      connected INTEGER NOT NULL,
      bot_takeover INTEGER NOT NULL,
      grace_deadline_ms INTEGER
    );
    CREATE TABLE IF NOT EXISTS action_receipts (
      player_id TEXT NOT NULL,
      client_action_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      PRIMARY KEY (player_id, client_action_id)
    );
  `);

  const columns = sql
    .exec<{ name: string }>('PRAGMA table_info(room_meta)')
    .toArray()
    .map((col) => col.name);
  if (!columns.includes('prompt_deadline_ms')) {
    sql.exec('ALTER TABLE room_meta ADD COLUMN prompt_deadline_ms INTEGER');
  }
  if (!columns.includes('pacing_mode')) {
    sql.exec("ALTER TABLE room_meta ADD COLUMN pacing_mode TEXT NOT NULL DEFAULT 'classic'");
  }
}

export function loadRoom(sql: SqlStorage): RoomRecord | null {
  const metaRows = sql.exec<RoomMetaRow>('SELECT * FROM room_meta WHERE id = 1').toArray();
  if (metaRows.length === 0) {
    return null;
  }
  const meta = metaRows[0];
  const seatRows = sql
    .exec<RoomSeatRow>('SELECT * FROM room_seats ORDER BY seat_index ASC')
    .toArray();

  const seats: StoredSeat[] = seatRows.map((row) => ({
    playerId: row.player_id,
    name: row.name,
    color: row.color as PlayerColor,
    isHost: row.player_id === meta.host_player_id,
    ready: row.ready === 1,
    connected: row.connected === 1,
    botTakeover: row.bot_takeover === 1,
    graceDeadlineMs: row.grace_deadline_ms,
    tokenHash: row.token_hash,
  }));

  return {
    code: meta.code,
    status: meta.status as RoomStatus,
    maxPlayers: meta.max_players as 2 | 3 | 4,
    variantId: meta.variant_id,
    pacingMode: (meta.pacing_mode === 'balanced' ? 'balanced' : 'classic') as PacingMode,
    hostPlayerId: meta.host_player_id,
    seq: meta.seq,
    match: meta.match_json === null ? null : (JSON.parse(meta.match_json) as MatchState),
    seats,
    expiresAtMs: meta.expires_at_ms,
    cpuStepAtMs: meta.cpu_step_at_ms,
    promptDeadlineMs: meta.prompt_deadline_ms ?? null,
  };
}

export function saveRoom(storage: DurableObjectStorage, record: RoomRecord): void {
  const sql = storage.sql;
  storage.transactionSync(() => {
    sql.exec(
      `INSERT OR REPLACE INTO room_meta (
        id, code, status, max_players, variant_id, pacing_mode, host_player_id, seq, match_json, expires_at_ms, cpu_step_at_ms, prompt_deadline_ms
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      record.code,
      record.status,
      record.maxPlayers,
      record.variantId,
      record.pacingMode,
      record.hostPlayerId,
      record.seq,
      record.match === null ? null : JSON.stringify(record.match),
      record.expiresAtMs,
      record.cpuStepAtMs,
      record.promptDeadlineMs
    );
    sql.exec('DELETE FROM room_seats');
    for (let i = 0; i < record.seats.length; i += 1) {
      const seat = record.seats[i];
      sql.exec(
        `INSERT INTO room_seats (
          seat_index, player_id, name, color, token_hash, ready, connected, bot_takeover, grace_deadline_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        i,
        seat.playerId,
        seat.name,
        seat.color,
        seat.tokenHash,
        seat.ready ? 1 : 0,
        seat.connected ? 1 : 0,
        seat.botTakeover ? 1 : 0,
        seat.graceDeadlineMs
      );
    }
  });
}

export function getActionReceipt(
  sql: SqlStorage,
  playerId: string,
  clientActionId: string
): string | null {
  const rows = sql
    .exec<ActionReceiptRow>(
      'SELECT response_json FROM action_receipts WHERE player_id = ? AND client_action_id = ?',
      playerId,
      clientActionId
    )
    .toArray();
  return rows.length > 0 ? rows[0].response_json : null;
}

export function saveActionReceipt(
  sql: SqlStorage,
  playerId: string,
  clientActionId: string,
  seq: number,
  responseJson: string
): void {
  sql.exec(
    `INSERT OR REPLACE INTO action_receipts (player_id, client_action_id, seq, response_json)
     VALUES (?, ?, ?, ?)`,
    playerId,
    clientActionId,
    seq,
    responseJson
  );
  sql.exec(
    `DELETE FROM action_receipts
     WHERE player_id = ?
       AND client_action_id NOT IN (
         SELECT client_action_id FROM action_receipts
         WHERE player_id = ?
         ORDER BY seq DESC
         LIMIT ?
       )`,
    playerId,
    playerId,
    MAX_ACTION_RECEIPTS_PER_PLAYER
  );
}

export function deleteRoom(storage: DurableObjectStorage): void {
  const sql = storage.sql;
  storage.transactionSync(() => {
    sql.exec('DELETE FROM action_receipts');
    sql.exec('DELETE FROM room_seats');
    sql.exec('DELETE FROM room_meta');
  });
}
