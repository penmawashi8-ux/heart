import { useEffect, useMemo, useState } from "react";
import {
  Card,
  GameView,
  cardId,
  parseCard,
  sameCard,
  suitSymbol,
  rankLabel,
} from "../game/types";
import CardView from "./CardView";

interface Props {
  view: GameView;
  isHost: boolean;
  onPass: (cards: Card[]) => void;
  onPlay: (card: Card) => void;
  onRematch: () => void;
  onLeave: () => void;
}

const POS = ["bottom", "left", "top", "right"] as const;

const PASS_LABEL: Record<string, string> = {
  left: "左隣のプレイヤーへ",
  right: "右隣のプレイヤーへ",
  across: "向かいのプレイヤーへ",
  none: "交換なし",
};

export default function Table({
  view,
  isHost,
  onPass,
  onPlay,
  onRematch,
  onLeave,
}: Props) {
  const [selected, setSelected] = useState<Card[]>([]);
  const [showLast, setShowLast] = useState(false);

  useEffect(() => {
    setSelected([]);
  }, [view.handNumber, view.passDirection]);

  const me = view.players[view.you];
  const isPassing = view.phase === "passing";
  const passReady = me.passReady;
  const myTurn = view.phase === "playing" && view.turn === view.you;
  const legalSet = useMemo(() => new Set(view.legal), [view.legal]);

  const toggleSelect = (c: Card) => {
    if (!isPassing || passReady) return;
    setSelected((prev) => {
      if (prev.some((x) => sameCard(x, c))) {
        return prev.filter((x) => !sameCard(x, c));
      }
      if (prev.length >= 3) return prev;
      return [...prev, c];
    });
  };

  const playableHint = (c: Card): boolean => legalSet.has(cardId(c));

  const handleCardClick = (c: Card) => {
    if (isPassing) {
      toggleSelect(c);
    } else if (myTurn && playableHint(c)) {
      onPlay(c);
    }
  };

  const seatAt = (pos: number) => (view.you + pos) % 4;

  return (
    <div className={`table ${view.bloodMoon ? "blood-moon" : ""}`}>
      <header className="table-top">
        <div className="table-info">
          <span className="hand-no">第{view.handNumber}ハンド</span>
          {view.bloodMoon && <span className="badge badge-blood">ブラッドムーン ♥×2</span>}
          {view.heartsBroken ? (
            <span className="badge badge-break">ハートブレイク中</span>
          ) : (
            <span className="badge badge-nobreak">♥未ブレイク</span>
          )}
        </div>
        <div className="table-actions">
          {view.lastTrick && (
            <button className="btn btn-ghost btn-sm" onClick={() => setShowLast((v) => !v)}>
              前のトリック
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onLeave}>
            退出
          </button>
        </div>
      </header>

      {showLast && view.lastTrick && (
        <div className="last-trick" onClick={() => setShowLast(false)}>
          <p>
            前のトリック(勝者: {view.players[view.lastTrick.winner].name})
          </p>
          <div className="last-trick-cards">
            {view.lastTrick.plays.map((c, i) => (
              <CardView key={i} card={c} small />
            ))}
          </div>
        </div>
      )}

      <div className="felt">
        {[1, 2, 3].map((pos) => {
          const seat = seatAt(pos);
          const p = view.players[seat];
          return (
            <div key={pos} className={`seat seat-${POS[pos]}`}>
              <div
                className={`seat-info ${
                  view.phase === "playing" && view.turn === seat ? "seat-turn" : ""
                }`}
              >
                <span className="seat-name">
                  {p.name}
                  {p.isBot && <i className="cpu-tag">CPU</i>}
                  {!p.connected && <i className="cpu-tag">切断</i>}
                </span>
                <span className="seat-score">{p.score}点</span>
                <span className="seat-taken">
                  {p.heartsTaken > 0 && `♥${p.heartsTaken}`}
                  {p.tookQS && " ♠Q"}
                  {isPassing && (p.passReady ? " ✓交換済" : " …選択中")}
                </span>
              </div>
              <div className="seat-cards">
                {Array.from({ length: Math.min(p.handCount, 13) }).map((_, i) => (
                  <div key={i} className="mini-back" />
                ))}
              </div>
            </div>
          );
        })}

        <div className="trick-area">
          {view.trick.plays.map((c, seat) => {
            if (!c) return null;
            const pos = (seat - view.you + 4) % 4;
            return (
              <div key={seat} className={`trick-card trick-${POS[pos]}`}>
                <CardView card={c} />
              </div>
            );
          })}
          {isPassing && (
            <div className="pass-banner">
              <h3>カード交換</h3>
              <p>{PASS_LABEL[view.passDirection]} 3枚渡します</p>
              {!passReady ? (
                <button
                  className="btn btn-primary"
                  disabled={selected.length !== 3}
                  onClick={() => onPass(selected)}
                >
                  この3枚を渡す ({selected.length}/3)
                </button>
              ) : (
                <p className="muted">ほかのプレイヤーを待っています…</p>
              )}
            </div>
          )}
          {view.phase === "playing" &&
            view.trick.plays.every((c) => c === null) &&
            !myTurn && (
              <p className="turn-hint">{view.players[view.turn].name} の番です</p>
            )}
        </div>
      </div>

      <footer className="my-area">
        <div
          className={`seat-info my-info ${myTurn ? "seat-turn" : ""}`}
        >
          <span className="seat-name">{me.name}(あなた)</span>
          <span className="seat-score">{me.score}点</span>
          <span className="seat-taken">
            {me.heartsTaken > 0 && `♥${me.heartsTaken}`}
            {me.tookQS && " ♠Q"}
          </span>
          {myTurn && <span className="your-turn">あなたの番!</span>}
        </div>
        <div className="hand">
          {view.hand.map((c) => {
            const sel = selected.some((x) => sameCard(x, c));
            const playable = isPassing
              ? !passReady
              : myTurn && playableHint(c);
            return (
              <CardView
                key={cardId(c)}
                card={c}
                selected={sel}
                disabled={!playable}
                highlight={myTurn && playableHint(c)}
                onClick={playable ? () => handleCardClick(c) : undefined}
              />
            );
          })}
        </div>
      </footer>

      {(view.phase === "handEnd" || view.phase === "gameEnd") &&
        view.handResult && (
          <ResultModal
            view={view}
            isHost={isHost}
            onRematch={onRematch}
            onLeave={onLeave}
          />
        )}
    </div>
  );
}

function ResultModal({
  view,
  isHost,
  onRematch,
  onLeave,
}: {
  view: GameView;
  isHost: boolean;
  onRematch: () => void;
  onLeave: () => void;
}) {
  const r = view.handResult!;
  const gameOver = view.phase === "gameEnd";
  const ranking = view.players
    .map((p, i) => ({ ...p, seat: i }))
    .sort((a, b) => b.score - a.score);

  return (
    <div className="modal-backdrop">
      <div className="modal">
        {gameOver ? (
          <h2>ゲーム終了 — {view.players[view.winner!].name} の勝利</h2>
        ) : (
          <h2>
            第{view.handNumber}ハンド結果
            {r.bloodMoon && "(ブラッドムーン)"}
          </h2>
        )}
        {r.moonShooter !== null && (
          <p className="moon-shot">
            {view.players[r.moonShooter].name} がシュート・ザ・ムーン達成!
            他の全員に−{r.bloodMoon ? 52 : 26}点!
          </p>
        )}
        <table className="result-table">
          <thead>
            <tr>
              <th>プレイヤー</th>
              <th>♥</th>
              <th>♠Q</th>
              <th>ボーナス</th>
              <th>増減</th>
              <th>累計</th>
            </tr>
          </thead>
          <tbody>
            {view.players.map((p, i) => {
              const line = r.lines[i];
              return (
                <tr key={i} className={i === view.you ? "row-you" : ""}>
                  <td>
                    {p.name}
                    {line.shotMoon && "(月)"}
                  </td>
                  <td>{line.hearts}枚</td>
                  <td>{line.tookQS ? "−13" : "—"}</td>
                  <td>
                    {[
                      line.tookLucky7 && view.options.luckySeven ? "♥7+7" : null,
                      line.tookJD && view.options.jackBonus ? "♦J+10" : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || "—"}
                  </td>
                  <td className={line.delta < 0 ? "neg" : line.delta > 0 ? "pos" : ""}>
                    {line.delta > 0 ? `+${line.delta}` : line.delta}
                  </td>
                  <td>{p.score}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {gameOver ? (
          <div className="modal-actions">
            <ol className="ranking">
              {ranking.map((p, i) => (
                <li key={p.seat}>
                  {i + 1}位 {p.name} ({p.score}点)
                </li>
              ))}
            </ol>
            {isHost && (
              <button className="btn btn-primary" onClick={onRematch}>
                もう一度遊ぶ
              </button>
            )}
            <button className="btn btn-ghost" onClick={onLeave}>
              タイトルへ戻る
            </button>
          </div>
        ) : (
          <p className="muted">まもなく次のハンドが始まります…</p>
        )}
      </div>
    </div>
  );
}

export { suitSymbol, rankLabel, parseCard };
