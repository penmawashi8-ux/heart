/**
 * エンジンの整合性チェック: CPU4人で大量のゲームを回し、
 * ルール違反・点数の不整合がないか検証する。
 */
import { botChoosePass, botChoosePlay } from "../src/game/bot";
import {
  createGame,
  legalPlays,
  playCard,
  resolveTrick,
  startHand,
  submitPass,
} from "../src/game/engine";
import { DEFAULT_OPTIONS, GameOptions } from "../src/game/types";

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function runGame(options: GameOptions): void {
  const state = createGame(
    ["A", "B", "C", "D"],
    [true, true, true, true],
    options
  );
  let guard = 0;
  while (state.phase !== "gameEnd") {
    guard++;
    assert(guard < 100000, "game did not terminate");
    if (state.phase === "passing") {
      for (let seat = 0; seat < 4; seat++) {
        if (!state.players[seat].passSubmitted) {
          const err = submitPass(
            state,
            seat,
            botChoosePass(state.players[seat].hand, options.luckySeven)
          );
          assert(!err, `pass error: ${err}`);
        }
      }
    } else if (state.phase === "playing") {
      const seat = state.turn;
      const legal = legalPlays(state, seat);
      assert(legal.length > 0, "no legal plays");
      const card = botChoosePlay(state, seat);
      assert(
        legal.some((c) => c.suit === card.suit && c.rank === card.rank),
        "bot chose illegal card"
      );
      const err = playCard(state, seat, card);
      assert(!err, `play error: ${err}`);
    } else if (state.phase === "trickEnd") {
      resolveTrick(state);
    } else if (state.phase === "handEnd") {
      const r = state.handResult!;
      // 1ハンドの総減点チェック(ムーンなし・ボーナスなしの場合 -26)
      if (
        r.moonShooter === null &&
        !options.luckySeven &&
        !options.jackBonus &&
        !r.bloodMoon
      ) {
        const total = r.lines.reduce((s, l) => s + l.delta, 0);
        assert(total === -26, `hand total should be -26, got ${total}`);
      }
      const heartsTotal = r.lines.reduce((s, l) => s + l.hearts, 0);
      assert(heartsTotal === 13, `hearts total should be 13, got ${heartsTotal}`);
      startHand(state);
    }
  }
  assert(state.winner !== null, "winner not set");
  const min = Math.min(...state.players.map((p) => p.score));
  assert(min <= -options.endScore, "game ended before reaching end score");
  const max = Math.max(...state.players.map((p) => p.score));
  assert(
    state.players[state.winner!].score === max,
    "winner is not the top scorer"
  );
}

const configs: { name: string; options: GameOptions }[] = [
  { name: "デフォルト", options: { ...DEFAULT_OPTIONS } },
  {
    name: "標準ハーツ(オリジナルルールなし)",
    options: {
      endScore: 100,
      passing: true,
      shootTheMoon: true,
      bloodMoon: false,
      luckySeven: false,
      jackBonus: false,
    },
  },
  {
    name: "全オプションON・交換なし・-40終了",
    options: {
      endScore: 40,
      passing: false,
      shootTheMoon: true,
      bloodMoon: true,
      luckySeven: true,
      jackBonus: true,
    },
  },
];

for (const cfg of configs) {
  const n = 200;
  for (let i = 0; i < n; i++) runGame(cfg.options);
  console.log(`OK: ${cfg.name} x${n} ゲーム完走`);
}
console.log("すべてのシミュレーションに合格しました ✅");
