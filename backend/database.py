import json
import queue
import random
import string
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from config import DATABASE_URL

_pool: Optional[ConnectionPool] = None
_lock = threading.RLock()
_sync_queue: "queue.Queue[Optional[Callable[[psycopg.Connection], None]]]" = queue.Queue()
_sync_worker_started = False
_pending_sync_count = 0


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            DATABASE_URL,
            min_size=2,
            max_size=6,
            kwargs={"row_factory": dict_row},
            open=True,
        )
    return _pool


def _sync_worker():
    global _pending_sync_count
    while True:
        job = _sync_queue.get()
        if job is None:
            _sync_queue.task_done()
            break
        try:
            with get_pool().connection() as conn:
                job(conn)
                conn.commit()
        except Exception as exc:
            print(f"[Supabase Sync Error] {exc}")
        finally:
            with _lock:
                _pending_sync_count = max(0, _pending_sync_count - 1)
            _sync_queue.task_done()


def start_sync_worker():
    global _sync_worker_started
    if not _sync_worker_started:
        t = threading.Thread(target=_sync_worker, daemon=True, name="supabase-sync-worker")
        t.start()
        _sync_worker_started = True


def enqueue_db_sync(fn: Callable[[psycopg.Connection], None]):
    global _pending_sync_count
    start_sync_worker()
    with _lock:
        _pending_sync_count += 1
    _sync_queue.put(fn)


def flush_and_close_pool():
    global _pool, _sync_worker_started
    if _sync_worker_started:
        _sync_queue.join()
        _sync_queue.put(None)
        _sync_queue.join()
        _sync_worker_started = False
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def db_session():
    with get_pool().connection() as conn:
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise


