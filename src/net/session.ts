import { Peer, DataConnection, type PeerJSOption } from "peerjs";
import { GameRunner } from "../game/runner";
import { Card, GameOptions, GameView, parseCard } from "../game/types";
import {
  ClientMessage,
  FREE_SLOTS,
  LobbyInfo,
  PROTOCOL_VERSION,
  ServerMessage,
  freePeerId,
  makeRoomCode,
  roomPeerId,
} from "./protocol";
import { safeName } from "./ngName";

export const BOT_NAMES = ["ルナ", "アカツキ", "ヨゾラ", "ミカヅキ"];
const FREE_COUNTDOWN = 20;

/**
 * PeerJS サーバー設定。既定では無料の公式クラウドサーバーを使う。
 * VITE_PEER_HOST などの環境変数か、?peerhost= 等のURLパラメータで
 * 自前サーバーに切り替え可能(テスト・障害時の保険)。
 */
function peerConfig(): PeerJSOption {
  const params = new URLSearchParams(window.location.search);
  const env = import.meta.env as Record<string, string | undefined>;
  const host = params.get("peerhost") || env.VITE_PEER_HOST;
  if (!host) return { debug: 0 };
  const port = Number(params.get("peerport") || env.VITE_PEER_PORT || 443);
  const path = params.get("peerpath") || env.VITE_PEER_PATH || "/";
  const secureRaw =
    params.get("peersecure") ?? env.VITE_PEER_SECURE ?? String(port === 443);
  return { debug: 0, host, port, path, secure: secureRaw === "true" };
}

export interface SessionCallbacks {
  onLobby: (lobby: LobbyInfo) => void;
  onView: (view: GameView) => void;
  onFatal: (msg: string) => void;
  onNotice: (msg: string) => void;
}

export interface Session {
  readonly isHost: boolean;
  sendPass(cards: Card[]): void;
  sendPlay(card: Card): void;
  addBot(): void;
  removeBot(): void;
  start(): void;
  rematch(): void;
  destroy(): void;
}

/* ---------------- ローカル(完全CPU戦) ---------------- */

export class LocalSession implements Session {
  readonly isHost = true;
  private runner: GameRunner;

  constructor(name: string, options: GameOptions, cb: SessionCallbacks) {
    this.runner = new GameRunner(
      [name, ...BOT_NAMES.slice(0, 3)],
      [false, true, true, true],
      options
    );
    this.runner.onView = (seat, view) => {
      if (seat === 0) cb.onView(view);
    };
    setTimeout(() => this.runner.begin(), 0);
  }

  sendPass(cards: Card[]) {
    this.runner.humanPass(0, cards);
  }
  sendPlay(card: Card) {
    this.runner.humanPlay(0, card);
  }
  addBot() {}
  removeBot() {}
  start() {}
  rematch() {
    this.runner.rematch();
  }
  destroy() {
    this.runner.destroy();
  }
}

/* ---------------- ホスト ---------------- */

interface GuestSeat {
  conn: DataConnection;
  name: string;
}

export class HostSession implements Session {
  readonly isHost = true;
  private peer: Peer | null = null;
  private guests: GuestSeat[] = []; // 席 1..3 に対応
  private bots = 0;
  private runner: GameRunner | null = null;
  private code: string | null;
  private isFree: boolean;
  private countdown: number | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;

  constructor(
    private name: string,
    private options: GameOptions,
    cfg: { code?: string; freeSlot?: number },
    private cb: SessionCallbacks,
    private onReady: (ok: boolean) => void
  ) {
    this.isFree = cfg.freeSlot !== undefined;
    this.code = cfg.code ?? null;
    const peerId =
      cfg.freeSlot !== undefined
        ? freePeerId(cfg.freeSlot)
        : roomPeerId(cfg.code!);

    const peer = new Peer(peerId, peerConfig());
    this.peer = peer;
    peer.on("open", () => {
      if (this.destroyed) return;
      this.onReady(true);
      this.broadcastLobby();
    });
    peer.on("error", (err: any) => {
      if (this.destroyed) return;
      if (err.type === "unavailable-id") {
        this.onReady(false);
        return;
      }
      if (err.type === "network" || err.type === "server-error") {
        this.cb.onFatal("通信サーバーに接続できませんでした。少し待って再度お試しください。");
      }
    });
    peer.on("connection", (conn) => this.handleConnection(conn));
    peer.on("disconnected", () => {
      if (!this.destroyed) peer.reconnect();
    });
  }

