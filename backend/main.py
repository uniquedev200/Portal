import asyncio
import csv
import hashlib
import hmac
import io
import json
import random
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import qrcode
import qrcode.image.svg
from fastapi import (
    Cookie,
    Depends,
    FastAPI,
    File,
    HTTPException,
    Request,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from config import (
    ADMIN_PASSWORD,
    ADMIN_SECRET,
    ADMIN_USERNAME,
    CENTRAL_SERVER_KEY,
    FRONTEND_DIST_DIR,
    STATIC_ARTIFACTS_DIR,
    STATIC_MEDIA_DIR,
    SYSTEM_MAX,
    SYSTEM_MIN,
    TRACKER_DIR,
)
from database import (
    IST,
    SEED_REAL_TEAMS,
    SEED_TEST_TEAMS,
    _lock,
    build_team_rows,
    enqueue_db_sync,
    flush_and_close_pool,
    format_ist,
    init_db,
    store,
)


def is_valid_doom_key(val: str) -> bool:
    m = re.match(r"^DOOM-(\d{4})$", (val or "").strip().upper())
    if not m:
        return False
    digits = [int(c) for c in m.group(1)]
    return digits[0] == digits[3] and sum(digits) == 26
from ws_manager import manager

app = FastAPI(title="Avengers Doomsday — Battleworld Protocol Server")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
STATIC_MEDIA_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/static/artifacts", StaticFiles(directory=str(STATIC_ARTIFACTS_DIR)), name="artifacts")
app.mount("/static/media", StaticFiles(directory=str(STATIC_MEDIA_DIR)), name="media")
if TRACKER_DIR.exists():
    app.mount("/tracker", StaticFiles(directory=str(TRACKER_DIR), html=True), name="tracker")


@app.on_event("startup")
def on_startup():
    init_db()


@app.on_event("shutdown")
def on_shutdown():
    flush_and_close_pool()


# ---------------------------------------------------------------------------
# Auth & Helper Utilities
# ---------------------------------------------------------------------------
def make_admin_token(username: str) -> str:
    sig = hmac.new(ADMIN_SECRET.encode(), username.encode(), hashlib.sha256).hexdigest()
    return f"{username}:{sig}"


def verify_admin_token(token: Optional[str]) -> bool:
    if not token or ":" not in token:
        return False
    username, sig = token.split(":", 1)
    expected = hmac.new(ADMIN_SECRET.encode(), username.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected) and username == ADMIN_USERNAME


def require_admin(admin_token: Optional[str] = Cookie(default=None), request: Request = None):
    token = admin_token
    if not token and request:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
    if not verify_admin_token(token):
        raise HTTPException(status_code=401, detail="Admin authentication required")
    return True


def extract_ip_and_system(request: Request) -> tuple[str, Optional[str], bool]:
    forwarded = request.headers.get("X-Forwarded-For")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "127.0.0.1")
    if ip.startswith("::ffff:"):
        ip = ip[7:]
    is_local = ip in ("127.0.0.1", "::1", "localhost")
    sys_num = None
    if not is_local:
        parts = ip.split(".")
        if len(parts) == 4 and parts[-1].isdigit():
            octet = int(parts[-1])
            if 1 <= octet <= 254:
                sys_num = f"{octet:02d}"
    return ip, sys_num, is_local


