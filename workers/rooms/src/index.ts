import { DurableObject } from "cloudflare:workers";
import { encodeMsg, parseMsg, type Msg } from "../../../src/magic/protocol";
import {
  ROOM_IDLE_MS,
  decideGraceExpired,
  decideJoin,
  decideLeave,
  dueDeadlines,
  newBudget,
  nextAlarm,
  shouldRelay,
  spend,
  type Attachment,
  type Budget,
  type Deadlines,
} from "../../../src/magic/room-logic";

type Env = {
  // Local testing only (`wrangler dev --var ROOM_IDLE_MS:15000`); unset in production.
  ROOM_IDLE_MS?: string;
};

export class Room extends DurableObject<Env> {
  // In memory only: a flooding socket keeps the object awake, so hibernation can't reset it.
  private budgets = new WeakMap<WebSocket, Budget>();
  // Sockets already handled as leaving (we closed them, or error and close both fired).
  private gone = new WeakSet<WebSocket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // The desk's keepalive. Answered by the runtime without waking the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private get idleMs(): number {
    const n = Number(this.env.ROOM_IDLE_MS);
    return Number.isFinite(n) && n >= 1_000 ? n : ROOM_IDLE_MS;
  }

  private attachmentOf(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private present(exclude?: WebSocket): { ws: WebSocket; att: Attachment }[] {
    const out: { ws: WebSocket; att: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude || this.gone.has(ws)) continue;
      // getWebSockets() can still list sockets that are closing or dead.
      if (ws.readyState !== WebSocket.OPEN) continue;
      const att = this.attachmentOf(ws);
      if (att) out.push({ ws, att });
    }
    return out;
  }

  private send(role: Attachment["role"], m: Msg, exclude?: WebSocket) {
    for (const { ws, att } of this.present(exclude)) {
      if (att.role !== role) continue;
      try {
        ws.send(encodeMsg(m));
      } catch {
        // peer already gone; its close handler will tidy up
      }
    }
  }

  // --- one alarm, two deadlines (timing state only, nothing about visitors) -------------

  private async deadlines(): Promise<Deadlines> {
    const got = await this.ctx.storage.get<number>(["grace", "idle"]);
    return { grace: got.get("grace"), idle: got.get("idle") };
  }

  // null clears a deadline, undefined leaves it; then the alarm is set to the earliest one.
  private async setDeadlines(change: { grace?: number | null; idle?: number | null }): Promise<void> {
    for (const key of ["grace", "idle"] as const) {
      const v = change[key];
      if (v === null) await this.ctx.storage.delete(key);
      else if (v !== undefined) await this.ctx.storage.put(key, v);
    }
    const next = nextAlarm(await this.deadlines());
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }

  private async clearDeadlines(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete(["grace", "idle"]);
  }

  // --- sockets ---------------------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }
    const url = new URL(request.url);
    const role = url.searchParams.get("role");
    if (role !== "desk" && role !== "phone") {
      return new Response("Bad role", { status: 400 });
    }
    const att: Attachment = {
      role,
      token: role === "phone" ? (url.searchParams.get("token") ?? "") : "",
    };

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const present = this.present();
    const decision = decideJoin(
      present.map((p) => p.att),
      att,
    );

    if (decision.kind === "refuse") {
      server.accept();
      if (decision.reason === "full") server.send(encodeMsg({ t: "full" }));
      else if (decision.reason === "no-desk") server.send(encodeMsg({ t: "bye" }));
      server.close(1000, decision.reason);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (decision.kind === "replace") {
      for (const p of present) {
        if (p.att.role !== "phone") continue;
        try {
          p.ws.close(1000, "replaced");
        } catch {
          // already dead
        }
      }
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(att);
    if (decision.notifyDesk) this.send("desk", decision.notifyDesk, server);

    if (role === "desk") {
      // The idle clock starts with the desk: no phone has come yet.
      await this.setDeadlines({ grace: null, idle: Date.now() + this.idleMs });
    } else {
      // A phone is here: no grace running, and no idle limit while it stays.
      await this.setDeadlines({ grace: null, idle: null });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (this.gone.has(ws)) return;
    const from = this.attachmentOf(ws);
    if (!from) return;

    const now = Date.now();
    let budget = this.budgets.get(ws);
    if (!budget) {
      budget = newBudget(now);
      this.budgets.set(ws, budget);
    }
    if (!spend(budget, now)) {
      try {
        ws.close(1008, "too many messages");
      } catch {
        // already closed
      }
      await this.onLeave(ws);
      return;
    }

    const m = parseMsg(message);
    if (m && shouldRelay(from.role, m)) this.send("desk", m, ws);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    // Complete the close handshake (no web_socket_auto_reply_to_close flag set).
    // 1005/1006 and other reserved codes can't be sent back.
    try {
      ws.close(code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000);
    } catch {
      // already closed
    }
    await this.onLeave(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onLeave(ws);
  }

  private async onLeave(ws: WebSocket): Promise<void> {
    if (this.gone.has(ws)) return;
    this.gone.add(ws);
    const leaving = this.attachmentOf(ws);
    if (!leaving) return;
    const remaining = this.present(ws);
    // A replaced phone socket closing while its successor is present is not a leave.
    if (leaving.role === "phone" && remaining.some((p) => p.att.role === "phone")) return;

    const decision = decideLeave(
      remaining.map((p) => p.att),
      leaving,
    );
    if (decision.kind === "phone-grace") {
      const now = Date.now();
      await this.setDeadlines({ grace: now + decision.graceMs, idle: now + this.idleMs });
    } else if (decision.kind === "desk-gone") {
      await this.clearDeadlines();
      for (const p of remaining) {
        if (p.att.role !== "phone") continue;
        try {
          p.ws.send(encodeMsg(decision.notifyPhone));
          p.ws.close(1000, "desk left");
        } catch {
          // already closed
        }
      }
    } else {
      await this.clearDeadlines();
    }
  }

  async alarm(): Promise<void> {
    const due = dueDeadlines(await this.deadlines(), Date.now());
    const present = this.present();

    if (due.grace) {
      const msg = decideGraceExpired(present.map((p) => p.att));
      if (msg) this.send("desk", msg);
    }

    if (due.idle && !present.some((p) => p.att.role === "phone")) {
      // No phone for too long: close the desk (its page hides the QR) and forget the room.
      for (const p of present) {
        this.gone.add(p.ws);
        try {
          p.ws.close(1000, "idle");
        } catch {
          // already closed
        }
      }
      await this.clearDeadlines();
      return;
    }

    // Clear what fired and re-arm for whatever is left.
    await this.setDeadlines({
      grace: due.grace ? null : undefined,
      idle: due.idle ? null : undefined,
    });
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
};
