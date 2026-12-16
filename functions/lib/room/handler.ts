import { isRoomId } from "../../../src/magic/protocol";

export interface RoomEnv {
  ROOMS: DurableObjectNamespace;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function handleRoomRequest(
  request: Request,
  env: RoomEnv,
  id: string,
): Promise<Response> {
  if (!isRoomId(id)) return new Response("Bad room id", { status: 400 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected WebSocket upgrade", { status: 426 });
  }
  const url = new URL(request.url);
  const role = url.searchParams.get("role");
  if (role !== "desk" && role !== "phone") {
    return new Response("Bad role", { status: 400 });
  }
  if (role === "phone" && !TOKEN_RE.test(url.searchParams.get("token") ?? "")) {
    return new Response("Bad token", { status: 400 });
  }
  const stub = env.ROOMS.get(env.ROOMS.idFromName(id));
  return stub.fetch(request);
}
