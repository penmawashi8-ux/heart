import { CardId, GameOptions, GameView } from "../game/types";

export const PROTOCOL_VERSION = 1;
export const ROOM_PREFIX = "scarletmoon-v1-room-";
export const FREE_PREFIX = "scarletmoon-v1-free-";
export const FREE_SLOTS = 8;

export interface LobbyPlayer {
  name: string;
  isBot: boolean;
  isHost: boolean;
}

export interface LobbyInfo {
  code: string | null; // フリーマッチは null
  isFree: boolean;
  players: LobbyPlayer[];
  options: GameOptions;
  countdown: number | null; // フリーマッチ自動開始までの秒数
}

/** ゲスト → ホスト */
export type ClientMessage =
  | { t: "hello"; v: number; name: string }
  | { t: "pass"; cards: CardId[] }
  | { t: "play"; card: CardId };

/** ホスト → ゲスト */
export type ServerMessage =
  | { t: "lobby"; lobby: LobbyInfo }
  | { t: "state"; view: GameView }
  | { t: "rejected"; reason: string }
  | { t: "error"; msg: string };

export function makeRoomCode(): string {
  // 紛らわしい文字 (0/O, 1/I/L) を除いた英数字6桁
  const chars = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function roomPeerId(code: string): string {
  return ROOM_PREFIX + code.toUpperCase();
}

export function freePeerId(slot: number): string {
  return FREE_PREFIX + slot;
}
