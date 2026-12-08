import { useCallback, useEffect, useRef, useState } from "react";
import { Card, DEFAULT_OPTIONS, GameOptions, GameView } from "./game/types";
import { LobbyInfo } from "./net/protocol";
import {
  LocalSession,
  Session,
  SessionCallbacks,
  hostRoom,
  joinRoom,
  quickMatch,
} from "./net/session";
import Table from "./ui/Table";
import { nameError, safeName } from "./net/ngName";

type Screen =
  | { s: "home" }
  | { s: "connecting"; msg: string }
  | { s: "lobby"; lobby: LobbyInfo }
  | { s: "game"; view: GameView };

interface Toast {
  id: number;
  msg: string;
}

function loadName(): string {
  return localStorage.getItem("sm-name") ?? "";
}

function loadOptions(): GameOptions {
  try {
    const raw = localStorage.getItem("sm-options");
    if (raw) return { ...DEFAULT_OPTIONS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_OPTIONS };
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ s: "home" });
  const [name, setName] = useState(loadName);
  const [options, setOptions] = useState<GameOptions>(loadOptions);
  const [joinCode, setJoinCode] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showRules, setShowRules] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const toastId = useRef(0);

  useEffect(() => {
    localStorage.setItem("sm-name", name);
  }, [name]);
  useEffect(() => {
    localStorage.setItem("sm-options", JSON.stringify(options));
  }, [options]);

  const notice = useCallback((msg: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const leave = useCallback(() => {
    sessionRef.current?.destroy();
    sessionRef.current = null;
    setScreen({ s: "home" });
  }, []);

  const callbacks: SessionCallbacks = {
    onLobby: (lobby) => setScreen({ s: "lobby", lobby }),
    onView: (view) => setScreen({ s: "game", view }),
    onFatal: (msg) => {
      notice(msg);
      leave();
    },
    onNotice: notice,
  };
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;
  const stableCallbacks: SessionCallbacks = {
    onLobby: (l) => cbRef.current.onLobby(l),
    onView: (v) => cbRef.current.onView(v),
    onFatal: (m) => cbRef.current.onFatal(m),
    onNotice: (m) => cbRef.current.onNotice(m),
  };

  // 下ネタの名前は同じ卓の人の画面に出るので、入力の時点で止める
  const nameNg = nameError(name);
  const playerName = safeName(name);

  const startCpuGame = () => {
    sessionRef.current?.destroy();
    sessionRef.current = new LocalSession(playerName, options, stableCallbacks);
  };

  const createRoom = async () => {
    setScreen({ s: "connecting", msg: "部屋を作成しています…" });
    try {
      const { session } = await hostRoom(playerName, options, stableCallbacks);
      sessionRef.current = session;
    } catch (e: any) {
      notice(e.message ?? "部屋の作成に失敗しました");
      setScreen({ s: "home" });
    }
  };

  const joinByCode = async () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) {
      notice("6桁の部屋コードを入力してください");
      return;
    }
    setScreen({ s: "connecting", msg: "部屋に接続しています…" });
    try {
      sessionRef.current = await joinRoom(code, playerName, stableCallbacks);
    } catch (e: any) {
      notice(e.message ?? "接続に失敗しました");
      setScreen({ s: "home" });
    }
  };

  const startQuickMatch = async () => {
    setScreen({ s: "connecting", msg: "対戦相手を探しています…" });
    try {
      sessionRef.current = await quickMatch(
        playerName,
        options,
        stableCallbacks,
        (msg) => setScreen({ s: "connecting", msg })
      );
    } catch (e: any) {
      notice(e.message ?? "フリーマッチに失敗しました");
      setScreen({ s: "home" });
    }
  };

  return (
    <div className="app">
      {screen.s === "home" && (
        <Home
          name={name}
          setName={setName}
          nameNg={nameNg}
          options={options}
          setOptions={setOptions}
          joinCode={joinCode}
          setJoinCode={setJoinCode}
          onCpu={startCpuGame}
          onCreate={createRoom}
          onJoin={joinByCode}
          onQuick={startQuickMatch}
          onRules={() => setShowRules(true)}
        />
      )}
      {screen.s === "connecting" && (
        <div className="center-screen">
          <div className="spinner" />
          <p>{screen.msg}</p>
          <button className="btn btn-ghost" onClick={leave}>
            キャンセル
          </button>
        </div>
      )}
      {screen.s === "lobby" && (
        <Lobby
          lobby={screen.lobby}
          isHost={sessionRef.current?.isHost ?? false}
          onAddBot={() => sessionRef.current?.addBot()}
          onRemoveBot={() => sessionRef.current?.removeBot()}
          onStart={() => sessionRef.current?.start()}
          onLeave={leave}
        />
      )}
      {screen.s === "game" && (
        <Table
          view={screen.view}
          isHost={sessionRef.current?.isHost ?? false}
          onPass={(cards: Card[]) => sessionRef.current?.sendPass(cards)}
          onPlay={(card: Card) => sessionRef.current?.sendPlay(card)}
          onRematch={() => sessionRef.current?.rematch()}
          onLeave={leave}
        />
      )}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}

