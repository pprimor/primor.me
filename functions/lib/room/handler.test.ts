import { describe, expect, it, vi } from "vitest";
import { handleRoomRequest } from "./handler";

const ID = "A".repeat(22);

function fakeRooms() {
  const fetch = vi.fn(async () => new Response(null, { status: 200 }));
  const get = vi.fn(() => ({ fetch }));
  const idFromName = vi.fn((name: string) => ({ name }));
  return { rooms: { idFromName, get } as unknown as DurableObjectNamespace, fetch, get, idFromName };
}

function req(query: string, upgrade = true, origin: string | null = "https://primor.me") {
  const headers: Record<string, string> = upgrade ? { Upgrade: "websocket" } : {};
  if (origin !== null) headers.Origin = origin;
  return new Request(`https://primor.me/api/room/${ID}${query}`, { headers });
}

describe("handleRoomRequest", () => {
  it("rejects a malformed room id with 400", async () => {
    const f = fakeRooms();
    const res = await handleRoomRequest(req("?role=desk"), { ROOMS: f.rooms }, "abc");
    expect(res.status).toBe(400);
    expect(f.get).not.toHaveBeenCalled();
  });

  it("requires a websocket upgrade", async () => {
    const f = fakeRooms();
    const res = await handleRoomRequest(req("?role=desk", false), { ROOMS: f.rooms }, ID);
    expect(res.status).toBe(426);
    expect(f.get).not.toHaveBeenCalled();
  });

  it("rejects an unknown role", async () => {
    const f = fakeRooms();
    const res = await handleRoomRequest(req("?role=admin"), { ROOMS: f.rooms }, ID);
    expect(res.status).toBe(400);
    expect(f.get).not.toHaveBeenCalled();
  });

  it("rejects a phone without a valid token", async () => {
    const f = fakeRooms();
    for (const q of ["?role=phone", "?role=phone&token=bad%20token", `?role=phone&token=${"a".repeat(65)}`]) {
      const res = await handleRoomRequest(req(q), { ROOMS: f.rooms }, ID);
      expect(res.status).toBe(400);
    }
    expect(f.get).not.toHaveBeenCalled();
  });

  it("forwards a valid desk request to the room", async () => {
    const f = fakeRooms();
    const res = await handleRoomRequest(req("?role=desk"), { ROOMS: f.rooms }, ID);
    expect(res.status).toBe(200);
    expect(f.idFromName).toHaveBeenCalledWith(ID);
    expect(f.fetch).toHaveBeenCalledTimes(1);
  });

  it("forwards a valid phone request", async () => {
    const f = fakeRooms();
    const res = await handleRoomRequest(req("?role=phone&token=abc_DEF-123"), { ROOMS: f.rooms }, ID);
    expect(res.status).toBe(200);
    expect(f.fetch).toHaveBeenCalledTimes(1);
  });

  it("accepts the site's own origins", async () => {
    for (const origin of [
      "https://primor.me",
      "https://primor-me.pages.dev",
      "https://3f2a9c1b.primor-me.pages.dev",
      "https://feat-phone-trick.primor-me.pages.dev",
      "http://localhost:8788",
      "http://localhost",
      "http://127.0.0.1:8788",
    ]) {
      const f = fakeRooms();
      const res = await handleRoomRequest(req("?role=desk", true, origin), { ROOMS: f.rooms }, ID);
      expect(res.status, origin).toBe(200);
    }
  });

  it("refuses other origins with 403 before touching the rooms", async () => {
    for (const origin of [
      null,
      "null",
      "https://evil.example",
      "http://primor.me",
      "https://primor.me.evil.example",
      "https://evilprimor.me",
      "https://x.primor-me.pages.dev.evil.example",
      "https://other-project.pages.dev",
      "https://a.b.primor-me.pages.dev",
      "http://localhost.evil.example",
      "https://localhost:8788",
    ]) {
      const f = fakeRooms();
      const res = await handleRoomRequest(req("?role=desk", true, origin), { ROOMS: f.rooms }, ID);
      expect(res.status, String(origin)).toBe(403);
      expect(f.get).not.toHaveBeenCalled();
      expect(f.idFromName).not.toHaveBeenCalled();
    }
  });
});
