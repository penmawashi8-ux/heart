import { deal, sortHand } from "./deck";
import {
  Card,
  CardId,
  GameOptions,
  GameState,
  GameView,
  HandResult,
  PassDirection,
  cardId,
  sameCard,
} from "./types";

const PASS_CYCLE: PassDirection[] = ["left", "right", "across", "none"];

export function createGame(
  names: string[],
  bots: boolean[],
  options: GameOptions
): GameState {
  const state: GameState = {
    options,
    handNumber: 0,
    phase: "passing",
    players: names.map((name, i) => ({
      name,
      isBot: bots[i],
      connected: true,
      hand: [],
      taken: [],
      score: 0,
      passSubmitted: null,
    })),
    turn: 0,
    trick: { leader: 0, plays: [null, null, null, null] },
    trickCount: 0,
    heartsBroken: false,
    passDirection: "left",
    bloodMoon: false,
    lastTrick: null,
    handResult: null,
    winner: null,
  };
  startHand(state);
  return state;
}

export function startHand(state: GameState): void {
  state.handNumber += 1;
  const hands = deal();
  state.players.forEach((p, i) => {
    p.hand = hands[i];
    p.taken = [];
    p.passSubmitted = null;
  });
  state.trickCount = 0;
  state.heartsBroken = false;
  state.lastTrick = null;
  state.handResult = null;
  state.bloodMoon =
    state.options.bloodMoon && state.handNumber % 3 === 0;
  state.passDirection = state.options.passing
    ? PASS_CYCLE[(state.handNumber - 1) % 4]
    : "none";
  if (state.passDirection === "none") {
    beginPlay(state);
  } else {
    state.phase = "passing";
  }
}

function findTwoOfClubs(state: GameState): number {
  return state.players.findIndex((p) =>
    p.hand.some((c) => c.suit === "C" && c.rank === 2)
  );
}

function beginPlay(state: GameState): void {
  state.phase = "playing";
  const leader = findTwoOfClubs(state);
  state.turn = leader;
  state.trick = { leader, plays: [null, null, null, null] };
}

export function submitPass(
  state: GameState,
  seat: number,
  cards: Card[]
): string | null {
  if (state.phase !== "passing") return "今はカード交換のタイミングではありません";
  const p = state.players[seat];
  if (p.passSubmitted) return "すでに交換カードを選択済みです";
  if (cards.length !== 3) return "3枚選択してください";
  for (const c of cards) {
    if (!p.hand.some((h) => sameCard(h, c))) return "手札にないカードです";
  }
  p.passSubmitted = cards;
  if (state.players.every((pl) => pl.passSubmitted)) {
    executePass(state);
  }
  return null;
}

function passTarget(seat: number, dir: PassDirection): number {
  // 左隣 = 次の手番方向 (seat+1)
  if (dir === "left") return (seat + 1) % 4;
  if (dir === "right") return (seat + 3) % 4;
  return (seat + 2) % 4;
}

function executePass(state: GameState): void {
  const incoming: Card[][] = [[], [], [], []];
  state.players.forEach((p, seat) => {
    const cards = p.passSubmitted!;
    p.hand = p.hand.filter((h) => !cards.some((c) => sameCard(c, h)));
    incoming[passTarget(seat, state.passDirection)].push(...cards);
  });
  state.players.forEach((p, seat) => {
    p.hand.push(...incoming[seat]);
    sortHand(p.hand);
  });
  beginPlay(state);
}

export function isPointCard(c: Card): boolean {
  return c.suit === "H" || (c.suit === "S" && c.rank === 12);
}

export function legalPlays(state: GameState, seat: number): Card[] {
  if (state.phase !== "playing" || state.turn !== seat) return [];
  const hand = state.players[seat].hand;
  const isFirstTrick = state.trickCount === 0;
  const leadCard = state.trick.plays[state.trick.leader];

  if (leadCard === null) {
    // リード
    if (isFirstTrick) {
      // ♣2 を持っているプレイヤーが ♣2 を出す
      const two = hand.filter((c) => c.suit === "C" && c.rank === 2);
      if (two.length) return two;
    }
    if (!state.heartsBroken) {
      const nonHearts = hand.filter((c) => c.suit !== "H");
      if (nonHearts.length) return nonHearts;
    }
    return hand.slice();
  }

  // フォロー
  let candidates = hand.filter((c) => c.suit === leadCard.suit);
  if (candidates.length === 0) {
    candidates = hand.slice();
    if (isFirstTrick) {
      // 最初のトリックではマイナス点カード(♥全てと♠Q)を出せない
      const safe = candidates.filter((c) => !isPointCard(c));
      if (safe.length) candidates = safe;
    }
  }
  return candidates;
}

