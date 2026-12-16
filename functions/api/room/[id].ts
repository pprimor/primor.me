import { handleRoomRequest, type RoomEnv } from "../../lib/room/handler";

export const onRequestGet: PagesFunction<RoomEnv, "id"> = async (context) => {
  const id = Array.isArray(context.params.id) ? context.params.id[0] : context.params.id;
  return handleRoomRequest(context.request, context.env, id ?? "");
};
