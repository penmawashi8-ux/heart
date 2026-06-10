import { legalPlays } from "./engine";
import { Card, GameState, sameCard } from "./types";

/** 交換で渡すカードを選ぶ: 危険なカードから3枚 */
export function botChoosePass(hand: Card[], luckySeven: boolean): Card[] {
  const danger = (c: Card): number => {
    if (c.suit === "S" && c.rank === 12) return 100; // ♠Q
    if (c.suit === "S" && c.rank === 14) return 90; // ♠A
    if (c.suit === "S" && c.rank === 13) return 85; // ♠K
    if (c.suit === "H") {
      if (luckySeven && c.rank === 7) return 0; // ♥7は手放さない
      return 40 + c.rank; // 高いハートほど危険
    }
    return c.rank * 2; // 高いカードほど危険
  };
  return hand
    .slice()
    .sort((a, b) => danger(b) - danger(a))
    .slice(0, 3);
}

function currentWinningRank(state: GameState): number {
  const lead = state.trick.plays[state.trick.leader]!;
  let best = lead.rank;
  for (let i = 0; i < 4; i++) {
    const c = state.trick.plays[i];
    if (c && c.suit === lead.suit && c.rank > best) best = c.rank;
  }
  return best;
}

function trickHasPenalty(state: GameState): boolean {
  return state.trick.plays.some(
    (c) => c && (c.suit === "H" || (c.suit === "S" && c.rank === 12))
  );
}

function playedCount(state: GameState): number {
  return state.trick.plays.filter((c) => c !== null).length;
}

const lowest = (cards: Card[]) =>
  cards.reduce((m, c) => (c.rank < m.rank ? c : m));
const highest = (cards: Card[]) =>
  cards.reduce((m, c) => (c.rank > m.rank ? c : m));

/** 手番のCPUが出すカードを決める */
export function botChoosePlay(state: GameState, seat: number): Card {
  const legal = legalPlays(state, seat);
  if (legal.length === 1) return legal[0];
  const luckySeven = state.options.luckySeven;
  const leadCard = state.trick.plays[state.trick.leader];

  const isLucky7 = (c: Card) => luckySeven && c.suit === "H" && c.rank === 7;

  if (!leadCard || state.trick.plays[seat] !== null) {
    // リード: 低いカードから。♠の高札(Q未出時のK/A)とハートは避けたい
    const qsOut = state.players.some((p) =>
      p.taken.some((c) => c.suit === "S" && c.rank === 12)
    );
    const score = (c: Card): number => {
      let s = c.rank;
      if (c.suit === "S" && !qsOut && c.rank >= 12) s += 20;
      if (c.suit === "H" && !isLucky7(c)) s += 6;
      if (isLucky7(c)) s -= 4; // ♥7は早めに自分で回収を狙う
      return s;
    };
    return legal.slice().sort((a, b) => score(a) - score(b))[0];
  }

  const following = legal.every((c) => c.suit === leadCard.suit);
  if (!following) {
    // スートが無い: 危険カードを捨てる絶好の機会
    const qs = legal.find((c) => c.suit === "S" && c.rank === 12);
    if (qs) return qs;
    const highSpade = legal.find((c) => c.suit === "S" && c.rank >= 13);
    if (highSpade) return highSpade;
    const hearts = legal.filter((c) => c.suit === "H" && !isLucky7(c));
    if (hearts.length) return highest(hearts);
    const nonLucky = legal.filter((c) => !isLucky7(c));
    return highest(nonLucky.length ? nonLucky : legal);
  }

  // フォロー
  const best = currentWinningRank(state);
  const isLast = playedCount(state) === 3;
  const losers = legal.filter((c) => c.rank < best);
  const winners = legal.filter((c) => c.rank > best);

  // ♠リードで K/A が勝っているなら ♠Q を押し付ける
  if (leadCard.suit === "S") {
    const qs = legal.find((c) => c.rank === 12);
    if (qs && best > 12) return qs;
  }

  if (isLast && winners.length && !trickHasPenalty(state)) {
    // 最後の手番で減点なしのトリック: 高札を消化するチャンス
    const safeWinners = winners.filter(
      (c) => !(c.suit === "S" && c.rank === 12)
    );
    if (safeWinners.length) return highest(safeWinners);
  }

  if (losers.length) {
    // 負けられるなら一番高い負けカードを消化
    const safeLosers = losers.filter(
      (c) => !(c.suit === "S" && c.rank === 12)
    );
    return highest(safeLosers.length ? safeLosers : losers);
  }

  // 勝つしかない: ♠Q 以外でなるべく低く勝つ
  const safe = legal.filter((c) => !(c.suit === "S" && c.rank === 12));
  return lowest(safe.length ? safe : legal);
}

export function botHoldsCard(state: GameState, seat: number, card: Card): boolean {
  return state.players[seat].hand.some((c) => sameCard(c, card));
}