function Home(props: {
  name: string;
  setName: (v: string) => void;
  nameNg: string | null;
  options: GameOptions;
  setOptions: (v: GameOptions) => void;
  joinCode: string;
  setJoinCode: (v: string) => void;
  onCpu: () => void;
  onCreate: () => void;
  onJoin: () => void;
  onQuick: () => void;
  onRules: () => void;
}) {
  const { options, setOptions } = props;
  const [showOptions, setShowOptions] = useState(false);

  const toggle = (key: keyof GameOptions) =>
    setOptions({ ...options, [key]: !options[key] });

  return (
    <div className="home">
      <div className="title-block">
        <h1>スカーレットムーン</h1>
        <p className="tagline">
          紅い月の夜、ハートは毒になる
          <span className="tagline-en">SCARLET MOON — TRICK TAKING GAME</span>
        </p>
      </div>

      <label className="name-field">
        <span>プレイヤー名</span>
        <input
          value={props.name}
          maxLength={12}
          placeholder="名前を入力"
          onChange={(e) => props.setName(e.target.value)}
        />
        {props.nameNg && <span className="name-error">{props.nameNg}</span>}
      </label>

      <div className="menu">
        <button className="menu-row" onClick={props.onQuick}>
          <span className="menu-mark red">♥</span>
          <span className="menu-text">
            <strong>フリーマッチ</strong>
            <small>あいている卓に自動参加して対人戦</small>
          </span>
          <span className="menu-arrow">›</span>
        </button>
        <button className="menu-row" onClick={props.onCreate}>
          <span className="menu-mark">♠</span>
          <span className="menu-text">
            <strong>部屋を作る</strong>
            <small>合言葉コードを友達に教えて対戦</small>
          </span>
          <span className="menu-arrow">›</span>
        </button>
        <div className="menu-row menu-join">
          <span className="menu-mark red">♦</span>
          <span className="menu-text">
            <strong>コードで参加</strong>
          </span>
          <input
            value={props.joinCode}
            placeholder="ABC123"
            maxLength={6}
            onChange={(e) => props.setJoinCode(e.target.value.toUpperCase())}
          />
          <button className="btn btn-primary btn-sm" onClick={props.onJoin}>
            参加
          </button>
        </div>
        <button className="menu-row" onClick={props.onCpu}>
          <span className="menu-mark">♣</span>
          <span className="menu-text">
            <strong>ひとりで遊ぶ</strong>
            <small>CPU三人を相手にオフライン練習</small>
          </span>
          <span className="menu-arrow">›</span>
        </button>
      </div>

      <div className="home-links">
        <button className="btn btn-ghost" onClick={props.onRules}>
          ルール
        </button>
        <button className="btn btn-ghost" onClick={() => setShowOptions((v) => !v)}>
          ゲーム設定
        </button>
      </div>

      {/* ボドゲ広場へ。記事の中（iframe）で開かれていても親ごと移動させたいので _top */}
      <a className="hub-link" href="https://boardgamecat.com" target="_top">
        ← ボドゲ広場へもどる
      </a>

      {showOptions && (
        <div className="options-panel">
          <p className="muted">※ 自分がホスト/CPU対戦のときに適用されます</p>
          <label className="opt-row">
            <span>ゲーム終了点</span>
            <select
              value={options.endScore}
              onChange={(e) =>
                setOptions({ ...options, endScore: Number(e.target.value) })
              }
            >
              {[40, 50, 60, 70, 80, 90, 100].map((v) => (
                <option key={v} value={v}>
                  -{v}点で終了
                </option>
              ))}
            </select>
          </label>
          <label className="opt-row">
            <input
              type="checkbox"
              checked={options.passing}
              onChange={() => toggle("passing")}
            />
            <span>カード交換あり</span>
          </label>
          <label className="opt-row">
            <input
              type="checkbox"
              checked={options.shootTheMoon}
              onChange={() => toggle("shootTheMoon")}
            />
            <span>シュート・ザ・ムーンあり</span>
          </label>
          <label className="opt-row opt-original">
            <input
              type="checkbox"
              checked={options.bloodMoon}
              onChange={() => toggle("bloodMoon")}
            />
            <span>ブラッドムーン(3ハンドごとに♥減点2倍)</span>
          </label>
          <label className="opt-row opt-original">
            <input
              type="checkbox"
              checked={options.luckySeven}
              onChange={() => toggle("luckySeven")}
            />
            <span>ラッキーセブン(♥7は+7点)</span>
          </label>
          <label className="opt-row opt-original">
            <input
              type="checkbox"
              checked={options.jackBonus}
              onChange={() => toggle("jackBonus")}
            />
            <span>ダイヤのJボーナス(♦Jで+10点)</span>
          </label>
        </div>
      )}

      <p className="credit">完全無料・登録不要で遊べるトリックテイキングゲーム</p>
    </div>
  );
}

