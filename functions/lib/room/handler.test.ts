import { describe, expect, it, vi } from "vitest";
import { handleRoomRequest } from "./handler";

const ID = "A".repeat(22);

function fakeRooms() {
  const fetch = vi.fn(async () => new Response(null, { status: 200 }));
  const get = vi.fn(() => ({ fetch }));
  const idFromName = vi.fn((name: string) => ({ name }));
  return { rooms: { idFromName, get } as unknown as DurableObjectNamespace, fetch, get, idFromName };
}

function req(query: string, upgrade = true) {
  return new Request(`https://primor.me/api/room/${ID}${query}`, {
    headers: upgrade ? { Upgrade: "websocket" } : {},
  });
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
});
