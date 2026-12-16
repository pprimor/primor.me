import { DurableObject } from "cloudflare:workers";
import { encodeMsg, parseMsg, type Msg } from "../../../src/magic/protocol";
import {
  decideGraceExpired,
  decideJoin,
  decideLeave,
  shouldRelay,
  type Attachment,
} from "../../../src/magic/room-logic";

type Env = Record<string, never>;

export class Room extends DurableObject<Env> {
  private attachmentOf(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private present(exclude?: WebSocket): { ws: WebSocket; att: Attachment }[] {
    const out: { ws: WebSocket; att: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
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
    if (decision.cancelGrace) await this.ctx.storage.deleteAlarm();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const from = this.attachmentOf(ws);
    if (!from) return;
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
      await this.ctx.storage.setAlarm(Date.now() + decision.graceMs);
    } else if (decision.kind === "desk-gone") {
      await this.ctx.storage.deleteAlarm();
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
      await this.ctx.storage.deleteAlarm();
    }
  }

  async alarm(): Promise<void> {
    const msg = decideGraceExpired(this.present().map((p) => p.att));
    if (msg) this.send("desk", msg);
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
};