function Lobby(props: {
  lobby: LobbyInfo;
  isHost: boolean;
  onAddBot: () => void;
  onRemoveBot: () => void;
  onStart: () => void;
  onLeave: () => void;
}) {
  const { lobby, isHost } = props;
  const [copied, setCopied] = useState(false);
  const seats = [...lobby.players];
  while (seats.length < 4) seats.push(null as any);

  const copyCode = async () => {
    if (!lobby.code) return;
    try {
      await navigator.clipboard.writeText(lobby.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="lobby">
      <h2>{lobby.isFree ? "フリーマッチ待機中" : "対戦ルーム"}</h2>
      {lobby.code && (
        <div className="room-code" onClick={copyCode} title="クリックでコピー">
          <span>部屋コード</span>
          <strong>{lobby.code}</strong>
          <small>{copied ? "コピーしました!" : "クリックでコピー / 友達に教えよう"}</small>
        </div>
      )}
      {lobby.isFree && (
        <p className="muted">
          {lobby.countdown !== null
            ? `あと ${lobby.countdown} 秒で自動開始(足りない席はCPU)`
            : "対戦相手の参加を待っています…(2人以上で自動開始)"}
        </p>
      )}
      <ul className="player-list">
        {seats.map((p, i) => (
          <li key={i} className={p ? "" : "empty-seat"}>
            {p ? (
              <>
                <span>{p.name}</span>
                {p.isBot && <span className="cpu-tag">CPU</span>}
                {p.isHost && <span className="host-tag">ホスト</span>}
              </>
            ) : (
              <span className="muted">空席(開始時にCPUが入ります)</span>
            )}
          </li>
        ))}
      </ul>
      <div className="lobby-options muted">
        <span>終了点: -{lobby.options.endScore}</span>
        <span>{lobby.options.passing ? "交換あり" : "交換なし"}</span>
        {lobby.options.bloodMoon && <span>ブラッドムーン</span>}
        {lobby.options.luckySeven && <span>ラッキーセブン</span>}
        {lobby.options.jackBonus && <span>♦Jボーナス</span>}
      </div>
      <div className="lobby-actions">
        {isHost && (
          <>
            <button className="btn btn-secondary" onClick={props.onAddBot}>
              CPU追加
            </button>
            <button className="btn btn-secondary" onClick={props.onRemoveBot}>
              CPU削除
            </button>
            <button className="btn btn-primary" onClick={props.onStart}>
              ゲーム開始
            </button>
          </>
        )}
        {!isHost && <p className="muted">ホストの開始を待っています…</p>}
        <button className="btn btn-ghost" onClick={props.onLeave}>
          退出
        </button>
      </div>
    </div>
  );
}

function RulesModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal rules-modal" onClick={(e) => e.stopPropagation()}>
        <h2>スカーレットムーンのルール</h2>
        <h3>基本(ハーツ系トリックテイキング)</h3>
        <ul>
          <li>4人対戦。52枚のカードを13枚ずつ配ります。</li>
          <li>最初にカード交換:指定方向の相手に3枚渡します(毎ハンド方向が変わります)。</li>
          <li>♣2 を持つ人が ♣2 を出してゲーム開始。</li>
          <li>リードと同じスート(マーク)を持っていたら必ず出します。無ければ何を出してもOK。</li>
          <li>リードのスートの中で一番強いカード(A&gt;K&gt;Q&gt;J&gt;10&gt;…&gt;2)を出した人がトリックを取り、次のリードになります。</li>
          <li>♥が場に出るまで(ハートブレイク)、♥でリードできません。</li>
          <li>最初のトリックでは ♥ と ♠Q を出せません。</li>
        </ul>
        <h3>得点(マイナスを避けるゲーム)</h3>
        <ul>
          <li>取った ♥ 1枚につき <strong>−1点</strong></li>
          <li>♠Q は <strong>−13点</strong></li>
          <li>
            <strong>シュート・ザ・ムーン</strong>:1人で ♥13枚+♠Q を全部取ると、自分は減点なし、他の全員が −26点!
          </li>
          <li>誰かが終了点(初期設定 −100点)に達したらゲーム終了。最も点数が高い人の勝ち。</li>
        </ul>
        <h3>オリジナルルール</h3>
        <ul>
          <li>
            <strong>ブラッドムーン</strong>:3の倍数のハンドは紅い月が昇り、♥の減点が2倍(−2点)。シュート・ザ・ムーンも−52点に!
          </li>
          <li>
            <strong>ラッキーセブン</strong>:♥7 だけは毒ではなく祝福。取ると <strong>+7点</strong>。
          </li>
          <li>
            <strong>ダイヤのJボーナス</strong>(設定でON):♦J を取ると <strong>+10点</strong>。
          </li>
        </ul>
        <h3>オンライン対戦</h3>
        <ul>
          <li>部屋を作る:6桁コードを友達に教えて対戦。</li>
          <li>フリーマッチ:空いている部屋に自動参加。2人以上集まると自動開始。</li>
          <li>足りない席はCPUが補充。途中切断してもCPUが引き継ぎます。</li>
        </ul>
        <button className="btn btn-primary" onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}