SEED_TASKS = [
    {
        "id": "1.1",
        "round_num": 1,
        "track": "all",
        "title": "Phishing Email Decode",
        "filename": "intercepted_memo.eml",
        "description": "Open the raw email dispatch in a text editor and decode the hidden Base64 string in the email header/body to extract the breach flag.",
        "tools": ["CyberChef", "Text Editor"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{STARK_PERIMETER_BREACH_01}",
        "points": 100,
        "archive_name": "SHIELD_Breach_01.zip",
    },
    {
        "id": "1.2",
        "round_num": 1,
        "track": "all",
        "title": "Corrupted Drone Photo",
        "filename": "recon_drone_04.jpg",
        "description": "Fix the zeroed-out first 4 magic bytes (FF D8 FF E0) in a hex editor, open the restored image, and read the EXIF GPS comment.",
        "tools": ["HxD / hexed.it", "ExifTool"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{13.0827N_80.2707E}",
        "points": 100,
        "archive_name": "SHIELD_Breach_01.zip",
    },
    {
        "id": "1.3",
        "round_num": 1,
        "track": "all",
        "title": "Packet Capture Triage",
        "filename": "perimeter_traffic.pcap",
        "description": "Filter HTTP/DNS traffic in Wireshark and follow the TCP stream to find the C2 IP address and exfiltrated filename.",
        "tools": ["Wireshark"],
        "flag_format": "FLAG{IP_filename}",
        "answer": "FLAG{10.44.19.88_doombot_blueprint.pdf}",
        "points": 100,
        "archive_name": "SHIELD_Breach_01.zip",
    },
    {
        "id": "1.4",
        "round_num": 1,
        "track": "all",
        "title": "Login Log Audit",
        "filename": "stark_auth.log",
        "description": "Find the exact UTC timestamp of the successful unauthorized login immediately following a brute-force burst.",
        "tools": ["grep / PowerShell", "Log Viewer"],
        "flag_format": "FLAG{YYYY-MM-DDTHH:MM:SSZ}",
        "answer": "FLAG{2026-12-16T02:14:09Z}",
        "points": 100,
        "archive_name": "SHIELD_Breach_01.zip",
    },
    {
        "id": "2A.1",
        "round_num": 2,
        "track": "avengers",
        "title": "Malicious Download Audit",
        "filename": "browser_history.csv",
        "description": "Locate the malicious download URL timestamp and executable name in the browser history CSV.",
        "tools": ["CSV Viewer", "grep"],
        "flag_format": "FLAG{HH:MM:SS_filename}",
        "answer": "FLAG{09:42:18_latveria-drop.exe}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.2",
        "round_num": 2,
        "track": "avengers",
        "title": "Rogue USB Extraction",
        "filename": "usb_events.txt",
        "description": "Read the pre-filtered system log to extract the unauthorized USB drive's Serial ID.",
        "tools": ["Text Editor", "grep"],
        "flag_format": "FLAG{USB-SN-...}",
        "answer": "FLAG{USB-SN-8841-VVD}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.3",
        "round_num": 2,
        "track": "avengers",
        "title": "Trash Dump Recovery",
        "filename": "Deleted_Files_Dump/",
        "description": "Inspect the recovered Trash dump and decode the ROT13 + Base64 note.",
        "tools": ["CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{AEGIS_SHIELD_OVERRIDE_77}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.4",
        "round_num": 2,
        "track": "avengers",
        "title": "Startup Script Kill-Switch",
        "filename": "startup_config.bat",
        "description": "Inspect the startup script to extract the rogue C2 IP and kill-switch token.",
        "tools": ["Text Editor"],
        "flag_format": "FLAG{KILLSWITCH_...}",
        "answer": "FLAG{KILLSWITCH_172.16.99.4}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2D.1",
        "round_num": 2,
        "track": "doom",
        "title": "Sensor Gap Exploitation",
        "filename": "door_access.log",
        "description": "Spot the 4-minute sensor gap in the badge log and submit the last badge ID seen before the gap.",
        "tools": ["Log Viewer", "grep"],
        "flag_format": "FLAG{BADGE_...}",
        "answer": "FLAG{BADGE_RICHARDS_042}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2D.2",
        "round_num": 2,
        "track": "doom",
        "title": "MD5 Hash Cracking",
        "filename": "leaked_hashes.txt + latveria_wordlist.txt",
        "description": "Crack the 3 unsalted MD5 hashes using the provided Latverian wordlist and submit the final combined flag.",
        "tools": ["Python / Hashcat", "CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{victorious_latveria_2026}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2D.3",
        "round_num": 2,
        "track": "doom",
        "title": "Orbital Ping Telemetry",
        "filename": "orbital_ping.txt",
        "description": "Decode the Morse code transmission and apply a Caesar shift (+3) to recover the sector coordinates.",
        "tools": ["CyberChef"],
        "flag_format": "FLAG{SECTOR_...}",
        "answer": "FLAG{SECTOR_OMEGA_409}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2D.4",
        "round_num": 2,
        "track": "doom",
        "title": "Relay Handshake PIN",
        "filename": "relay_handshake.json",
        "description": "Sum the two session IDs (4821 + 3654) in the JSON packet to compute the 4-digit handshake PIN.",
        "tools": ["Text Editor", "Calculator"],
        "flag_format": "FLAG{NNNN}",
        "answer": "FLAG{8475}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2S.1",
        "round_num": 2,
        "track": "surge",
        "title": "Incursion Surge Binary Burst",
        "filename": "01000100 01001111 01001111 01001101",
        "description": "Convert the 32-bit binary burst on the projector to ASCII and wrap it in FLAG{...}. First faction to solve wins +200 Lifeboat Points for every member!",
        "tools": ["CyberChef", "Binary-to-ASCII"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{DOOM}",
        "points": 200,
        "archive_name": "SURGE_LIVE",
    },
    {
        "id": "3.1",
        "round_num": 3,
        "track": "all",
        "title": "Alibi & Log Correlation",
        "filename": "sabotage_auth.log, campus_badges.csv, team_comms.json",
        "description": "Cross-check the sabotage timestamp (02:14:33 UTC) against physical badge swipes to clear the framed hero and identify the true traitor's workstation ID.",
        "tools": ["grep", "CSV Viewer", "JSON Viewer"],
        "flag_format": "FLAG{NODE-...}",
        "answer": "FLAG{NODE-07_ZEMO_PROXY}",
        "points": 200,
        "archive_name": "Lifeboat_Sabotage_Case.zip",
    },
    {
        "id": "3.2",
        "round_num": 3,
        "track": "all",
        "title": "USB Disk Image Carving",
        "filename": "saboteur_drive.img",
        "description": "Carve the deleted manifest_deleted.txt file from the raw disk image and read the 2-digit numeric XOR key in its header/metadata.",
        "tools": ["Autopsy / FTK Imager / strings", "HxD"],
        "flag_format": "FLAG{KEY_NN_CARVED}",
        "answer": "FLAG{KEY_42_CARVED}",
        "points": 200,
        "archive_name": "Lifeboat_Sabotage_Case.zip",
    },
    {
        "id": "3.3",
        "round_num": 3,
        "track": "all",
        "title": "Traitor's Cipher Decryption",
        "filename": "manifest_deleted.txt",
        "description": "Base64-decode the carved payload and apply single-byte XOR with decimal 42 (0x2A).",
        "tools": ["CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{LIFEBOAT_ANCHOR_UNLOCKED}",
        "points": 200,
        "archive_name": "Lifeboat_Sabotage_Case.zip",
    },
    {
        "id": "4.1",
        "round_num": 4,
        "track": "r4",
        "title": "Level 1: Spectral Audio & Landmark",
        "filename": "intercepted_burst.wav + sector_clues.zip",
        "description": "Read the 6-character code (VON999) drawn in the audio spectrogram to unzip sector_clues.zip and submit the Sector Code.",
        "tools": ["Audacity / Sonic Visualiser"],
        "flag_format": "SECTOR-XX",
        "answer": "SECTOR-4B",
        "points": 0,
        "archive_name": "Round4_Relic_Pack.zip",
    },
    {
        "id": "4.2",
        "round_num": 4,
        "track": "r4",
        "title": "Level 2: Firmware Binary Inspection",
        "filename": "doom_beacon.bin",
        "description": "Inspect strings in doom_beacon.bin to extract the physical USB's BLE Device Name and 128-bit Service UUID (format: DEVICE_NAME|UUID).",
        "tools": ["strings", "HxD"],
        "flag_format": "LATVERIA-RELIC-01|7a9c4100-...",
        "answer": "LATVERIA-RELIC-01|7a9c4100-d00m-4b2e-9f11-88201944001a",
        "points": 0,
        "archive_name": "Round4_Relic_Pack.zip",
    },
    {
        "id": "4.3",
        "round_num": 4,
        "track": "r4",
        "title": "Level 3: Leftover Source Code",
        "filename": "relic_leftover.py",
        "description": "Trace the 20-line validation script (digits[0] == digits[3] and sum(digits) == 26) to derive the Hidden Key.",
        "tools": ["Python", "Text Editor"],
        "flag_format": "DOOM-NNNN",
        "answer": "DOOM-4994",
        "points": 0,
        "archive_name": "Round4_Relic_Pack.zip",
    },
]


class MemoryStore:
    """Authoritative in-memory state store (<1ms ops) backed asynchronously by Supabase PostgreSQL."""

    def __init__(self):
        self.event_state: Dict[str, Any] = {
            "booted": False,
            "current_round": 0,
            "round_status": "standby",
            "timer_remaining": 2100,
            "round_duration": 2100,
            "timer_updated_at": time.time(),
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
            "tracker_base_url": "https://doom-tracer.local",
            "excluded_systems": [],
        }
        self.teams: Dict[int, Dict[str, Any]] = {}
        self.next_team_id: int = 1
        self.tasks: Dict[str, Dict[str, Any]] = {t["id"]: dict(t) for t in SEED_TASKS}
        self.submissions: Dict[tuple[int, str], Dict[str, Any]] = {}
        self.wrong_attempts: Dict[tuple[int, str], int] = {}
        self.podium: List[Dict[str, Any]] = [
            {"place": p, "team_id": None, "team_name": None, "usb_serial": None, "level3_key": None, "verified_at": None}
            for p in (1, 2, 3)
        ]

    def load_from_db(self, conn: psycopg.Connection):
        with _lock:
            row = conn.execute("SELECT * FROM event_state WHERE id = 1").fetchone()
            if row:
                self.event_state = {
                    "booted": bool(row["booted"]),
                    "current_round": row["current_round"],
                    "round_status": row["round_status"],
                    "timer_remaining": int(row["timer_remaining"]),
                    "round_duration": int(row.get("round_duration") or 2100),
                    "timer_updated_at": float(row["timer_updated_at"]),
                    "draft_doom_revealed": bool(row["draft_doom_revealed"]),
                    "draft_avengers_revealed": bool(row["draft_avengers_revealed"]),
                    "surge_active": bool(row["surge_active"]),
                    "surge_winner": row["surge_winner"],
                    "elimination_outcome": row["elimination_outcome"],
                    "civil_war_active": bool(row["civil_war_active"]),
                    "battleworld_override": bool(row["battleworld_override"]),
                    "tracker_base_url": row["tracker_base_url"],
                    "excluded_systems": json.loads(row["excluded_systems"] or "[]"),
                }

            self.teams.clear()
            max_id = 0
            for r in conn.execute("SELECT * FROM teams ORDER BY id ASC").fetchall():
                max_id = max(max_id, r["id"])
                self.teams[r["id"]] = {
                    "id": r["id"],
                    "team_code": r["team_code"],
                    "team_name": r["team_name"],
                    "member_1": r["member_1"],
                    "member_2": r["member_2"],
                    "pin": r["pin"],
                    "system_number": r["system_number"],
                    "last_ip": r["last_ip"],
                    "faction": r["faction"],
                    "status": r["status"],
                    "score_r1": r["score_r1"],
                    "score_r2": r["score_r2"],
                    "score_r3": r["score_r3"],
                    "score_comp": r["score_comp"],
                    "r4_level": r["r4_level"],
                    "tracer_unlocked": bool(r["tracer_unlocked"]),
                    "activation_passcode": r["activation_passcode"],
                    "current_task_id": r["current_task_id"],
                    "task_started_at": float(r["task_started_at"] or 0),
                    "last_solve_at": float(r["last_solve_at"] or 0),
                }
            self.next_team_id = max_id + 1

            self.submissions.clear()
            for s in conn.execute("SELECT * FROM submissions").fetchall():
                self.submissions[(s["team_id"], s["task_id"])] = dict(s)

            self.wrong_attempts.clear()
            for w in conn.execute("SELECT * FROM wrong_attempts").fetchall():
                self.wrong_attempts[(w["team_id"], w["task_id"])] = int(w["attempts"])

            p_rows = conn.execute("SELECT * FROM podium ORDER BY place ASC").fetchall()
            if p_rows:
                self.podium = [
                    {
                        "place": r["place"],
                        "team_id": r["team_id"],
                        "team_name": r["team_name"],
                        "usb_serial": r["usb_serial"],
                        "level3_key": r["level3_key"],
                        "verified_at": r["verified_at"],
                    }
                    for r in p_rows
                ]

    def effective_timer(self) -> int:
        rem = int(self.event_state["timer_remaining"])
        if self.event_state["round_status"] == "running":
            elapsed = int(time.time() - float(self.event_state["timer_updated_at"]))
            return max(0, rem - max(0, elapsed))
        return rem

    def get_event_state(self) -> Dict[str, Any]:
        with _lock:
            st = dict(self.event_state)
            now = time.time()
            st["server_now"] = now
            st["timer_remaining"] = self.effective_timer()
            st["timer_end_at"] = (
                float(self.event_state["timer_updated_at"]) + int(self.event_state["timer_remaining"])
                if self.event_state["round_status"] == "running"
                else now + st["timer_remaining"]
            )
            st["sync_pending"] = _pending_sync_count
            return st

    def get_teams_serialized(self) -> List[Dict[str, Any]]:
        with _lock:
            solved_map: Dict[int, List[str]] = {}
            for tid, task_id in self.submissions.keys():
                solved_map.setdefault(tid, []).append(task_id)

            now = time.time()
            out = []
            for r in self.teams.values():
                total = r["score_r1"] + r["score_r2"] + r["score_r3"] + r["score_comp"]
                stuck_seconds = 0
                if r["task_started_at"] and r["status"] in ("active", "mvp_tether", "mvp_rescued"):
                    stuck_seconds = int(max(0, now - float(r["task_started_at"])))
                out.append(
                    {
                        **r,
                        "total_score": total,
                        "stuck_seconds": stuck_seconds,
                        "solved_tasks": solved_map.get(r["id"], []),
                    }
                )
            out.sort(key=lambda x: (-x["total_score"], x["last_solve_at"], x["id"]))
            return out

    def get_podium(self) -> List[Dict[str, Any]]:
        with _lock:
            return [dict(p) for p in self.podium]

    def generate_pin(self) -> str:
        used = {t["pin"] for t in self.teams.values()}
        while True:
            pin = "".join(random.choices(string.digits, k=4))
            if pin not in used:
                return pin

    def generate_team_code(self) -> str:
        used = {t["team_code"] for t in self.teams.values()}
        idx = len(self.teams) + 1
        while f"TEAM-{idx:02d}" in used:
            idx += 1
        return f"TEAM-{idx:02d}"

    def generate_passcode(self) -> str:
        d = "".join(random.choices(string.digits, k=3))
        c = "".join(random.choices(string.digits, k=2)) + random.choice(string.ascii_uppercase)
        return f"{d}-{c}"


store = MemoryStore()


def init_db():
    ddl_statements = [
        """
        CREATE TABLE IF NOT EXISTS event_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            booted INTEGER NOT NULL DEFAULT 0,
            current_round INTEGER NOT NULL DEFAULT 0,
            round_status TEXT NOT NULL DEFAULT 'standby',
            timer_remaining INTEGER NOT NULL DEFAULT 2100,
            timer_updated_at DOUBLE PRECISION NOT NULL DEFAULT 0,
            draft_doom_revealed INTEGER NOT NULL DEFAULT 0,
            draft_avengers_revealed INTEGER NOT NULL DEFAULT 0,
            surge_active INTEGER NOT NULL DEFAULT 0,
            surge_winner TEXT DEFAULT NULL,
            elimination_outcome TEXT DEFAULT NULL,
            civil_war_active INTEGER NOT NULL DEFAULT 0,
            battleworld_override INTEGER NOT NULL DEFAULT 0,
            tracker_base_url TEXT NOT NULL DEFAULT 'https://doom-tracer.local',
            excluded_systems TEXT NOT NULL DEFAULT '[]'
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS teams (
            id SERIAL PRIMARY KEY,
            team_code TEXT UNIQUE NOT NULL,
            team_name TEXT NOT NULL,
            member_1 TEXT NOT NULL,
            member_2 TEXT NOT NULL DEFAULT '',
            pin TEXT UNIQUE NOT NULL,
            system_number TEXT UNIQUE DEFAULT NULL,
            last_ip TEXT NOT NULL DEFAULT '',
            faction TEXT NOT NULL DEFAULT 'unassigned',
            status TEXT NOT NULL DEFAULT 'active',
            score_r1 INTEGER NOT NULL DEFAULT 0,
            score_r2 INTEGER NOT NULL DEFAULT 0,
            score_r3 INTEGER NOT NULL DEFAULT 0,
            score_comp INTEGER NOT NULL DEFAULT 0,
            r4_level INTEGER NOT NULL DEFAULT 0,
            tracer_unlocked INTEGER NOT NULL DEFAULT 0,
            activation_passcode TEXT NOT NULL DEFAULT '',
            current_task_id TEXT NOT NULL DEFAULT '',
            task_started_at DOUBLE PRECISION NOT NULL DEFAULT 0,
            last_solve_at DOUBLE PRECISION NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            round_num INTEGER NOT NULL,
            track TEXT NOT NULL,
            title TEXT NOT NULL,
            filename TEXT NOT NULL,
            description TEXT NOT NULL,
            tools TEXT NOT NULL,
            flag_format TEXT NOT NULL,
            answer TEXT NOT NULL,
            points INTEGER NOT NULL,
            archive_name TEXT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS submissions (
            id SERIAL PRIMARY KEY,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            submitted_flag TEXT NOT NULL,
            points_awarded INTEGER NOT NULL,
            speed_bonus INTEGER NOT NULL DEFAULT 0,
            submitted_at DOUBLE PRECISION NOT NULL,
            UNIQUE(team_id, task_id)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS compensation_logs (
            id SERIAL PRIMARY KEY,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            delta INTEGER NOT NULL,
            reason TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS podium (
            place INTEGER PRIMARY KEY CHECK (place IN (1, 2, 3)),
            team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
            team_name TEXT DEFAULT NULL,
            usb_serial TEXT DEFAULT NULL,
            level3_key TEXT DEFAULT NULL,
            verified_at TEXT DEFAULT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS wrong_attempts (
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            attempts INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (team_id, task_id)
        )
        """,
    ]

    with db_session() as conn:
        for stmt in ddl_statements:
            conn.execute(stmt)

        if not conn.execute("SELECT id FROM event_state WHERE id = 1").fetchone():
            conn.execute("INSERT INTO event_state (id, timer_updated_at) VALUES (1, %s)", (time.time(),))

        for place in (1, 2, 3):
            conn.execute("INSERT INTO podium (place) VALUES (%s) ON CONFLICT (place) DO NOTHING", (place,))

        task_rows = [{**t, "tools": json.dumps(t["tools"])} for t in SEED_TASKS]
        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO tasks (id, round_num, track, title, filename, description, tools, flag_format, answer, points, archive_name)
                VALUES (%(id)s, %(round_num)s, %(track)s, %(title)s, %(filename)s, %(description)s, %(tools)s, %(flag_format)s, %(answer)s, %(points)s, %(archive_name)s)
                ON CONFLICT(id) DO UPDATE SET
                    round_num = excluded.round_num,
                    track = excluded.track,
                    title = excluded.title,
                    filename = excluded.filename,
                    description = excluded.description,
                    tools = excluded.tools,
                    flag_format = excluded.flag_format,
                    answer = excluded.answer,
                    points = excluded.points,
                    archive_name = excluded.archive_name
                """,
                task_rows,
            )

        store.load_from_db(conn)
    start_sync_worker()