  private humanCount(): number {
    return 1 + this.guests.length;
  }

  private handleConnection(conn: DataConnection): void {
    conn.on("data", (raw) => {
      const msg = raw as ClientMessage;
      if (msg.t === "hello") {
        if (msg.v !== PROTOCOL_VERSION) {
          this.send(conn, { t: "rejected", reason: "バージョンが異なります。ページを再読み込みしてください。" });
          setTimeout(() => conn.close(), 300);
          return;
        }
        if (this.runner || this.humanCount() + this.bots >= 4) {
          // CPU枠があれば人間を優先して入れる
          if (!this.runner && this.humanCount() < 4) {
            this.bots = Math.max(0, 4 - this.humanCount() - 1);
          } else {
            this.send(conn, { t: "rejected", reason: "この部屋は満員か、すでにゲーム中です。" });
            setTimeout(() => conn.close(), 300);
            return;
          }
        }
        // 相手の端末から届く名前は、こちらで作り直す。
        // 画面の検査は相手側にあるので、改造されていれば素通りしてしまう
        let name = safeName(String(msg.name || "").slice(0, 12));
        const names = [this.name, ...this.guests.map((g) => g.name)];
        let n = 2;
        while (names.includes(name)) name = `${safeName(String(msg.name || "")).slice(0, 10)}${n++}`;
        this.guests.push({ conn, name });
        this.cb.onNotice(`${name} さんが参加しました`);
        this.broadcastLobby();
        this.updateCountdown();
        return;
      }
      const seat = this.guests.findIndex((g) => g.conn === conn) + 1;
      if (seat === 0 || !this.runner) return;
      if (msg.t === "pass") {
        const err = this.runner.humanPass(seat, msg.cards.map(parseCard));
        if (err) this.send(conn, { t: "error", msg: err });
      } else if (msg.t === "play") {
        const err = this.runner.humanPlay(seat, parseCard(msg.card));
        if (err) this.send(conn, { t: "error", msg: err });
      }
    });
    conn.on("close", () => this.dropGuest(conn));
    conn.on("error", () => this.dropGuest(conn));
  }

  private dropGuest(conn: DataConnection): void {
    const idx = this.guests.findIndex((g) => g.conn === conn);
    if (idx < 0) return;
    const seat = idx + 1;
    const name = this.guests[idx].name;
    if (this.runner) {
      this.runner.takeOverByBot(seat);
      this.cb.onNotice(`${name} さんが切断したため CPU が引き継ぎました`);
    } else {
      this.guests.splice(idx, 1);
      this.cb.onNotice(`${name} さんが退出しました`);
      this.broadcastLobby();
      this.updateCountdown();
    }
  }

  private send(conn: DataConnection, msg: ServerMessage): void {
    if (conn.open) conn.send(msg);
  }

  private lobbyInfo(): LobbyInfo {
    const players = [
      { name: this.name, isBot: false, isHost: true },
      ...this.guests.map((g) => ({ name: g.name, isBot: false, isHost: false })),
    ];
    for (let i = 0; i < this.bots; i++) {
      players.push({ name: BOT_NAMES[i], isBot: true, isHost: false });
    }
    return {
      code: this.code,
      isFree: this.isFree,
      players,
      options: this.options,
      countdown: this.countdown,
    };
  }

  private broadcastLobby(): void {
    if (this.runner) return;
    const lobby = this.lobbyInfo();
    this.cb.onLobby(lobby);
    this.guests.forEach((g) => this.send(g.conn, { t: "lobby", lobby }));
  }

