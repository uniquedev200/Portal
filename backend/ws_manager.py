import asyncio
import time
from typing import Any, Dict, List
from fastapi import WebSocket


class ConnectionManager:
    """Manages Lab Team PCs, Main Projector Board, and Admin Console WebSocket groups."""

    def __init__(self):
        self.team_connections: Dict[str, List[WebSocket]] = {}
        self.team_meta: Dict[str, Dict[str, Any]] = {}
        self.projector_connections: List[WebSocket] = []
        self.admin_connections: List[WebSocket] = []

    async def connect_team(self, system_number: str, websocket: WebSocket, ip: str = ""):
        await websocket.accept()
        self.team_connections.setdefault(system_number, []).append(websocket)
        now = time.time()
        meta = self.team_meta.get(system_number, {"connected_at": now, "last_pong": now})
        meta["ip"] = ip or meta.get("ip", "")
        meta["connections"] = len(self.team_connections[system_number])
        meta["last_pong"] = now
        self.team_meta[system_number] = meta

    def record_pong(self, system_number: str):
        if system_number in self.team_meta:
            self.team_meta[system_number]["last_pong"] = time.time()

    def disconnect_team(self, system_number: str, websocket: WebSocket):
        conns = self.team_connections.get(system_number, [])
        if websocket in conns:
            conns.remove(websocket)
        if not conns:
            self.team_connections.pop(system_number, None)
            self.team_meta.pop(system_number, None)
        elif system_number in self.team_meta:
            self.team_meta[system_number]["connections"] = len(conns)

    def get_online_systems(self) -> Dict[str, Dict[str, Any]]:
        now = time.time()
        out = {}
        for sys_num, conns in list(self.team_connections.items()):
            if not conns:
                continue
            meta = self.team_meta.get(sys_num, {})
            out[sys_num] = {
                "system_number": sys_num,
                "ip": meta.get("ip", ""),
                "connections": len(conns),
                "last_seen_sec": round(max(0.0, now - float(meta.get("last_pong", now))), 1),
            }
        return out

    async def connect_projector(self, websocket: WebSocket):
        await websocket.accept()
        self.projector_connections.append(websocket)

    def disconnect_projector(self, websocket: WebSocket):
        if websocket in self.projector_connections:
            self.projector_connections.remove(websocket)

    async def connect_admin(self, websocket: WebSocket):
        await websocket.accept()
        self.admin_connections.append(websocket)

    def disconnect_admin(self, websocket: WebSocket):
        if websocket in self.admin_connections:
            self.admin_connections.remove(websocket)

    async def _safe_send(self, ws: WebSocket, payload: Dict[str, Any]) -> bool:
        try:
            await asyncio.wait_for(ws.send_json(payload), timeout=0.8)
            return True
        except Exception:
            return False

    async def send_to_team(self, system_number: str, payload: Dict[str, Any]):
        conns = list(self.team_connections.get(system_number, []))
        if not conns:
            return
        results = await asyncio.gather(*(self._safe_send(ws, payload) for ws in conns))
        for ws, ok in zip(conns, results):
            if not ok:
                self.disconnect_team(system_number, ws)

    async def broadcast_teams(self, payload: Dict[str, Any]):
        keys = list(self.team_connections.keys())
        if keys:
            await asyncio.gather(*(self.send_to_team(k, payload) for k in keys))

    async def broadcast_projector(self, payload: Dict[str, Any]):
        conns = list(self.projector_connections)
        if not conns:
            return
        results = await asyncio.gather(*(self._safe_send(ws, payload) for ws in conns))
        for ws, ok in zip(conns, results):
            if not ok:
                self.disconnect_projector(ws)

    async def broadcast_admin(self, payload: Dict[str, Any]):
        conns = list(self.admin_connections)
        if not conns:
            return
        results = await asyncio.gather(*(self._safe_send(ws, payload) for ws in conns))
        for ws, ok in zip(conns, results):
            if not ok:
                self.disconnect_admin(ws)

    async def broadcast_all(self, payload: Dict[str, Any]):
        await asyncio.gather(
            self.broadcast_teams(payload),
            self.broadcast_projector(payload),
            self.broadcast_admin(payload),
        )


manager = ConnectionManager()