export function playCard(
  state: GameState,
  seat: number,
  card: Card
): string | null {
  if (state.phase !== "playing") return "今はプレイできません";
  if (state.turn !== seat) return "あなたの番ではありません";
  const legal = legalPlays(state, seat);
  if (!legal.some((c) => sameCard(c, card))) return "そのカードは出せません";

  const p = state.players[seat];
  p.hand = p.hand.filter((h) => !sameCard(h, card));
  state.trick.plays[seat] = card;
  if (card.suit === "H") state.heartsBroken = true;

  const played = state.trick.plays.filter((c) => c !== null).length;
  if (played === 4) {
    state.phase = "trickEnd"; // 演出待ち。resolveTrick で次へ
  } else {
    state.turn = (state.turn + 1) % 4;
  }
  return null;
}

export function trickWinner(state: GameState): number {
  const lead = state.trick.plays[state.trick.leader]!;
  let winner = state.trick.leader;
  let best = lead.rank;
  for (let i = 0; i < 4; i++) {
    const c = state.trick.plays[i]!;
    if (i !== state.trick.leader && c.suit === lead.suit && c.rank > best) {
      best = c.rank;
      winner = i;
    }
  }
  return winner;
}

export function resolveTrick(state: GameState): void {
  if (state.phase !== "trickEnd") return;
  const winner = trickWinner(state);
  const cards = state.trick.plays.map((c) => c!) as Card[];
  state.players[winner].taken.push(...cards);
  state.lastTrick = {
    leader: state.trick.leader,
    plays: cards,
    winner,
  };
  state.trickCount += 1;
  if (state.trickCount === 13) {
    scoreHand(state);
  } else {
    state.trick = { leader: winner, plays: [null, null, null, null] };
    state.turn = winner;
    state.phase = "playing";
  }
}

function scoreHand(state: GameState): void {
  const o = state.options;
  const heartUnit = state.bloodMoon ? 2 : 1;

  const lines = state.players.map((p) => {
    const hearts = p.taken.filter((c) => c.suit === "H").length;
    const tookQS = p.taken.some((c) => c.suit === "S" && c.rank === 12);
    const tookJD = p.taken.some((c) => c.suit === "D" && c.rank === 11);
    const tookLucky7 = p.taken.some((c) => c.suit === "H" && c.rank === 7);
    return { hearts, tookQS, tookJD, tookLucky7, shotMoon: false, delta: 0 };
  });

  let moonShooter: number | null = null;
  if (o.shootTheMoon) {
    const idx = lines.findIndex((l) => l.hearts === 13 && l.tookQS);
    if (idx >= 0) moonShooter = idx;
  }

  lines.forEach((l, i) => {
    let delta = 0;
    if (moonShooter !== null) {
      if (i === moonShooter) {
        l.shotMoon = true; // 減算なし
      } else {
        delta -= 26 * heartUnit;
      }
    } else {
      let heartPenalty = l.hearts;
      if (o.luckySeven && l.tookLucky7) heartPenalty -= 1; // ♥7 はマイナスにしない
      delta -= heartPenalty * heartUnit;
      if (o.luckySeven && l.tookLucky7) delta += 7;
      if (l.tookQS) delta -= 13;
    }
    if (o.jackBonus && l.tookJD) delta += 10;
    l.delta = delta;
    state.players[i].score += delta;
  });

  state.handResult = {
    lines,
    moonShooter,
    bloodMoon: state.bloodMoon,
  } as HandResult;

  const minScore = Math.min(...state.players.map((p) => p.score));
  if (minScore <= -state.options.endScore) {
    const maxScore = Math.max(...state.players.map((p) => p.score));
    state.winner = state.players.findIndex((p) => p.score === maxScore);
    state.phase = "gameEnd";
  } else {
    state.phase = "handEnd";
  }
}

export function resetGame(state: GameState): void {
  state.players.forEach((p) => {
    p.score = 0;
  });
  state.handNumber = 0;
  state.winner = null;
  startHand(state);
}

export function viewFor(state: GameState, seat: number): GameView {
  return {
    you: seat,
    phase: state.phase,
    handNumber: state.handNumber,
    passDirection: state.passDirection,
    bloodMoon: state.bloodMoon,
    heartsBroken: state.heartsBroken,
    players: state.players.map((p) => ({
      name: p.name,
      isBot: p.isBot,
      connected: p.connected,
      handCount: p.hand.length,
      score: p.score,
      heartsTaken: p.taken.filter((c) => c.suit === "H").length,
      tookQS: p.taken.some((c) => c.suit === "S" && c.rank === 12),
      passReady: p.passSubmitted !== null,
    })),
    hand: state.players[seat].hand,
    legal: legalPlays(state, seat).map(cardId),
    trick: state.trick,
    turn: state.turn,
    trickCount: state.trickCount,
    lastTrick: state.lastTrick,
    handResult: state.handResult,
    winner: state.winner,
    options: state.options,
  };
}

export type { CardId };