  /** フリーマッチ: 2人以上揃ったら自動開始カウントダウン */
  private updateCountdown(): void {
    if (!this.isFree || this.runner) return;
    const enough = this.humanCount() >= 2;
    if (enough && this.countdownTimer === null) {
      this.countdown = FREE_COUNTDOWN;
      this.countdownTimer = setInterval(() => {
        if (this.countdown === null) return;
        this.countdown -= 1;
        if (this.countdown <= 0) {
          this.clearCountdown();
          this.start();
        } else {
          this.broadcastLobby();
        }
      }, 1000);
      this.broadcastLobby();
    } else if (!enough && this.countdownTimer !== null) {
      this.clearCountdown();
      this.broadcastLobby();
    }
  }

  private clearCountdown(): void {
    if (this.countdownTimer !== null) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    this.countdown = null;
  }

  addBot(): void {
    if (this.runner) return;
    if (this.humanCount() + this.bots < 4) {
      this.bots += 1;
      this.broadcastLobby();
    }
  }

  removeBot(): void {
    if (this.runner) return;
    if (this.bots > 0) {
      this.bots -= 1;
      this.broadcastLobby();
    }
  }

  /** 足りない席はCPUで補ってゲーム開始 */
  start(): void {
    if (this.runner) return;
    this.clearCountdown();
    const names = [this.name, ...this.guests.map((g) => g.name)];
    const bots = names.map(() => false);
    let botIdx = 0;
    while (names.length < 4) {
      names.push(BOT_NAMES[botIdx++]);
      bots.push(true);
    }
    this.runner = new GameRunner(names, bots, this.options);
    this.runner.onView = (seat, view) => {
      if (seat === 0) {
        this.cb.onView(view);
      } else if (seat <= this.guests.length) {
        this.send(this.guests[seat - 1].conn, { t: "state", view });
      }
    };
    this.runner.begin();
  }

  rematch(): void {
    this.runner?.rematch();
  }

  sendPass(cards: Card[]): void {
    const err = this.runner?.humanPass(0, cards);
    if (err) this.cb.onNotice(err);
  }

  sendPlay(card: Card): void {
    const err = this.runner?.humanPlay(0, card);
    if (err) this.cb.onNotice(err);
  }

  destroy(): void {
    this.destroyed = true;
    this.clearCountdown();
    this.runner?.destroy();
    this.peer?.destroy();
  }
}

/* ---------------- ゲスト ---------------- */

export class GuestSession implements Session {
  readonly isHost = false;
  private destroyed = false;

  constructor(
    private peer: Peer,
    private conn: DataConnection,
    private cb: SessionCallbacks
  ) {
    conn.on("data", (raw) => {
      if (this.destroyed) return;
      const msg = raw as ServerMessage;
      if (msg.t === "lobby") cb.onLobby(msg.lobby);
      else if (msg.t === "state") cb.onView(msg.view);
      else if (msg.t === "error") cb.onNotice(msg.msg);
      else if (msg.t === "rejected") {
        cb.onFatal(msg.reason);
        this.destroy();
      }
    });
    conn.on("close", () => {
      if (!this.destroyed) cb.onFatal("ホストとの接続が切れました。");
    });
    conn.on("error", () => {
      if (!this.destroyed) cb.onFatal("通信エラーが発生しました。");
    });
  }

  private sendMsg(msg: ClientMessage): void {
    if (this.conn.open) this.conn.send(msg);
  }

  sendPass(cards: Card[]): void {
    this.sendMsg({ t: "pass", cards: cards.map((c) => `${c.suit}${c.rank}`) });
  }
  sendPlay(card: Card): void {
    this.sendMsg({ t: "play", card: `${card.suit}${card.rank}` });
  }
  addBot() {}
  removeBot() {}
  start() {}
  rematch() {}

  destroy(): void {
    this.destroyed = true;
    this.conn.close();
    this.peer.destroy();
  }
}

/* ---------------- 接続ヘルパー ---------------- */

function createPeer(): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(peerConfig());
    const timer = setTimeout(() => {
      peer.destroy();
      reject(new Error("signal-timeout"));
    }, 12000);
    peer.on("open", () => {
      clearTimeout(timer);
      resolve(peer);
    });
    peer.on("error", (err: any) => {
      if (err.type === "network" || err.type === "server-error" || err.type === "browser-incompatible") {
        clearTimeout(timer);
        peer.destroy();
        reject(new Error(err.type));
      }
    });
  });
}

