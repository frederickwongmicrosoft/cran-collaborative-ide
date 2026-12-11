from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from typing import Dict, Set, Literal

Role = Literal["owner", "editor", "viewer"]

app = FastAPI(title="Collaborative Python Workspace")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# room_id -> set of active WebSocket connections
rooms: Dict[str, Set[WebSocket]] = {}
# room_id -> { websocket: {"username": str, "role": Role} }
room_members: Dict[str, Dict[WebSocket, dict]] = {}


async def broadcast_room_state(room_id: str):
    members = [
        {"username": info["username"], "role": info["role"]}
        for info in room_members.get(room_id, {}).values()
    ]
    payload = {"type": "members_update", "members": members}
    for ws in list(rooms.get(room_id, [])):
        try:
            await ws.send_json(payload)
        except Exception:
            pass


@app.websocket("/ws/{room_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    room_id: str,
    username: str = Query("Guest"),
    role: Role = Query("editor"),
):
    await websocket.accept()

    # Jika room belum ada, user pertama otomatis jadi owner
    if room_id not in rooms:
        rooms[room_id] = set()
        room_members[room_id] = {}
        assigned_role: Role = "owner"
    else:
        assigned_role = role

    rooms[room_id].add(websocket)
    room_members[room_id][websocket] = {
        "username": username,
        "role": assigned_role,
    }

    await websocket.send_json({
        "type": "welcome",
        "username": username,
        "role": assigned_role,
    })
    await broadcast_room_state(room_id)

    try:
        while True:
            # Menerima pesan biner (Yjs sync/awareness) atau JSON (kontrol/output)
            message = await websocket.receive()

            if "bytes" in message and message["bytes"] is not None:
                # Viewer tidak boleh mengirim perubahan dokumen Yjs
                # Catatan: di implementasi penuh, pesan awareness (kursor) dan doc update bisa dipisah
                if room_members[room_id][websocket]["role"] == "viewer":
                    continue

                for peer in list(rooms.get(room_id, [])):
                    if peer is not websocket:
                        await peer.send_bytes(message["bytes"])

            elif "text" in message and message["text"] is not None:
                # Pesan kontrol / event JSON
                for peer in list(rooms.get(room_id, [])):
                    if peer is not websocket:
                        await peer.send_text(message["text"])

    except WebSocketDisconnect:
        rooms.get(room_id, set()).discard(websocket)
        room_members.get(room_id, {}).pop(websocket, None)
        await broadcast_room_state(room_id)