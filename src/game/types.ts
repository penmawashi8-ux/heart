export type Suit = "S" | "H" | "D" | "C";

export interface Card {
  suit: Suit;
  rank: number; // 2..14 (11=J, 12=Q, 13=K, 14=A)
}

export type CardId = string; // e.g. "S12"

export type PassDirection = "left" | "right" | "across" | "none";

export type Phase = "passing" | "playing" | "trickEnd" | "handEnd" | "gameEnd";

export interface GameOptions {
  /** ゲーム終了点(この点数ぶんマイナスに達したら終了)。40〜100 */
  endScore: number;
  /** カード交換(パス)あり */
  passing: boolean;
  /** シュート・ザ・ムーンあり */
  shootTheMoon: boolean;
  /** オリジナル: ブラッドムーン(3ハンドごとに♥の減点が2倍) */
  bloodMoon: boolean;
  /** オリジナル: ラッキーセブン(♥7は-1点ではなく+7点) */
  luckySeven: boolean;
  /** オリジナル: ダイヤのJを取ると+10点 */
  jackBonus: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = {
  endScore: 100,
  passing: true,
  shootTheMoon: true,
  bloodMoon: true,
  luckySeven: true,
  jackBonus: false,
};

export interface PlayerState {
  name: string;
  isBot: boolean;
  connected: boolean;
  hand: Card[];
  taken: Card[]; // このハンドで取ったカード
  score: number; // 累計(マイナスが悪い)
  passSubmitted: Card[] | null;
}

export interface TrickState {
  leader: number;
  plays: (Card | null)[]; // index = seat
}

export interface HandResultLine {
  hearts: number; // 取ったハート枚数
  tookQS: boolean;
  tookJD: boolean;
  tookLucky7: boolean;
  shotMoon: boolean;
  delta: number; // このハンドの得点増減
}

export interface HandResult {
  lines: HandResultLine[];
  moonShooter: number | null;
  bloodMoon: boolean;
}

export interface GameState {
  options: GameOptions;
  handNumber: number; // 1-based
  phase: Phase;
  players: PlayerState[];
  turn: number; // 現在の手番 seat
  trick: TrickState;
  trickCount: number; // 完了したトリック数
  heartsBroken: boolean;
  passDirection: PassDirection;
  bloodMoon: boolean; // このハンドがブラッドムーンか
  lastTrick: { leader: number; plays: Card[]; winner: number } | null;
  handResult: HandResult | null;
  winner: number | null; // gameEnd 時
}

/** プレイヤーごとに見せてよい情報だけを含むビュー */
export interface PlayerView {
  name: string;
  isBot: boolean;
  connected: boolean;
  handCount: number;
  score: number;
  heartsTaken: number;
  tookQS: boolean;
  passReady: boolean;
}

export interface GameView {
  you: number;
  phase: Phase;
  handNumber: number;
  passDirection: PassDirection;
  bloodMoon: boolean;
  heartsBroken: boolean;
  players: PlayerView[];
  hand: Card[];
  legal: CardId[];
  trick: TrickState;
  turn: number;
  trickCount: number;
  lastTrick: { leader: number; plays: Card[]; winner: number } | null;
  handResult: HandResult | null;
  winner: number | null;
  options: GameOptions;
}

export function cardId(c: Card): CardId {
  return `${c.suit}${c.rank}`;
}

export function parseCard(id: CardId): Card {
  return { suit: id[0] as Suit, rank: parseInt(id.slice(1), 10) };
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export const SUIT_ORDER: Suit[] = ["C", "D", "S", "H"];

export function rankLabel(rank: number): string {
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  if (rank === 14) return "A";
  return String(rank);
}

export function suitSymbol(suit: Suit): string {
  return { S: "♠", H: "♥", D: "♦", C: "♣" }[suit];
}