/** ホスト peer へ接続し、lobby メッセージ受信までを試みる */
function tryJoin(
  peer: Peer,
  hostId: string,
  name: string,
  timeoutMs: number
): Promise<{ conn: DataConnection; firstMsg: ServerMessage } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const conn = peer.connect(hostId, { reliable: true });
    const finish = (
      v: { conn: DataConnection; firstMsg: ServerMessage } | null
    ) => {
      if (settled) return;
      settled = true;
      peer.off("error", onPeerError);
      clearTimeout(timer);
      if (!v) {
        try {
          conn.close();
        } catch {
          /* ignore */
        }
      }
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const onPeerError = (err: any) => {
      if (err.type === "peer-unavailable" && String(err.message).includes(hostId)) {
        finish(null);
      }
    };
    peer.on("error", onPeerError);
    conn.on("open", () => {
      conn.send({ t: "hello", v: PROTOCOL_VERSION, name } satisfies ClientMessage);
    });
    conn.once("data", (raw) => {
      const msg = raw as ServerMessage;
      if (msg.t === "rejected") finish(null);
      else finish({ conn, firstMsg: msg });
    });
    conn.on("close", () => finish(null));
    conn.on("error", () => finish(null));
  });
}

export async function joinRoom(
  code: string,
  name: string,
  cb: SessionCallbacks
): Promise<Session> {
  const peer = await createPeer();
  const res = await tryJoin(peer, roomPeerId(code), name, 8000);
  if (!res) {
    peer.destroy();
    throw new Error("部屋が見つかりませんでした。コードを確認してください。");
  }
  const session = new GuestSession(peer, res.conn, cb);
  // 最初のメッセージを反映
  if (res.firstMsg.t === "lobby") cb.onLobby(res.firstMsg.lobby);
  else if (res.firstMsg.t === "state") cb.onView(res.firstMsg.view);
  return session;
}

export function hostRoom(
  name: string,
  options: GameOptions,
  cb: SessionCallbacks
): Promise<{ session: Session; code: string }> {
  return new Promise((resolve, reject) => {
    const attempt = (triesLeft: number) => {
      const code = makeRoomCode();
      const session: HostSession = new HostSession(
        name,
        options,
        { code },
        cb,
        (ok) => {
          if (ok) resolve({ session, code });
          else {
            session.destroy();
            if (triesLeft > 0) attempt(triesLeft - 1);
            else reject(new Error("部屋を作成できませんでした。"));
          }
        }
      );
    };
    attempt(3);
  });
}

/** フリーマッチ: 既存の部屋を探して参加、無ければ自分がホストになる */
export async function quickMatch(
  name: string,
  options: GameOptions,
  cb: SessionCallbacks,
  onProgress: (msg: string) => void
): Promise<Session> {
  onProgress("対戦相手を探しています…");
  const peer = await createPeer();
  const slots = Array.from({ length: FREE_SLOTS }, (_, i) => i).sort(
    () => Math.random() - 0.5
  );
  for (const slot of slots) {
    const res = await tryJoin(peer, freePeerId(slot), name, 3000);
    if (res) {
      const session = new GuestSession(peer, res.conn, cb);
      if (res.firstMsg.t === "lobby") cb.onLobby(res.firstMsg.lobby);
      else if (res.firstMsg.t === "state") cb.onView(res.firstMsg.view);
      return session;
    }
  }
  peer.destroy();

  onProgress("部屋が見つからないため、新しい部屋で待機します…");
  for (const slot of slots) {
    const result = await new Promise<Session | null>((resolve) => {
      const session: HostSession = new HostSession(
        name,
        options,
        { freeSlot: slot },
        cb,
        (ok) => {
          if (ok) resolve(session);
          else {
            session.destroy();
            resolve(null);
          }
        }
      );
    });
    if (result) return result;
  }
  throw new Error("フリーマッチの部屋を確保できませんでした。時間をおいて再度お試しください。");
}
