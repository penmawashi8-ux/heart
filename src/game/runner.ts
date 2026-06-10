import { botChoosePass, botChoosePlay } from "./bot";
import {
  createGame,
  playCard,
  resetGame,
  resolveTrick,
  startHand,
  submitPass,
  viewFor,
} from "./engine";
import { Card, GameOptions, GameState, GameView } from "./types";

const BOT_PLAY_DELAY = [650, 1100] as const;
const TRICK_PAUSE = 1500;
const HAND_PAUSE = 8000;

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * ゲーム進行を管理する。ホスト(またはローカル戦)で動き、
 * CPUの手番・トリック回収・ハンド進行のタイミングを制御して
 * 各席のビューを配信する。
 */
export class GameRunner {
  state: GameState;
  onView: (seat: number, view: GameView) => void = () => {};
  onFinished: () => void = () => {};
  private timers: ReturnType<typeof setTimeout>[] = [];
  private destroyed = false;

  constructor(names: string[], bots: boolean[], options: GameOptions) {
    this.state = createGame(names, bots, options);
  }

  begin(): void {
    this.broadcast();
    this.pump();
  }

  destroy(): void {
    this.destroyed = true;
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  private later(ms: number, fn: () => void): void {
    if (this.destroyed) return;
    this.timers.push(
      setTimeout(() => {
        if (!this.destroyed) fn();
      }, ms)
    );
  }

  broadcast(): void {
    for (let seat = 0; seat < 4; seat++) {
      this.onView(seat, viewFor(this.state, seat));
    }
  }

  /** 人間プレイヤーの操作 */
  humanPass(seat: number, cards: Card[]): string | null {
    const err = submitPass(this.state, seat, cards);
    if (!err) {
      this.broadcast();
      this.pump();
    }
    return err;
  }

  humanPlay(seat: number, card: Card): string | null {
    const err = playCard(this.state, seat, card);
    if (!err) {
      this.broadcast();
      this.pump();
    }
    return err;
  }

  /** 切断されたプレイヤーをCPUに引き継ぐ */
  takeOverByBot(seat: number): void {
    const p = this.state.players[seat];
    p.isBot = true;
    p.connected = false;
    p.name = `${p.name} (CPU)`;
    this.broadcast();
    this.pump();
  }

  rematch(): void {
    resetGame(this.state);
    this.broadcast();
    this.pump();
  }

  /** 状態に応じてCPU・進行処理を予約する */
  private pump(): void {
    const s = this.state;
    if (s.phase === "passing") {
      s.players.forEach((p, seat) => {
        if (p.isBot && !p.passSubmitted) {
          this.later(rand(800, 1600), () => {
            if (s.phase !== "passing" || s.players[seat].passSubmitted) return;
            submitPass(
              s,
              seat,
              botChoosePass(s.players[seat].hand, s.options.luckySeven)
            );
            this.broadcast();
            this.pump();
          });
        }
      });
      return;
    }
    if (s.phase === "playing") {
      const actor = s.players[s.turn];
      if (actor.isBot) {
        const turnAt = `${s.trickCount}-${s.turn}-${s.players[s.turn].hand.length}`;
        this.later(rand(...BOT_PLAY_DELAY), () => {
          const now = `${s.trickCount}-${s.turn}-${s.players[s.turn].hand.length}`;
          if (s.phase !== "playing" || !s.players[s.turn].isBot || now !== turnAt)
            return;
          const card = botChoosePlay(s, s.turn);
          playCard(s, s.turn, card);
          this.broadcast();
          this.pump();
        });
      }
      return;
    }
    if (s.phase === "trickEnd") {
      this.later(TRICK_PAUSE, () => {
        if (s.phase !== "trickEnd") return;
        resolveTrick(s);
        this.broadcast();
        this.pump();
      });
      return;
    }
    if (s.phase === "handEnd") {
      this.later(HAND_PAUSE, () => {
        if (s.phase !== "handEnd") return;
        startHand(s);
        this.broadcast();
        this.pump();
      });
      return;
    }
    if (s.phase === "gameEnd") {
      this.onFinished();
    }
  }
}