def compute_r2_mvp_tethers(teams: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    if teams is None:
        teams = store.get_teams_serialized()

    av_teams = [t for t in teams if t["faction"] == "avengers" and t["status"] != "disqualified"]
    dm_teams = [t for t in teams if t["faction"] == "doom" and t["status"] != "disqualified"]
    # Round 2 Avengers vs. Doom battle uses ONLY Round 2 points (each team starts at 0 for R2).
    av_total = sum(int(t.get("score_r2") or 0) for t in av_teams)
    dm_total = sum(int(t.get("score_r2") or 0) for t in dm_teams)

    if av_total == dm_total:
        trailing = []
        leading_faction = "tie"
    elif av_total < dm_total:
        trailing = av_teams
        leading_faction = "doom"
    else:
        trailing = dm_teams
        leading_faction = "avengers"

    def r2_solve_count(t):
        return sum(1 for tid in t["solved_tasks"] if tid.startswith("2A.") or tid.startswith("2D."))

    eligible = [t for t in trailing if r2_solve_count(t) >= 2]
    eligible.sort(key=lambda x: (-int(x.get("score_r2") or 0), -x["total_score"], x["id"]))
    tether_ids = {t["id"] for t in eligible[:3]}

    changed: List[tuple[str, int]] = []
    with _lock:
        if store.event_state["current_round"] == 2 and store.event_state["round_status"] in ("running", "paused"):
            for t in teams:
                if t["status"] in ("active", "mvp_tether"):
                    new_status = "mvp_tether" if t["id"] in tether_ids else "active"
                    if new_status != t["status"]:
                        store.teams[t["id"]]["status"] = new_status
                        t["status"] = new_status
                        changed.append((new_status, t["id"]))

    if changed:
        enqueue_db_sync(
            lambda conn: conn.cursor().executemany("UPDATE teams SET status = %s WHERE id = %s", changed)
        )

    return {
        "avengers_total": av_total,
        "doom_total": dm_total,
        "leading_faction": leading_faction,
        "tether_team_ids": list(tether_ids),
    }


async def broadcast_full_state():
    state = store.get_event_state()
    teams = store.get_teams_serialized()
    podium = store.get_podium()
    r2_meta = compute_r2_mvp_tethers(teams)
    online_systems = manager.get_online_systems()

    team_by_sys = {t["system_number"]: t for t in teams if t["system_number"]}
    team_by_pin_key = {f"pin-{t['id']}": t for t in teams}

    tasks = [
        manager.broadcast_admin(
            {
                "type": "FULL_STATE",
                "event_state": state,
                "teams": teams,
                "podium": podium,
                "r2_meta": r2_meta,
                "online_systems": online_systems,
            }
        ),
        manager.broadcast_projector(
            {
                "type": "FULL_STATE",
                "event_state": state,
                "teams": teams,
                "podium": podium,
                "r2_meta": r2_meta,
            }
        ),
    ]
    for conn_key in list(manager.team_connections.keys()):
        matched = team_by_sys.get(conn_key) or team_by_pin_key.get(conn_key)
        tasks.append(
            manager.send_to_team(
                conn_key,
                {
                    "type": "TEAM_STATE",
                    "event_state": state,
                    "team": matched,
                    "podium": podium,
                    "r2_meta": r2_meta,
                },
            )
        )
    await asyncio.gather(*tasks, return_exceptions=True)


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class AdminLoginReq(BaseModel):
    username: str
    password: str


class TeamCreateReq(BaseModel):
    team_name: str
    member_1: str
    member_2: str = ""


class TeamPinLoginReq(BaseModel):
    pin: str


class AssignSystemsReq(BaseModel):
    excluded_systems: List[str] = []


class RoundControlReq(BaseModel):
    round_num: int
    action: str
    duration_seconds: Optional[int] = None


class SwapFactionReq(BaseModel):
    team_id_a: int
    team_id_b: int


class CompensationReq(BaseModel):
    team_id: int
    delta: int
    reason: str = "Organizer adjustment"


class FlagSubmitReq(BaseModel):
    team_id: int
    task_id: str
    flag: str = ""
    auto_solve: bool = False


class AudioHintReq(BaseModel):
    team_id: int
    speaker: str
    message: Optional[str] = None


class EliminationReq(BaseModel):
    outcome: str


class TrackerConfigReq(BaseModel):
    tracker_base_url: str


class PodiumVerifyReq(BaseModel):
    team_code: Optional[str] = None
    team_id: Optional[int] = None
    lifeboat_number: Optional[int] = None
    level3_key: str = ""
    usb_serial: str = "ESP32-RELIC-01"
    central_key: str = CENTRAL_SERVER_KEY


class FocusTaskReq(BaseModel):
    team_id: int
    task_id: str


# ---------------------------------------------------------------------------
# Participant & Public Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "Battleworld Protocol Server"}


@app.get("/api/team/identify")
def identify_team(request: Request, pin: Optional[str] = None):
    ip, sys_num, is_local = extract_ip_and_system(request)
    teams = store.get_teams_serialized()
    state = store.get_event_state()
    podium = store.get_podium()

    matched = None
    if pin:
        clean_pin = pin.strip()
        matched = next((t for t in teams if t["pin"] == clean_pin), None)
    elif sys_num:
        matched = next((t for t in teams if t["system_number"] == sys_num), None)

    if matched:
        with _lock:
            if matched["id"] in store.teams:
                store.teams[matched["id"]]["last_ip"] = ip
                matched["last_ip"] = ip
        tid = matched["id"]
        enqueue_db_sync(lambda conn: conn.execute("UPDATE teams SET last_ip = %s WHERE id = %s", (ip, tid)))
        r2_meta = compute_r2_mvp_tethers(teams)
        return {
            "identified": True,
            "ip": ip,
            "detected_system": sys_num,
            "is_localhost": is_local,
            "team": matched,
            "event_state": state,
            "podium": podium,
            "r2_meta": r2_meta,
        }

    return {
        "identified": False,
        "ip": ip,
        "detected_system": sys_num,
        "is_localhost": is_local,
        "team": None,
        "event_state": state,
        "podium": podium,
    }


@app.post("/api/team/pin-login")
def team_pin_login(req: TeamPinLoginReq, request: Request):
    ip, sys_num, is_local = extract_ip_and_system(request)
    teams = store.get_teams_serialized()
    clean_pin = req.pin.strip()
    matched = next((t for t in teams if t["pin"] == clean_pin), None)
    if not matched:
        raise HTTPException(status_code=404, detail="Invalid Team PIN")

    with _lock:
        store.teams[matched["id"]]["last_ip"] = ip
        matched["last_ip"] = ip
    tid = matched["id"]
    enqueue_db_sync(lambda conn: conn.execute("UPDATE teams SET last_ip = %s WHERE id = %s", (ip, tid)))

    return {
        "identified": True,
        "ip": ip,
        "detected_system": matched["system_number"] or sys_num,
        "is_localhost": is_local,
        "team": matched,
        "event_state": store.get_event_state(),
        "podium": store.get_podium(),
        "r2_meta": compute_r2_mvp_tethers(teams),
    }


@app.get("/api/tasks")
def get_tasks(round_num: Optional[int] = None, track: Optional[str] = None):
    rows = list(store.tasks.values())
    if round_num is not None:
        rows = [r for r in rows if r["round_num"] == round_num]
    if track is not None:
        rows = [r for r in rows if r["track"] == track]
    rows.sort(key=lambda r: r["id"])
    return [
        {
            "id": r["id"],
            "round_num": r["round_num"],
            "track": r["track"],
            "title": r["title"],
            "filename": r["filename"],
            "description": r["description"],
            "hint": r.get("hint", ""),
            "tools": r["tools"],
            "flag_format": r["flag_format"],
            "points": r["points"],
            "archive_name": r["archive_name"],
        }
        for r in rows
    ]


@app.post("/api/team/focus-task")
def focus_task(req: FocusTaskReq):
    now = time.time()
    with _lock:
        if req.team_id in store.teams:
            store.teams[req.team_id]["current_task_id"] = req.task_id
            store.teams[req.team_id]["task_started_at"] = now
    enqueue_db_sync(
        lambda conn: conn.execute(
            "UPDATE teams SET current_task_id = %s, task_started_at = %s WHERE id = %s",
            (req.task_id, now, req.team_id),
        )
    )
    return {"ok": True}


@app.post("/api/submit-flag")
async def submit_flag(req: FlagSubmitReq):
    now = time.time()
    seat_contested_msg = None
    surge_msg_broadcast = None
    tracer_unlock_sys = None
    tracer_unlock_payload = None
    r3_auto_end_payload = None

    with _lock:
        if store.event_state["battleworld_override"]:
            raise HTTPException(status_code=403, detail="Battleworld Override active — submissions locked.")

        team = store.teams.get(req.team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")
        if team["status"] in ("eliminated", "stranded", "disqualified"):
            raise HTTPException(status_code=403, detail="Terminal locked — team eliminated or disqualified.")

        task = store.tasks.get(req.task_id)
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")

        if task["round_num"] != store.event_state["current_round"] and task["track"] != "surge":
            raise HTTPException(status_code=403, detail=f"Round {task['round_num']} is not currently active.")

        if store.event_state["round_status"] != "running":
            raise HTTPException(status_code=403, detail="Round timer is paused or ended — submissions frozen.")

        if store.effective_timer() <= 0:
            raise HTTPException(status_code=403, detail="Time expired (00:00) — submissions frozen.")

        if task["track"] == "surge" and not store.event_state["surge_active"]:
            raise HTTPException(status_code=403, detail="Incursion Surge is not active.")

        if (req.team_id, req.task_id) in store.submissions:
            return {"correct": True, "already_solved": True, "message": "Task already solved."}

        # Enforce sequential access across Rounds 1, 2, 3 (and Round 4)
        if task["track"] != "surge":
            track_ids = sorted(
                t["id"]
                for t in store.tasks.values()
                if t["round_num"] == task["round_num"] and t["track"] == task["track"]
            )
            if req.task_id in track_ids:
                idx = track_ids.index(req.task_id)
                if idx > 0 and (req.team_id, track_ids[idx - 1]) not in store.submissions:
                    raise HTTPException(
                        status_code=403,
                        detail=f"Sequential lock: solve {track_ids[idx - 1]} before {req.task_id}.",
                    )

        allow_auto = bool(req.auto_solve and store.event_state.get("testing_mode"))
        submitted = task["answer"].strip() if allow_auto else req.flag.strip()
        expected = task["answer"].strip()
        is_match = (
            is_valid_doom_key(submitted)
            if req.task_id == "4.3"
            else submitted.lower() == expected.lower()
        )
        if not is_match:
            attempts = store.wrong_attempts.get((req.team_id, req.task_id), 0) + 1
            store.wrong_attempts[(req.team_id, req.task_id)] = attempts
            enqueue_db_sync(
                lambda conn: conn.execute(
                    """
                    INSERT INTO wrong_attempts (team_id, task_id, attempts)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (team_id, task_id) DO UPDATE SET attempts = EXCLUDED.attempts
                    """,
                    (req.team_id, req.task_id, attempts),
                )
            )
            return {
                "correct": False,
                "attempts": attempts,
                "message": f"Incorrect flag (-15 PTS penalty on solve). Wrong attempt #{attempts}.",
            }

        if task["track"] == "surge":
            winning_faction = team["faction"]
            if winning_faction not in ("avengers", "doom"):
                raise HTTPException(status_code=400, detail="Team has no faction assigned.")

            store.submissions[(req.team_id, req.task_id)] = {
                "team_id": req.team_id,
                "task_id": req.task_id,
                "submitted_flag": submitted,
                "points_awarded": 200,
                "speed_bonus": 0,
                "submitted_at": now,
            }
            for t in store.teams.values():
                if t["faction"] == winning_faction and t["status"] != "disqualified":
                    t["score_r2"] += 200
            store.event_state["surge_active"] = False
            store.event_state["surge_winner"] = winning_faction

            enqueue_db_sync(
                lambda conn: (
                    conn.execute(
                        "INSERT INTO submissions (team_id, task_id, submitted_flag, points_awarded, speed_bonus, submitted_at) VALUES (%s, %s, %s, 200, 0, %s) ON CONFLICT DO NOTHING",
                        (req.team_id, req.task_id, submitted, now),
                    ),
                    conn.execute(
                        "UPDATE teams SET score_r2 = score_r2 + 200 WHERE faction = %s AND status != 'disqualified'",
                        (winning_faction,),
                    ),
                    conn.execute(
                        "UPDATE event_state SET surge_active = 0, surge_winner = %s WHERE id = 1",
                        (winning_faction,),
                    ),
                )
            )
            surge_msg_broadcast = {
                "type": "SCORE_UPDATE",
                "surge_winner": winning_faction,
                "message": f"INCURSION SURGE CAPTURED BY {winning_faction.upper()} (+200 PTS TO FACTION)!",
            }
            resp_payload = {
                "correct": True,
                "points_awarded": 200,
                "message": f"Surge solved! +200 PTS awarded to {winning_faction.upper()}!",
            }

        elif task["round_num"] == 4:
            lvl = int(task["id"].split(".")[1])
            if lvl > team["r4_level"] + 1:
                raise HTTPException(status_code=400, detail="Complete previous calibration level first.")

            store.submissions[(req.team_id, req.task_id)] = {
                "team_id": req.team_id,
                "task_id": req.task_id,
                "submitted_flag": submitted,
                "points_awarded": 0,
                "speed_bonus": 0,
                "submitted_at": now,
            }
            new_lvl = max(team["r4_level"], lvl)
            unlocked = True if new_lvl >= 3 else team["tracer_unlocked"]
            new_status = "tracer_unlocked" if unlocked else team["status"]
            team["r4_level"] = new_lvl
            team["tracer_unlocked"] = unlocked
            team["status"] = new_status
            team["last_solve_at"] = now
            team["task_started_at"] = now

            enqueue_db_sync(
                lambda conn: (
                    conn.execute(
                        "INSERT INTO submissions (team_id, task_id, submitted_flag, points_awarded, speed_bonus, submitted_at) VALUES (%s, %s, %s, 0, 0, %s) ON CONFLICT DO NOTHING",
                        (req.team_id, req.task_id, submitted, now),
                    ),
                    conn.execute(
                        "UPDATE teams SET r4_level = %s, tracer_unlocked = %s, status = %s, last_solve_at = %s, task_started_at = %s WHERE id = %s",
                        (new_lvl, 1 if unlocked else 0, new_status, now, now, req.team_id),
                    ),
                )
            )
            if unlocked and team["system_number"]:
                tracer_unlock_sys = team["system_number"]
                tracer_unlock_payload = {
                    "type": "TRACER_UNLOCK",
                    "team_code": team["team_code"],
                    "activation_passcode": team["activation_passcode"],
                }
            resp_payload = {
                "correct": True,
                "r4_level": new_lvl,
                "tracer_unlocked": unlocked,
                "message": f"Calibration Level {lvl} verified!" + (" Doom-Tracer unlocked!" if unlocked else ""),
            }

        else:
            wrong_cnt = store.wrong_attempts.get((req.team_id, req.task_id), 0)
            penalty = wrong_cnt * 15
            adjusted_base = max(task["points"] // 2, task["points"] - penalty)
            dur = max(1, int(store.event_state.get("round_duration", 2100)))
            rem = min(dur, max(0, store.effective_timer()))
            # Smoothly decays from +50 to 0 across the entire round duration (no early cutoff)
            time_bonus = round(50 * (rem / dur))
            solve_order = sum(1 for (_, tid) in store.submissions.keys() if tid == req.task_id)
            rank_bonus = max(0, 15 - solve_order * 5)
            speed_bonus = time_bonus + rank_bonus
            total_award = adjusted_base + speed_bonus

            store.submissions[(req.team_id, req.task_id)] = {
                "team_id": req.team_id,
                "task_id": req.task_id,
                "submitted_flag": submitted,
                "points_awarded": adjusted_base,
                "speed_bonus": speed_bonus,
                "submitted_at": now,
            }
            score_col = f"score_r{task['round_num']}"
            team[score_col] += total_award
            team["last_solve_at"] = now
            team["task_started_at"] = now

            enqueue_db_sync(
                lambda conn: (
                    conn.execute(
                        "INSERT INTO submissions (team_id, task_id, submitted_flag, points_awarded, speed_bonus, submitted_at) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                        (req.team_id, req.task_id, submitted, adjusted_base, speed_bonus, now),
                    ),
                    conn.execute(
                        f"UPDATE teams SET {score_col} = {score_col} + %s, last_solve_at = %s, task_started_at = %s WHERE id = %s",
                        (total_award, now, now, req.team_id),
                    ),
                )
            )

            if task["round_num"] == 3:
                ranked = store.get_teams_serialized()
                top5 = [t for t in ranked if t["status"] not in ("eliminated", "stranded", "disqualified")][:5]
                if any(t["id"] == req.team_id for t in top5):
                    seat_contested_msg = {
                        "type": "SCORE_UPDATE",
                        "seat_contested": True,
                        "message": f"SEAT CONTESTED — {team['team_name']} surged into Top-5 contention!",
                    }

            # Auto-end Round 3 immediately once 5 lifeboats are locked
            r3_auto_end_payload = None
            if task["round_num"] == 3 and req.task_id == "3.3":
                surviving = [
                    t for t in store.get_teams_serialized()
                    if t["status"] not in ("eliminated", "stranded", "disqualified")
                ]
                boarded = [t for t in surviving if "3.3" in t["solved_tasks"]]
                if len(boarded) >= 5:
                    boarded.sort(key=lambda t: (t.get("last_solve_at") or 0, t["id"]))
                    winners = boarded[:5]
                    winner_ids = {t["id"] for t in winners}
                    boat_map = {t["id"]: idx + 1 for idx, t in enumerate(winners)}
                    status_updates = []
                    survivor_names = []
                    stranded_names = []
                    for t in surviving:
                        if t["id"] in winner_ids:
                            boat_num = boat_map[t["id"]]
                            store.teams[t["id"]]["status"] = "r3_boat_secured"
                            store.teams[t["id"]]["sailboat_number"] = boat_num
                            status_updates.append(("r3_boat_secured", boat_num, t["id"]))
                            survivor_names.append(f"{t['team_name']} (BOAT #{boat_num})")
                        else:
                            store.teams[t["id"]]["status"] = "stranded"
                            store.teams[t["id"]]["sailboat_number"] = None
                            status_updates.append(("stranded", None, t["id"]))
                            stranded_names.append(t["team_name"])
                    store.event_state["round_status"] = "cutscene"
                    store.event_state["timer_remaining"] = 0
                    store.event_state["timer_updated_at"] = now
                    store.event_state["r3_end_active"] = True
                    enqueue_db_sync(
                        lambda conn: (
                            conn.execute(
                                "UPDATE event_state SET round_status = 'cutscene', timer_remaining = 0, timer_updated_at = %s WHERE id = 1",
                                (now,),
                            ),
                            conn.cursor().executemany("UPDATE teams SET status = %s, sailboat_number = %s WHERE id = %s", status_updates)
                            if status_updates
                            else None,
                        )
                    )
                    r3_auto_end_payload = {
                        "type": "R3_END_CUTSCENE",
                        "voice": "/static/media/zemo_r3_end.mp3",
                        "survivors": survivor_names,
                        "stranded": stranded_names,
                    }

            pen_txt = f" (-{penalty} wrong-try penalty)" if penalty else ""
            resp_payload = {
                "correct": True,
                "points_awarded": adjusted_base,
                "speed_bonus": speed_bonus,
                "message": f"Flag verified! +{adjusted_base} base +{speed_bonus} time bonus{pen_txt} = +{total_award} PTS",
            }

    if surge_msg_broadcast:
        await manager.broadcast_all(surge_msg_broadcast)
    if tracer_unlock_sys and tracer_unlock_payload:
        await manager.send_to_team(tracer_unlock_sys, tracer_unlock_payload)
    if seat_contested_msg:
        await manager.broadcast_all(seat_contested_msg)
    if r3_auto_end_payload:
        await manager.broadcast_projector(r3_auto_end_payload)
    await broadcast_full_state()
    return resp_payload


@app.get("/api/qr/{team_id}")
def get_team_qr(team_id: int):
    with _lock:
        team = store.teams.get(team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")
        url = (store.event_state.get("tracker_base_url") or "https://doomtracker123.vercel.app").rstrip("/")
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return Response(content=buf.getvalue(), media_type="image/svg+xml")


@app.get("/api/team-target")
def get_team_target(boat: Optional[int] = None, team: Optional[str] = None):
    with _lock:
        resolved_boat = boat
        matched_team = None
        if team:
            tcode = team.strip().upper()
            matched_team = next((t for t in store.teams.values() if t["team_code"] == tcode), None)
            if matched_team and matched_team.get("sailboat_number"):
                resolved_boat = int(matched_team["sailboat_number"])
        if not resolved_boat or not (1 <= resolved_boat <= 5):
            raise HTTPException(status_code=400, detail="Valid sailboat number (1-5) required")
        sb = store.sailboats.get(resolved_boat, {})
        lat = sb.get("target_lat")
        lng = sb.get("target_lng")
        registered = lat is not None and lng is not None
        return {
            "ok": True,
            "sailboat_number": resolved_boat,
            "registered": registered,
            "target_lat": lat if registered else None,
            "target_lng": lng if registered else None,
            "message": None if registered else "Location not registered",
            "team_code": matched_team["team_code"] if matched_team else f"BOAT-{resolved_boat:02d}",
            "team_name": matched_team["team_name"] if matched_team else None,
        }


@app.get("/api/projector/state")
def get_projector_state():
    teams = store.get_teams_serialized()
    return {
        "event_state": store.get_event_state(),
        "teams": teams,
        "podium": store.get_podium(),
        "r2_meta": compute_r2_mvp_tethers(teams),
    }


# ---------------------------------------------------------------------------
# Admin Command Center (/fishnchips) Endpoints
# ---------------------------------------------------------------------------
@app.post("/api/admin/login")
def admin_login(req: AdminLoginReq, response: Response):
    if req.username != ADMIN_USERNAME or req.password != ADMIN_PASSWORD:
        raise HTTPException(status_code=401, detail="Invalid admin credentials")
    token = make_admin_token(req.username)
    response.set_cookie(key="admin_token", value=token, httponly=True, samesite="lax")
    return {"ok": True, "token": token}


@app.post("/api/admin/logout")
def admin_logout(response: Response):
    response.delete_cookie("admin_token")
    return {"ok": True}


@app.get("/api/admin/state")
def admin_get_state(_: bool = Depends(require_admin)):
    teams = store.get_teams_serialized()
    return {
        "event_state": store.get_event_state(),
        "teams": teams,
        "podium": store.get_podium(),
        "r2_meta": compute_r2_mvp_tethers(teams),
        "online_systems": manager.get_online_systems(),
        "system_range": {"min": SYSTEM_MIN, "max": SYSTEM_MAX},
    }


@app.post("/api/admin/ping-systems")
async def admin_ping_systems(_: bool = Depends(require_admin)):
    await manager.broadcast_teams({"type": "PING", "ts": time.time()})
    await asyncio.sleep(0.15)
    online = manager.get_online_systems()
    await manager.broadcast_admin({"type": "ONLINE_SYSTEMS", "online_systems": online})
    return {"ok": True, "online_systems": online}


@app.post("/api/admin/teams")
async def admin_create_team(req: TeamCreateReq, _: bool = Depends(require_admin)):
    raise HTTPException(status_code=403, detail="Fixed roster — adding teams is disabled.")


@app.post("/api/admin/teams/bulk-csv")
async def admin_bulk_csv(file: UploadFile = File(...), _: bool = Depends(require_admin)):
    raise HTTPException(status_code=403, detail="Fixed roster — bulk CSV import is disabled.")


@app.delete("/api/admin/teams/{team_id}")
async def admin_delete_team(team_id: int, _: bool = Depends(require_admin)):
    raise HTTPException(status_code=403, detail="Fixed roster — deleting teams is disabled.")


@app.post("/api/admin/clear-systems")
async def admin_clear_systems(_: bool = Depends(require_admin)):
    with _lock:
        for t in store.teams.values():
            t["system_number"] = None
    enqueue_db_sync(lambda conn: conn.execute("UPDATE teams SET system_number = NULL"))
    await broadcast_full_state()
    return {"ok": True}


def _switch_roster_mode(testing_mode: bool):
    now = time.time()
    if testing_mode:
        new_rows = build_team_rows(SEED_TEST_TEAMS, prefix="TEST", fixed_pins=["1111", "2222"])
    else:
        new_rows = build_team_rows(SEED_REAL_TEAMS, prefix="TEAM")

    with _lock:
        store.teams.clear()
        for r in new_rows:
            store.teams[r["id"]] = r
        store.next_team_id = len(new_rows) + 1
        store.submissions.clear()
        store.wrong_attempts.clear()
        for p in store.podium:
            p.update({"team_id": None, "team_name": None, "sailboat_number": None, "usb_serial": None, "level3_key": None, "verified_at": None})
        store.event_state.update(
            {
                "booted": False,
                "current_round": 0,
                "round_status": "standby",
                "timer_remaining": 2100,
                "timer_updated_at": now,
                "draft_doom_revealed": False,
                "draft_avengers_revealed": False,
                "draft_phase": None,
                "surge_active": False,
                "surge_winner": None,
                "elimination_outcome": None,
                "r2_elim_phase": None,
                "r2_mvp_ids": [],
                "civil_war_active": False,
                "battleworld_override": False,
                "excluded_systems": [],
                "testing_mode": testing_mode,
            }
        )

    db_tuples = [
        (r["id"], r["team_code"], r["team_name"], r["member_1"], r["member_2"], r["pin"], r["activation_passcode"])
        for r in new_rows
    ]
    tm_int = 1 if testing_mode else 0
    enqueue_db_sync(
        lambda conn: (
            conn.execute("TRUNCATE TABLE submissions, compensation_logs, wrong_attempts, teams RESTART IDENTITY CASCADE"),
            conn.cursor().executemany(
                "INSERT INTO teams (id, team_code, team_name, member_1, member_2, pin, activation_passcode) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                db_tuples,
            ),
            conn.execute("SELECT setval(pg_get_serial_sequence('teams', 'id'), (SELECT COALESCE(MAX(id), 1) FROM teams))"),
            conn.execute("UPDATE podium SET team_id = NULL, team_name = NULL, sailboat_number = NULL, usb_serial = NULL, level3_key = NULL, verified_at = NULL"),
            conn.execute(
                """
                UPDATE event_state SET
                    booted = 0, current_round = 0, round_status = 'standby',
                    timer_remaining = 2100, timer_updated_at = %s,
                    draft_doom_revealed = 0, draft_avengers_revealed = 0,
                    surge_active = 0, surge_winner = NULL, elimination_outcome = NULL,
                    civil_war_active = 0, battleworld_override = 0, excluded_systems = '[]',
                    testing_mode = %s
                WHERE id = 1
                """,
                (now, tm_int),
            ),
        )
    )
    return len(new_rows)


@app.post("/api/admin/testing-mode/enter")
async def admin_enter_testing_mode(_: bool = Depends(require_admin)):
    count = _switch_roster_mode(testing_mode=True)
    await broadcast_full_state()
    return {"ok": True, "testing_mode": True, "teams_count": count}


@app.post("/api/admin/testing-mode/exit")
async def admin_exit_testing_mode(_: bool = Depends(require_admin)):
    count = _switch_roster_mode(testing_mode=False)
    await broadcast_full_state()
    return {"ok": True, "testing_mode": False, "teams_count": count}


@app.post("/api/admin/assign-systems")
async def admin_assign_systems(req: AssignSystemsReq, _: bool = Depends(require_admin)):
    excluded = {s.zfill(2) for s in req.excluded_systems}
    online_keys = set(manager.get_online_systems().keys())
    base_nums = {f"{n:02d}" for n in range(SYSTEM_MIN, SYSTEM_MAX + 1)}
    all_candidates = sorted(base_nums | {k for k in online_keys if k.isdigit()}, key=lambda x: int(x))
    available = [s for s in all_candidates if s not in excluded]
    with _lock:
        team_ids = sorted(store.teams.keys())
        if len(team_ids) > len(available):
            raise HTTPException(
                status_code=400,
                detail=f"Not enough available systems ({len(available)}) for {len(team_ids)} teams.",
            )
        # Prioritize online systems first if available, then shuffle assignments
        online_avail = [s for s in available if s in online_keys]
        offline_avail = [s for s in available if s not in online_keys]
        random.shuffle(online_avail)
        random.shuffle(offline_avail)
        ordered_pool = online_avail + offline_avail

        for t in store.teams.values():
            t["system_number"] = None

        updates = []
        for idx, tid in enumerate(team_ids):
            sys_num = ordered_pool[idx]
            store.teams[tid]["system_number"] = sys_num
            updates.append((sys_num, tid))

        excl_sorted = sorted(list(excluded))
        store.event_state["excluded_systems"] = excl_sorted

    excl_json = json.dumps(excl_sorted)
    enqueue_db_sync(
        lambda conn: (
            conn.execute("UPDATE teams SET system_number = NULL"),
            conn.cursor().executemany("UPDATE teams SET system_number = %s WHERE id = %s", updates),
            conn.execute("UPDATE event_state SET excluded_systems = %s WHERE id = 1", (excl_json,)),
        )
    )
    await broadcast_full_state()
    return {"ok": True, "assigned": len(team_ids)}


@app.post("/api/admin/boot")
async def admin_boot_system(_: bool = Depends(require_admin)):
    with _lock:
        store.event_state["booted"] = True
        store.event_state["round_status"] = "welcome"
    enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET booted = 1, round_status = 'welcome' WHERE id = 1"))
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/round-control")
async def admin_round_control(req: RoundControlReq, _: bool = Depends(require_admin)):
    default_durations = {1: 2100, 2: 2700, 3: 2400, 4: 2700}
    now = time.time()
    with _lock:
        if req.action == "start":
            dur = req.duration_seconds or default_durations.get(req.round_num, 2100)
            new_status = "cutscene" if req.round_num in (1, 2, 3, 4) else "running"
            store.event_state["booted"] = True
            store.event_state["current_round"] = req.round_num
            store.event_state["round_status"] = new_status
            store.event_state["timer_remaining"] = dur
            store.event_state["round_duration"] = dur
            store.event_state["timer_updated_at"] = now
            store.event_state["battleworld_override"] = False
            store.event_state["r2_elim_phase"] = None
            if req.round_num == 3:
                store.event_state["civil_war_active"] = True
                store.event_state["elimination_outcome"] = None

            faction_updates = []
            if req.round_num == 2:
                # Auto-assign snake-draft factions if any active team is still unassigned
                teams_sorted = store.get_teams_serialized()
                active = [t for t in teams_sorted if t["status"] != "disqualified"]
                if any(t["faction"] == "unassigned" for t in active):
                    for idx, t in enumerate(active):
                        cycle = idx % 4
                        fac = "doom" if cycle in (0, 3) else "avengers"
                        store.teams[t["id"]]["faction"] = fac
                        faction_updates.append((fac, t["id"]))
                store.event_state["draft_phase"] = "doom"
                store.event_state["draft_doom_revealed"] = True
                store.event_state["draft_avengers_revealed"] = False
            else:
                store.event_state["draft_phase"] = None

            for t in store.teams.values():
                if req.round_num == 3 and t["status"] in ("mvp_tether", "mvp_rescued", "r2_victory"):
                    t["status"] = "active"
                if req.round_num == 4 and t["status"] == "r3_boat_secured":
                    t["status"] = "active"
                if t["status"] in ("active", "mvp_tether", "mvp_rescued"):
                    t["task_started_at"] = now

            doom_names = [t["team_name"] for t in store.teams.values() if t["faction"] == "doom" and t["status"] != "disqualified"]
            enqueue_db_sync(
                lambda conn: (
                    conn.cursor().executemany("UPDATE teams SET faction = %s WHERE id = %s", faction_updates)
                    if faction_updates
                    else None,
                    conn.execute(
                        "UPDATE event_state SET booted = 1, current_round = %s, round_status = %s, timer_remaining = %s, timer_updated_at = %s, battleworld_override = 0 WHERE id = 1",
                        (req.round_num, new_status, dur, now),
                    ),
                    conn.execute(
                        "UPDATE teams SET task_started_at = %s WHERE status IN ('active', 'mvp_tether', 'mvp_rescued')",
                        (now,),
                    ),
                )
            )
            if req.round_num == 1:
                await manager.broadcast_projector(
                    {
                        "type": "ROUND1_INTRO_CUTSCENE",
                        "video": "/static/media/round1_intro.mp4",
                    }
                )
            elif req.round_num == 2:
                await manager.broadcast_projector(
                    {
                        "type": "R2_DRAFT_PHASE",
                        "phase": "doom",
                        "voice": "/static/media/doom_draft_voice.mpeg",
                        "teams": doom_names,
                    }
                )
            elif req.round_num == 3:
                await manager.broadcast_all({"type": "CIVIL_WAR_SIREN"})
            elif req.round_num == 4:
                finalists = [
                    t["team_name"]
                    for t in store.get_teams_serialized()
                    if t["status"] not in ("eliminated", "stranded", "disqualified")
                ]
                await manager.broadcast_projector(
                    {
                        "type": "R4_ULTRON_CUTSCENE",
                        "voice": "/static/media/ultron_round4.mp3",
                        "finalists": finalists,
                    }
                )
        elif req.action == "pause":
            rem = store.effective_timer()
            store.event_state["round_status"] = "paused"
            store.event_state["timer_remaining"] = rem
            store.event_state["timer_updated_at"] = now
            enqueue_db_sync(
                lambda conn: conn.execute(
                    "UPDATE event_state SET round_status = 'paused', timer_remaining = %s, timer_updated_at = %s WHERE id = 1",
                    (rem, now),
                )
            )
        elif req.action == "resume":
            store.event_state["round_status"] = "running"
            store.event_state["timer_updated_at"] = now
            enqueue_db_sync(
                lambda conn: conn.execute(
                    "UPDATE event_state SET round_status = 'running', timer_updated_at = %s WHERE id = 1",
                    (now,),
                )
            )
        elif req.action == "end":
            store.event_state["timer_remaining"] = 0
            store.event_state["timer_updated_at"] = now
            if req.round_num == 2:
                r2_meta = compute_r2_mvp_tethers()
                auto_outcome = "doom_wins" if r2_meta["doom_total"] >= r2_meta["avengers_total"] else "avengers_wins"
                # Release lock before calling async admin_elimination_cutscene
            elif req.round_num == 3:
                teams = store.get_teams_serialized()
                surviving = [t for t in teams if t["status"] not in ("eliminated", "stranded", "disqualified")]
                def r3_key(t):
                    all3 = all(tid in t["solved_tasks"] for tid in ("3.1", "3.2", "3.3"))
                    return (0 if all3 else 1, -t["total_score"], t.get("last_solve_at") or 0, t["id"])
                surviving.sort(key=r3_key)

                status_updates = []
                survivor_names = []
                stranded_names = []
                for idx, t in enumerate(surviving):
                    if idx < 5:
                        boat_num = idx + 1
                        store.teams[t["id"]]["status"] = "r3_boat_secured"
                        store.teams[t["id"]]["sailboat_number"] = boat_num
                        status_updates.append(("r3_boat_secured", boat_num, t["id"]))
                        survivor_names.append(f"{t['team_name']} (BOAT #{boat_num})")
                    else:
                        store.teams[t["id"]]["status"] = "stranded"
                        store.teams[t["id"]]["sailboat_number"] = None
                        status_updates.append(("stranded", None, t["id"]))
                        stranded_names.append(t["team_name"])

                store.event_state["round_status"] = "cutscene"
                store.event_state["r3_end_active"] = True
                enqueue_db_sync(
                    lambda conn: (
                        conn.execute(
                            "UPDATE event_state SET round_status = 'cutscene', timer_remaining = 0, timer_updated_at = %s WHERE id = 1",
                            (now,),
                        ),
                        conn.cursor().executemany("UPDATE teams SET status = %s, sailboat_number = %s WHERE id = %s", status_updates)
                        if status_updates
                        else None,
                    )
                )
                await manager.broadcast_projector(
                    {
                        "type": "R3_END_CUTSCENE",
                        "voice": "/static/media/zemo_r3_end.mp3",
                        "survivors": survivor_names,
                        "stranded": stranded_names,
                    }
                )
            else:
                store.event_state["round_status"] = "ended"
                enqueue_db_sync(
                    lambda conn: conn.execute(
                        "UPDATE event_state SET round_status = 'ended', timer_remaining = 0, timer_updated_at = %s WHERE id = 1",
                        (now,),
                    )
                )
        else:
            raise HTTPException(status_code=400, detail="Unknown action")

    if req.action == "end" and req.round_num == 2:
        return await admin_elimination_cutscene(EliminationReq(outcome=auto_outcome), True)

    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/auto-assign-factions")
async def admin_auto_assign_factions(_: bool = Depends(require_admin)):
    with _lock:
        teams = store.get_teams_serialized()
        active = [t for t in teams if t["status"] != "disqualified"]
        updates = []
        for idx, t in enumerate(active):
            cycle = idx % 4
            faction = "doom" if cycle in (0, 3) else "avengers"
            store.teams[t["id"]]["faction"] = faction
            updates.append((faction, t["id"]))
        store.event_state["draft_doom_revealed"] = False
        store.event_state["draft_avengers_revealed"] = False

    enqueue_db_sync(
        lambda conn: (
            conn.cursor().executemany("UPDATE teams SET faction = %s WHERE id = %s", updates),
            conn.execute("UPDATE event_state SET draft_doom_revealed = 0, draft_avengers_revealed = 0 WHERE id = 1"),
        )
    )
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/swap-faction")
async def admin_swap_faction(req: SwapFactionReq, _: bool = Depends(require_admin)):
    with _lock:
        a = store.teams.get(req.team_id_a)
        b = store.teams.get(req.team_id_b)
        if not a or not b:
            raise HTTPException(status_code=404, detail="Team not found")
        fa, fb = a["faction"], b["faction"]
        a["faction"] = fb
        b["faction"] = fa

    enqueue_db_sync(
        lambda conn: (
            conn.execute("UPDATE teams SET faction = %s WHERE id = %s", (fb, req.team_id_a)),
            conn.execute("UPDATE teams SET faction = %s WHERE id = %s", (fa, req.team_id_b)),
        )
    )
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/draft-animation/{faction}")
async def admin_draft_animation(faction: str, _: bool = Depends(require_admin)):
    if faction not in ("doom", "avengers"):
        raise HTTPException(status_code=400, detail="Faction must be doom or avengers")
    with _lock:
        key = "draft_doom_revealed" if faction == "doom" else "draft_avengers_revealed"
        store.event_state[key] = True
        targeted = [t for t in store.teams.values() if t["faction"] == faction]

    enqueue_db_sync(lambda conn: conn.execute(f"UPDATE event_state SET {key} = 1 WHERE id = 1"))

    await manager.broadcast_projector(
        {
            "type": "DRAFT_SEQUENCE",
            "faction": faction,
            "teams": [t["team_name"] for t in targeted],
        }
    )
    for t in targeted:
        if t["system_number"]:
            await manager.send_to_team(t["system_number"], {"type": "DRAFT_SEQUENCE", "faction": faction})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/compensation")
async def admin_compensation(req: CompensationReq, _: bool = Depends(require_admin)):
    with _lock:
        team = store.teams.get(req.team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")
        cur_round = int(store.event_state.get("current_round") or 0)
        if cur_round in (1, 2, 3):
            score_col = f"score_r{cur_round}"
            logged_reason = f"[R{cur_round}] {req.reason}"
        else:
            score_col = "score_comp"
            logged_reason = req.reason
        team[score_col] = int(team.get(score_col) or 0) + req.delta

    enqueue_db_sync(
        lambda conn: (
            conn.execute(f"UPDATE teams SET {score_col} = {score_col} + %s WHERE id = %s", (req.delta, req.team_id)),
            conn.execute("INSERT INTO compensation_logs (team_id, delta, reason) VALUES (%s, %s, %s)", (req.team_id, req.delta, logged_reason)),
        )
    )
    await manager.broadcast_all(
        {"type": "COMPENSATION", "team_id": req.team_id, "delta": req.delta, "round_num": cur_round, "reason": logged_reason}
    )
    await broadcast_full_state()
    return {"ok": True, "score_column": score_col}


@app.post("/api/admin/disqualify/{team_id}")
async def admin_disqualify(team_id: int, _: bool = Depends(require_admin)):
    with _lock:
        team = store.teams.get(team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")
        team["status"] = "disqualified"
        sys_num = team["system_number"]

    enqueue_db_sync(lambda conn: conn.execute("UPDATE teams SET status = 'disqualified' WHERE id = %s", (team_id,)))
    if sys_num:
        await manager.send_to_team(sys_num, {"type": "DISQUALIFY", "team_id": team_id})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/audio-hint")
async def admin_audio_hint(req: AudioHintReq, _: bool = Depends(require_admin)):
    default_msgs = {
        "doom": "Pathetic. Check the file header magic bytes and inspect every metadata field.",
        "stark": "F.R.I.D.A.Y. flagged an anomaly in the recovered dump — check ROT13 before Base64.",
        "zemo": "Look closely at the Modified timestamp seconds on the carved manifest.",
    }
    with _lock:
        team = store.teams.get(req.team_id)
        if not team or not team["system_number"]:
            raise HTTPException(status_code=404, detail="Team or assigned system not found")
        sys_num = team["system_number"]

    await manager.send_to_team(
        sys_num,
        {
            "type": "AUDIO_HINT",
            "speaker": req.speaker,
            "message": req.message or default_msgs.get(req.speaker, "Check your forensic artifacts carefully."),
            "audio_url": f"/static/media/{req.speaker}_hint.mp3",
        },
    )
    return {"ok": True}


@app.post("/api/admin/incursion-surge")
async def admin_incursion_surge(_: bool = Depends(require_admin)):
    with _lock:
        store.event_state["surge_active"] = True
        store.event_state["surge_winner"] = None
    enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET surge_active = 1, surge_winner = NULL WHERE id = 1"))
    await manager.broadcast_all({"type": "INCURSION_SURGE", "active": True})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/elimination-cutscene")
async def admin_elimination_cutscene(req: EliminationReq, _: bool = Depends(require_admin)):
    if req.outcome not in ("doom_wins", "avengers_wins"):
        raise HTTPException(status_code=400, detail="Outcome must be doom_wins or avengers_wins")

    winning_faction = "doom" if req.outcome == "doom_wins" else "avengers"
    losing_faction = "avengers" if winning_faction == "doom" else "doom"

    with _lock:
        teams = store.get_teams_serialized()
        winning_teams = [t for t in teams if t["faction"] == winning_faction and t["status"] != "disqualified"]
        losing_teams = [t for t in teams if t["faction"] == losing_faction and t["status"] != "disqualified"]

        def r2_solves(t):
            return sum(1 for tid in t["solved_tasks"] if tid.startswith("2A.") or tid.startswith("2D."))

        eligible = [t for t in losing_teams if r2_solves(t) >= 2]
        if not eligible:
            eligible = list(losing_teams)
        eligible.sort(key=lambda x: (-int(x.get("score_r2") or 0), -x["total_score"], x["id"]))
        mvp_ids = [t["id"] for t in eligible[:3]]

        updates = []
        for t in winning_teams:
            store.teams[t["id"]]["status"] = "r2_victory"
            updates.append(("r2_victory", t["id"]))
        # All losing-faction teams start in eliminated glitch during Phase 1; MVPs are rescued in Phase 2!
        for t in losing_teams:
            store.teams[t["id"]]["status"] = "eliminated"
            updates.append(("eliminated", t["id"]))

        phase = "doom_delete" if req.outcome == "doom_wins" else "loki"
        store.event_state["elimination_outcome"] = req.outcome
        store.event_state["r2_elim_phase"] = phase
        store.event_state["r2_mvp_ids"] = mvp_ids
        store.event_state["round_status"] = "cutscene"

        elim_names = [t["team_name"] for t in losing_teams if t["id"] not in mvp_ids]
        mvp_names = [t["team_name"] for t in losing_teams if t["id"] in mvp_ids]

    enqueue_db_sync(
        lambda conn: (
            conn.cursor().executemany("UPDATE teams SET status = %s WHERE id = %s", updates) if updates else None,
            conn.execute("UPDATE event_state SET elimination_outcome = %s, round_status = 'cutscene' WHERE id = 1", (req.outcome,)),
        )
    )

    await manager.broadcast_projector(
        {
            "type": "R2_ELIM_PHASE",
            "outcome": req.outcome,
            "phase": phase,
            "voice": "/static/media/doom_victory_voice.mp3" if req.outcome == "doom_wins" else "/static/media/loki_prunes_voice.mp3",
            "eliminated_teams": elim_names,
            "mvp_teams": mvp_names,
        }
    )
    await broadcast_full_state()
    return {"ok": True, "mvp_rescued_ids": mvp_ids}


@app.post("/api/projector/r2-elim-next")
async def projector_r2_elim_next():
    next_phase = None
    mvp_names = []
    elim_names = []
    mvp_updates = []
    with _lock:
        phase = store.event_state.get("r2_elim_phase")
        outcome = store.event_state.get("elimination_outcome")
        mvp_ids = set(store.event_state.get("r2_mvp_ids") or [])
        losing_faction = "avengers" if outcome == "doom_wins" else "doom"
        losing_teams = [t for t in store.get_teams_serialized() if t["faction"] == losing_faction and t["status"] != "disqualified"]
        mvp_names = [t["team_name"] for t in losing_teams if t["id"] in mvp_ids]
        elim_names = [t["team_name"] for t in losing_teams if t["id"] not in mvp_ids]

        if phase == "loki":
            next_phase = "stark"
            store.event_state["r2_elim_phase"] = "stark"
            for tid in mvp_ids:
                if tid in store.teams:
                    store.teams[tid]["status"] = "mvp_rescued"
                    mvp_updates.append(("mvp_rescued", tid))
        elif phase == "doom_delete":
            next_phase = "doom_spare"
            store.event_state["r2_elim_phase"] = "doom_spare"
            for tid in mvp_ids:
                if tid in store.teams:
                    store.teams[tid]["status"] = "mvp_rescued"
                    mvp_updates.append(("mvp_rescued", tid))
        elif phase in ("stark", "doom_spare"):
            next_phase = "done"
            store.event_state["r2_elim_phase"] = None
            store.event_state["round_status"] = "ended"

    if mvp_updates:
        enqueue_db_sync(lambda conn: conn.cursor().executemany("UPDATE teams SET status = %s WHERE id = %s", mvp_updates))

    if next_phase == "stark":
        await manager.broadcast_projector(
            {
                "type": "R2_ELIM_PHASE",
                "outcome": "avengers_wins",
                "phase": "stark",
                "voice": "/static/media/stark_save_voice.mp3",
                "eliminated_teams": elim_names,
                "mvp_teams": mvp_names,
            }
        )
        await broadcast_full_state()
    elif next_phase == "doom_spare":
        await broadcast_full_state()
    elif next_phase == "done":
        enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET round_status = 'ended' WHERE id = 1"))
        await manager.broadcast_projector({"type": "CLEAR_CUTSCENE"})
        await broadcast_full_state()

    return {"ok": True, "next_phase": next_phase}


@app.post("/api/admin/civil-war")
async def admin_civil_war(_: bool = Depends(require_admin)):
    with _lock:
        store.event_state["civil_war_active"] = True
        store.event_state["elimination_outcome"] = None
        for t in store.teams.values():
            if t["status"] in ("mvp_tether", "mvp_rescued", "r2_victory"):
                t["status"] = "active"
    enqueue_db_sync(
        lambda conn: (
            conn.execute("UPDATE event_state SET civil_war_active = 1, elimination_outcome = NULL WHERE id = 1"),
            conn.execute("UPDATE teams SET status = 'active' WHERE status IN ('mvp_tether', 'mvp_rescued', 'r2_victory')"),
        )
    )
    await manager.broadcast_all({"type": "CIVIL_WAR_SIREN"})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/tracker-override/{team_id}")
async def admin_tracker_override(team_id: int, _: bool = Depends(require_admin)):
    with _lock:
        team = store.teams.get(team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")
        if not team.get("sailboat_number"):
            used_boats = {t.get("sailboat_number") for t in store.teams.values() if t.get("sailboat_number")}
            avail = next((n for n in range(1, 6) if n not in used_boats), ((team_id - 1) % 5) + 1)
            team["sailboat_number"] = avail
        boat_num = team["sailboat_number"]
        team["r4_level"] = 3
        team["tracer_unlocked"] = True
        team["status"] = "tracer_unlocked"
        sys_num = team["system_number"]
        passcode = team["activation_passcode"]
        tcode = team["team_code"]

    enqueue_db_sync(
        lambda conn: conn.execute(
            "UPDATE teams SET r4_level = 3, tracer_unlocked = 1, status = 'tracer_unlocked', sailboat_number = %s WHERE id = %s",
            (boat_num, team_id),
        )
    )
    if sys_num:
        await manager.send_to_team(sys_num, {"type": "TRACER_UNLOCK", "team_code": tcode, "activation_passcode": passcode})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/tracker-config")
async def admin_tracker_config(req: TrackerConfigReq, _: bool = Depends(require_admin)):
    url = req.tracker_base_url.strip()
    with _lock:
        store.event_state["tracker_base_url"] = url
    enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET tracker_base_url = %s WHERE id = 1", (url,)))
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/podium/verify")
async def verify_podium(req: PodiumVerifyReq):
    if req.central_key not in (CENTRAL_SERVER_KEY, "RELIC_HW_TOKEN_2026"):
        raise HTTPException(status_code=403, detail="Invalid Central Server hardware key")
    key_up = (req.level3_key or "").strip().upper()
    if key_up and not is_valid_doom_key(key_up):
        raise HTTPException(status_code=400, detail="Invalid Level 3 Hidden Key (must match relic_leftover.py rules, e.g. DOOM-4994)")

    with _lock:
        team = None
        if req.team_id:
            team = store.teams.get(req.team_id)
        elif req.team_code:
            tcode = req.team_code.strip().upper()
            team = next((t for t in store.teams.values() if t["team_code"] == tcode), None)
        elif req.lifeboat_number:
            team = next(
                (t for t in store.teams.values() if t.get("sailboat_number") == req.lifeboat_number),
                None,
            )
            if not team:
                finalists = [
                    t for t in store.get_teams_serialized()
                    if t["status"] not in ("eliminated", "stranded", "disqualified")
                ]
                idx = req.lifeboat_number - 1
                if 0 <= idx < len(finalists):
                    team = finalists[idx]
                elif store.event_state.get("testing_mode") and finalists:
                    podium_ids = {s["team_id"] for s in store.podium if s["team_id"]}
                    team = next((f for f in finalists if f["id"] not in podium_ids), finalists[idx % len(finalists)])
        if not team:
            raise HTTPException(status_code=404, detail="Team / Lifeboat not found")

        boat_num = req.lifeboat_number or team.get("sailboat_number")
        for slot in store.podium:
            if slot["team_id"] == team["id"]:
                return {"ok": True, "place": slot["place"], "already_verified": True, "team_name": team["team_name"], "sailboat_number": boat_num}

        slot = next((s for s in store.podium if s["team_id"] is None), None)
        if not slot:
            raise HTTPException(status_code=400, detail="All 3 podium places are already locked!")

        place = slot["place"]
        now_str = format_ist()
        final_key = key_up or "ESP32-VERIFIED"
        slot["team_id"] = team["id"]
        slot["team_name"] = team["team_name"]
        slot["sailboat_number"] = boat_num
        slot["usb_serial"] = req.usb_serial
        slot["level3_key"] = final_key
        slot["verified_at"] = now_str

        auto_finale = all(s["team_id"] is not None for s in store.podium)
        if auto_finale:
            store.event_state["battleworld_override"] = True
            store.event_state["round_status"] = "finale"

    enqueue_db_sync(
        lambda conn: (
            conn.execute(
                "UPDATE podium SET team_id = %s, team_name = %s, sailboat_number = %s, usb_serial = %s, level3_key = %s, verified_at = %s WHERE place = %s",
                (team["id"], team["team_name"], boat_num, req.usb_serial, final_key, now_str, place),
            ),
            conn.execute("UPDATE event_state SET battleworld_override = 1, round_status = 'finale' WHERE id = 1")
            if auto_finale
            else None,
        )
    )
    await broadcast_full_state()
    return {"ok": True, "place": place, "team_name": team["team_name"], "sailboat_number": boat_num, "verified_at": now_str}


@app.post("/api/projector/draft-next")
async def projector_draft_next():
    now = time.time()
    next_phase = None
    av_names = []
    with _lock:
        phase = store.event_state.get("draft_phase")
        if phase == "doom":
            store.event_state["draft_phase"] = "avengers"
            store.event_state["draft_avengers_revealed"] = True
            next_phase = "avengers"
            av_names = [
                t["team_name"]
                for t in store.teams.values()
                if t["faction"] == "avengers" and t["status"] != "disqualified"
            ]
        elif phase == "avengers":
            store.event_state["draft_phase"] = None
            store.event_state["round_status"] = "running"
            store.event_state["timer_updated_at"] = now
            next_phase = "done"
            for t in store.teams.values():
                if t["status"] in ("active", "mvp_tether", "mvp_rescued"):
                    t["task_started_at"] = now

    if next_phase == "avengers":
        enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET draft_avengers_revealed = 1 WHERE id = 1"))
        await manager.broadcast_projector(
            {
                "type": "R2_DRAFT_PHASE",
                "phase": "avengers",
                "voice": "/static/media/stark_draft_voice.mpeg",
                "teams": av_names,
            }
        )
        await broadcast_full_state()
    elif next_phase == "done":
        enqueue_db_sync(
            lambda conn: (
                conn.execute("UPDATE event_state SET round_status = 'running', timer_updated_at = %s WHERE id = 1", (now,)),
                conn.execute("UPDATE teams SET task_started_at = %s WHERE status IN ('active', 'mvp_tether', 'mvp_rescued')", (now,)),
            )
        )
        await manager.broadcast_projector({"type": "CLEAR_CUTSCENE"})
        await broadcast_full_state()
    return {"ok": True, "next_phase": next_phase}


@app.post("/api/admin/return-to-board")
@app.post("/api/projector/cutscene-done")
async def cutscene_done_or_return():
    now = time.time()
    was_cutscene = False
    was_elim = False
    mvp_updates = []
    with _lock:
        store.event_state["draft_phase"] = None
        if store.event_state.get("r2_elim_phase"):
            was_elim = True
            store.event_state["r2_elim_phase"] = None
            store.event_state["round_status"] = "ended"
            for tid in store.event_state.get("r2_mvp_ids") or []:
                if tid in store.teams and store.teams[tid]["status"] == "eliminated":
                    store.teams[tid]["status"] = "mvp_rescued"
                    mvp_updates.append(("mvp_rescued", tid))
        elif store.event_state.get("r3_end_active"):
            was_elim = True
            store.event_state["r3_end_active"] = False
            store.event_state["round_status"] = "ended"
        elif store.event_state["round_status"] == "cutscene":
            was_cutscene = True
            store.event_state["round_status"] = "running"
            store.event_state["timer_updated_at"] = now
            for t in store.teams.values():
                if t["status"] in ("active", "mvp_tether", "mvp_rescued"):
                    t["task_started_at"] = now
    if was_elim:
        enqueue_db_sync(
            lambda conn: (
                conn.cursor().executemany("UPDATE teams SET status = %s WHERE id = %s", mvp_updates) if mvp_updates else None,
                conn.execute("UPDATE event_state SET round_status = 'ended' WHERE id = 1"),
            )
        )
    elif was_cutscene:
        enqueue_db_sync(
            lambda conn: (
                conn.execute("UPDATE event_state SET round_status = 'running', timer_updated_at = %s WHERE id = 1", (now,)),
                conn.execute("UPDATE teams SET task_started_at = %s WHERE status IN ('active', 'mvp_tether', 'mvp_rescued')", (now,)),
            )
        )
    await manager.broadcast_projector({"type": "CLEAR_CUTSCENE"})
    await broadcast_full_state()
    return {"ok": True, "unlocked_tasks": was_cutscene}


@app.post("/api/admin/battleworld-override")
async def admin_battleworld_override(_: bool = Depends(require_admin)):
    with _lock:
        store.event_state["battleworld_override"] = True
        store.event_state["round_status"] = "finale"
    enqueue_db_sync(lambda conn: conn.execute("UPDATE event_state SET battleworld_override = 1, round_status = 'finale' WHERE id = 1"))
    await manager.broadcast_all({"type": "FINAL_HIJACK"})
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/reset-event")
async def admin_reset_event(_: bool = Depends(require_admin)):
    with _lock:
        store.event_state.update(
            {
                "booted": False,
                "current_round": 0,
                "round_status": "standby",
                "timer_remaining": 2100,
                "draft_doom_revealed": False,
                "draft_avengers_revealed": False,
                "surge_active": False,
                "surge_winner": None,
                "elimination_outcome": None,
                "civil_war_active": False,
                "battleworld_override": False,
            }
        )
        for t in store.teams.values():
            t.update(
                {
                    "faction": "unassigned",
                    "status": "active",
                    "score_r1": 0,
                    "score_r2": 0,
                    "score_r3": 0,
                    "score_comp": 0,
                    "r4_level": 0,
                    "tracer_unlocked": False,
                    "sailboat_number": None,
                    "current_task_id": "",
                    "task_started_at": 0.0,
                    "last_solve_at": 0.0,
                }
            )
        store.submissions.clear()
        store.wrong_attempts.clear()
        for p in store.podium:
            p.update({"team_id": None, "team_name": None, "sailboat_number": None, "usb_serial": None, "level3_key": None, "verified_at": None})

    enqueue_db_sync(
        lambda conn: (
            conn.execute(
                """
                UPDATE event_state SET
                    booted = 0, current_round = 0, round_status = 'standby',
                    timer_remaining = 2100, draft_doom_revealed = 0, draft_avengers_revealed = 0,
                    surge_active = 0, surge_winner = NULL, elimination_outcome = NULL,
                    civil_war_active = 0, battleworld_override = 0
                WHERE id = 1
                """
            ),
            conn.execute(
                """
                UPDATE teams SET
                    faction = 'unassigned', status = 'active',
                    score_r1 = 0, score_r2 = 0, score_r3 = 0, score_comp = 0,
                    r4_level = 0, tracer_unlocked = 0, sailboat_number = NULL, current_task_id = '', task_started_at = 0, last_solve_at = 0
                """
            ),
            conn.execute("DELETE FROM submissions"),
            conn.execute("DELETE FROM wrong_attempts"),
            conn.execute("DELETE FROM compensation_logs"),
            conn.execute("UPDATE podium SET team_id = NULL, team_name = NULL, sailboat_number = NULL, usb_serial = NULL, level3_key = NULL, verified_at = NULL"),
        )
    )
    await broadcast_full_state()
    return {"ok": True}


@app.post("/api/admin/wipe-db")
async def admin_wipe_db(_: bool = Depends(require_admin)):
    with _lock:
        store.teams.clear()
        store.submissions.clear()
        store.wrong_attempts.clear()
        store.next_team_id = 1
        for p in store.podium:
            p.update({"team_id": None, "team_name": None, "sailboat_number": None, "usb_serial": None, "level3_key": None, "verified_at": None})
        store.event_state.update(
            {
                "booted": False,
                "current_round": 0,
                "round_status": "standby",
                "timer_remaining": 2100,
                "draft_doom_revealed": False,
                "draft_avengers_revealed": False,
                "surge_active": False,
                "surge_winner": None,
                "elimination_outcome": None,
                "civil_war_active": False,
                "battleworld_override": False,
                "excluded_systems": [],
            }
        )

    enqueue_db_sync(
        lambda conn: (
            conn.execute("TRUNCATE TABLE submissions, compensation_logs, wrong_attempts, teams RESTART IDENTITY CASCADE"),
            conn.execute("UPDATE podium SET team_id = NULL, team_name = NULL, sailboat_number = NULL, usb_serial = NULL, level3_key = NULL, verified_at = NULL"),
            conn.execute(
                """
                UPDATE event_state SET
                    booted = 0, current_round = 0, round_status = 'standby',
                    timer_remaining = 2100, draft_doom_revealed = 0, draft_avengers_revealed = 0,
                    surge_active = 0, surge_winner = NULL, elimination_outcome = NULL,
                    civil_war_active = 0, battleworld_override = 0, excluded_systems = '[]'
                WHERE id = 1
                """
            ),
        )
    )
    await broadcast_full_state()
    return {"ok": True}


# ---------------------------------------------------------------------------
# WebSockets (3 Dedicated Groups + Online Presence)
# ---------------------------------------------------------------------------
@app.websocket("/ws/team/{system_number}")
async def ws_team(websocket: WebSocket, system_number: str):
    sys_key = system_number.zfill(2) if system_number.isdigit() else system_number
    forwarded = websocket.headers.get("x-forwarded-for")
    ip = forwarded.split(",")[0].strip() if forwarded else (websocket.client.host if websocket.client else "")
    if ip.startswith("::ffff:"):
        ip = ip[7:]

    await manager.connect_team(sys_key, websocket, ip=ip)
    matched_init = None
    with _lock:
        for t in store.teams.values():
            if t["system_number"] == sys_key or f"pin-{t['id']}" == sys_key:
                if ip:
                    t["last_ip"] = ip
                matched_init = t["id"]
                break
    if matched_init and ip:
        enqueue_db_sync(lambda conn: conn.execute("UPDATE teams SET last_ip = %s WHERE id = %s", (ip, matched_init)))
    await manager.broadcast_admin({"type": "ONLINE_SYSTEMS", "online_systems": manager.get_online_systems()})
    try:
        state = store.get_event_state()
        teams = store.get_teams_serialized()
        podium = store.get_podium()
        r2_meta = compute_r2_mvp_tethers(teams)
        matched = next(
            (t for t in teams if t["system_number"] == sys_key or f"pin-{t['id']}" == sys_key),
            None,
        )
        await websocket.send_json(
            {
                "type": "TEAM_STATE",
                "event_state": state,
                "team": matched,
                "podium": podium,
                "r2_meta": r2_meta,
            }
        )
        while True:
            raw = await websocket.receive_text()
            manager.record_pong(sys_key)
            if raw == "PING":
                await websocket.send_text("PONG")
            elif raw.startswith("{"):
                try:
                    data = json.loads(raw)
                    if data.get("type") == "TIME_SYNC":
                        now_ts = time.time()
                        await websocket.send_json(
                            {"type": "TIME_SYNC_RES", "t0": data.get("t0"), "server_now": now_ts, "server_ist": format_ist(now_ts)}
                        )
                except Exception:
                    pass
    except WebSocketDisconnect:
        manager.disconnect_team(sys_key, websocket)
        await manager.broadcast_admin({"type": "ONLINE_SYSTEMS", "online_systems": manager.get_online_systems()})
    except Exception:
        manager.disconnect_team(sys_key, websocket)
        await manager.broadcast_admin({"type": "ONLINE_SYSTEMS", "online_systems": manager.get_online_systems()})


@app.websocket("/ws/projector")
async def ws_projector(websocket: WebSocket):
    await manager.connect_projector(websocket)
    try:
        teams = store.get_teams_serialized()
        await websocket.send_json(
            {
                "type": "FULL_STATE",
                "event_state": store.get_event_state(),
                "teams": teams,
                "podium": store.get_podium(),
                "r2_meta": compute_r2_mvp_tethers(teams),
            }
        )
        while True:
            raw = await websocket.receive_text()
            if raw.startswith("{"):
                try:
                    data = json.loads(raw)
                    if data.get("type") == "TIME_SYNC":
                        now_ts = time.time()
                        await websocket.send_json(
                            {"type": "TIME_SYNC_RES", "t0": data.get("t0"), "server_now": now_ts, "server_ist": format_ist(now_ts)}
                        )
                except Exception:
                    pass
    except WebSocketDisconnect:
        manager.disconnect_projector(websocket)
    except Exception:
        manager.disconnect_projector(websocket)


@app.websocket("/ws/admin")
async def ws_admin(websocket: WebSocket):
    token = websocket.cookies.get("admin_token") or websocket.query_params.get("token")
    if not verify_admin_token(token):
        await websocket.close(code=4001)
        return
    await manager.connect_admin(websocket)
    try:
        teams = store.get_teams_serialized()
        await websocket.send_json(
            {
                "type": "FULL_STATE",
                "event_state": store.get_event_state(),
                "teams": teams,
                "podium": store.get_podium(),
                "r2_meta": compute_r2_mvp_tethers(teams),
                "online_systems": manager.get_online_systems(),
            }
        )
        while True:
            raw = await websocket.receive_text()
            if raw.startswith("{"):
                try:
                    data = json.loads(raw)
                    if data.get("type") == "TIME_SYNC":
                        now_ts = time.time()
                        await websocket.send_json(
                            {"type": "TIME_SYNC_RES", "t0": data.get("t0"), "server_now": now_ts, "server_ist": format_ist(now_ts)}
                        )
                except Exception:
                    pass
    except WebSocketDisconnect:
        manager.disconnect_admin(websocket)
    except Exception:
        manager.disconnect_admin(websocket)


# ---------------------------------------------------------------------------
# Frontend SPA Serving (for single-origin Lab LAN hosting)
# ---------------------------------------------------------------------------
if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")), name="frontend-assets")


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path.startswith("ws/") or full_path.startswith("static/"):
        raise HTTPException(status_code=404, detail="Not found")
    index_file = FRONTEND_DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(
            str(index_file),
            headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
        )
    return HTMLResponse(
        "<h2>Battleworld Protocol Backend Running</h2><p>Build the React frontend (`cd frontend && npm run build`) to serve the UI here.</p>"
    )
