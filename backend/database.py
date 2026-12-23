import json
import queue
import random
import string
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

IST = timezone(timedelta(hours=5, minutes=30))


def format_ist(ts_val: Optional[float] = None) -> str:
    dt = datetime.fromtimestamp(ts_val if ts_val is not None else time.time(), tz=IST)
    return dt.strftime("%H:%M:%S IST")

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


SEED_REAL_TEAMS = [
    ("Siblings", "Jasmithaa R", "G Priyanka"),
    ("FF AVENGER'S", "Rithis Waran", "DAYAL"),
    ("The Neighbourhoods", "SRI_RAM_V_T_G", "Water"),
    ("bored", "BALACHANDAR A", "Srushti D"),
    ("CH33SEM4GG1", "Dhaniyashree", "Laasya Priya"),
    ("DOOMSDAY PROTOCOL", "Chitturi Vishal", "Jithesh"),
    ("Kira's Killchain", "Aswin Patchaiappan", "Sai Sabareesh Manikantan"),
    ("HUNTRIX", "S.S.MAHASRI SIVAKUMAR", "R. Anishkaa"),
    ("STARK PROTOCOL", "Kanha Vaamana Parthasarathy Dhandapani", "Senthoor shylesh"),
    ("EUNICE", "ISHIKA RANA", "nitya"),
    ("Double Impact", "PRANEETHA P", "Neha Sai Jadhav"),
    ("Gerzz", "Nishitha", "Ananya"),
    ("Fallen two", "V.JAYADEEP KRISHNA", "Dheeraj"),
    ("Voidfall", "Nandika Yazhini", "Thanishka s"),
    ("Doombreaker", "Mohit V", "Pavan K"),
    ("Lowkey_Ballin", "Fayaz", "Thizl"),
    ("WEB SLINGERS", "Swaroop R S", "M Vishal"),
    ("Dual Threat", "Shamitha D", "Gnapika.Parvathareddy"),
    ("Asarath", "G Sai Lokesh", "Kavin B"),
    ("Rogers", "Rohan Karthik", "Dhadi Trinadh"),
    ("REDBULL GIVES U WINGS", "Varun Palacholla", "HAMSIKA"),
    ("Doomsday Duo", "P Ruthwik", "Tamil Selvan"),
    ("Nyxara", "Kirupa C", "Manasvini"),
    ("DoomsMan", "Navya Sree Bojanapu", "Peri Akshaya Mahalakshmi"),
    ("Odin Force", "Rathan Aditya S", "B P DHARINEESH"),
    ("Blood crackers", "Akshitha", "Anusmita Roy"),
    ("Game changers", "Rajapudi lakshmisanjay", "Ch sai shashank kumar"),
    ("CyberRock", "Samiksha", "Perezhil"),
    ("Sheru bhaiii", "Sandeep Parupoodi", "Ezaz"),
    ("Poker", "Dharshon Gowri", "Saai"),
]

SEED_TEST_TEAMS = [
    ("ALPHA TEST", "Tester 1", "Tester 2"),
    ("OMEGA TEST", "Tester 3", "Tester 4"),
]


def build_team_rows(roster: List[tuple[str, str, str]], prefix: str = "TEAM", fixed_pins: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    used_pins = set(fixed_pins or [])
    rows = []
    for idx, (tname, m1, m2) in enumerate(roster, start=1):
        if fixed_pins and idx - 1 < len(fixed_pins):
            pin = fixed_pins[idx - 1]
        else:
            while True:
                pin = "".join(random.choices(string.digits, k=4))
                if pin not in used_pins:
                    used_pins.add(pin)
                    break
        d = "".join(random.choices(string.digits, k=3))
        c = "".join(random.choices(string.digits, k=2)) + random.choice(string.ascii_uppercase)
        rows.append(
            {
                "id": idx,
                "team_code": f"{prefix}-{idx:02d}",
                "team_name": tname,
                "member_1": m1,
                "member_2": m2,
                "pin": pin,
                "system_number": None,
                "last_ip": "",
                "faction": "unassigned",
                "status": "active",
                "score_r1": 0,
                "score_r2": 0,
                "score_r3": 0,
                "score_comp": 0,
                "r4_level": 0,
                "tracer_unlocked": False,
                "activation_passcode": f"{d}-{c}",
                "sailboat_number": None,
                "current_task_id": "",
                "task_started_at": 0.0,
                "last_solve_at": 0.0,
            }
        )
    return rows


SEED_TASKS = [
    {
        "id": "1.1",
        "round_num": 1,
        "track": "all",
        "title": "The Latverian Phishing Hook",
        "filename": "intercepted_memo.eml",
        "description": "A spoofed maintenance memo sent to an outer-perimeter SHIELD relay carries a hidden payload inside its raw email headers. Submit the recovered key in FLAG{...}.",
        "hint": "Right-click intercepted_memo.eml and choose Open With -> Notepad (or VS Code). Press Ctrl+F and search for X-Latveria-Payload. Take the random-looking letters after it and drop them into CyberChef using Base64 decoding.",
        "tools": ["Text Editor", "CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{STARK_PERIMETER_BREACH_01}",
        "points": 100,
        "archive_name": "Round1_Updated.zip",
    },
    {
        "id": "1.2",
        "round_num": 1,
        "track": "all",
        "title": "Blinded Recon Drone",
        "filename": "recon_drone_04.jpg",
        "description": "A recon drone photograph captured an energy spike just before losing contact. The original image holds embedded location metadata. Submit FLAG{latitude_longitude}.",
        "hint": "Inspect EXIF metadata in the original download.",
        "tools": ["EXIF Viewer"],
        "flag_format": "FLAG{latitude_longitude}",
        "answer": "FLAG{13.0827N_80.2707E}",
        "points": 100,
        "archive_name": "Round1_Updated.zip",
    },
    {
        "id": "1.3",
        "round_num": 1,
        "track": "all",
        "title": "Outbound Beacon Capture",
        "filename": "perimeter_traffic.csv",
        "description": "SHIELD recorded several outbound requests to /exfil before lockdown. Only one POST to that exact path succeeded (HTTP status 200-299). Identify the receiving IP and PDF filename. Submit FLAG{IP_filename.ext}.",
        "hint": "Compare method, path and status on the same row. Look for a successful POST to /exfil.",
        "tools": ["Notepad / Spreadsheet"],
        "flag_format": "FLAG{IP_filename.ext}",
        "answer": "FLAG{10.44.19.88_doombot_blueprint.pdf}",
        "points": 100,
        "archive_name": "Round1_Updated.zip",
    },
    {
        "id": "1.4",
        "round_num": 1,
        "track": "all",
        "title": "Breach Timestamp Audit",
        "filename": "stark_auth.log",
        "description": "Authentication logs from the Stark gateway contain failed SSH attempts followed by one successful unauthorized login. Submit its exact UTC timestamp in FLAG{YYYY-MM-DDTHH:MM:SSZ}.",
        "hint": "Open stark_auth.log in Notepad / VS Code (or run grep \"Accepted\" stark_auth.log in a terminal). Search for Accepted password and check the date and time on that matching line.",
        "tools": ["Text Editor", "grep"],
        "flag_format": "FLAG{YYYY-MM-DDTHH:MM:SSZ}",
        "answer": "FLAG{2026-12-16T02:14:09Z}",
        "points": 100,
        "archive_name": "Round1_Updated.zip",
    },
    {
        "id": "2A.1",
        "round_num": 2,
        "track": "avengers",
        "title": "Tainted Browser Trail",
        "filename": "browser_history.csv",
        "description": "Browser history from an orbital control workstation contains a disguised payload download from an untrusted source. Submit its timestamp and filename as FLAG{HH:MM:SS_file.exe}.",
        "hint": "Open browser_history.csv in Excel, Google Sheets, or Notepad. Use Ctrl+F to search for .exe, find the download from an untrusted website, and note its exact time and filename.",
        "tools": ["CSV Viewer", "Notepad"],
        "flag_format": "FLAG{HH:MM:SS_file.exe}",
        "answer": "FLAG{09:42:18_latveria-drop.exe}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.2",
        "round_num": 2,
        "track": "avengers",
        "title": "Rogue Flash Drive",
        "filename": "usb_events.txt",
        "description": "The relay console USB plug-in log lists routine peripherals alongside one unregistered removable storage device. Submit its hardware serial ID as FLAG{USB-SN-...}.",
        "hint": "Open usb_events.txt in Notepad / VS Code. Press Ctrl+F and search for USB-SN or storage. Check the description so you know it's the flash drive, not a keyboard.",
        "tools": ["Text Editor"],
        "flag_format": "FLAG{USB-SN-...}",
        "answer": "FLAG{USB-SN-8841-VVD}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.3",
        "round_num": 2,
        "track": "avengers",
        "title": "Salvaged Trash Note",
        "filename": "Deleted_Files_Dump/",
        "description": "Six recovered text notes survived from the workstation Recycle Bin. One holds an obfuscated orbital defense reserve passphrase. Submit the recovered code in FLAG{...}.",
        "hint": "Open the text files inside the Deleted_Files_Dump/ folder one by one to find the scrambled passphrase. Paste it into CyberChef and run the ROT13 tool.",
        "tools": ["Text Editor", "CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{AEGIS_SHIELD_OVERRIDE_77}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2A.4",
        "round_num": 2,
        "track": "avengers",
        "title": "Startup Kill-Switch",
        "filename": "startup_config.bat",
        "description": "The orbital server boot script contains a rogue reconnect command appended by Doom's malware. Submit the C2 IP address as FLAG{KILLSWITCH_IP}.",
        "hint": "Right-click startup_config.bat -> Edit (or Open With -> Notepad / VS Code). Look at the very last line of the file for the suspicious IP address Doom's malware added.",
        "tools": ["Text Editor"],
        "flag_format": "FLAG{KILLSWITCH_IP}",
        "answer": "FLAG{KILLSWITCH_172.16.99.4}",
        "points": 150,
        "archive_name": "Avengers_DFIR_Pack.zip",
    },
    {
        "id": "2D.1",
        "round_num": 2,
        "track": "doom",
        "title": "The Sensor Blind Spot",
        "filename": "door_access.log",
        "description": "Access records inside the Baxter orbital vault contain a 4-minute sensor blackout window. Submit the last Badge ID recorded before the blackout as FLAG{BADGE_...}.",
        "hint": "Open door_access.log in Notepad / VS Code and scan the timestamps from top to bottom. Find the jump where 4 minutes are missing with zero log entries in between.",
        "tools": ["Text Editor"],
        "flag_format": "FLAG{BADGE_...}",
        "answer": "FLAG{BADGE_RICHARDS_042}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2D.2",
        "round_num": 2,
        "track": "doom",
        "title": "Misfiled Vault Record",
        "filename": "vault_index.csv + archive_labels.csv",
        "description": "The orbital vault has lost its archive labels. One active record occupies slot 03 in vault_index.csv, and its label lives in archive_labels.csv. Submit the exact label inside FLAG{...}.",
        "hint": "Match the record ID across both files. Beware transposed digits.",
        "tools": ["Notepad / Spreadsheet"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{victorious_latveria_2026}",
        "points": 150,
        "archive_name": "Doom_Recon_Pack.zip",
    },
    {
        "id": "2D.3",
        "round_num": 2,
        "track": "doom",
        "title": "Encrypted Orbital Ping",
        "filename": "orbital_ping.txt",
        "description": "An intercepted low-power satellite burst carries encoded target sector coordinates. Submit the decoded coordinates as FLAG{SECTOR_...}.",
        "hint": "Copy the Morse code from orbital_ping.txt into CyberChef. Chain two operations in order: From Morse Code first, then ROT13 set to -3 (minus 3).",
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
        "title": "Relay Handshake Spoof",
        "filename": "relay_handshake.json",
        "description": "The orbital relay handshake packet holds session metadata and an integrity PIN note inside its JSON structure. Submit the 4-digit handshake PIN inside FLAG{...}.",
        "hint": "Open relay_handshake.json in Notepad / VS Code. Look for the two fields named primary_session_id and backup_session_id, and follow the formula in _comment using a calculator.",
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
        "description": "Stabilizing pulse broadcast on the main projector. First faction to submit the recovered word in FLAG{...} earns +200 Lifeboat Points for every team on their side.",
        "hint": "Each 8-digit group of 0s and 1s is one capital letter! Paste the entire line into CyberChef -> From Binary and wrap the 4-letter word in FLAG{...}.",
        "tools": ["CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{DOOM}",
        "points": 200,
        "archive_name": "SURGE_LIVE",
    },
    {
        "id": "3.1",
        "round_num": 3,
        "track": "all",
        "title": "Clearing the Framed Hero",
        "filename": "sabotage_auth.log, campus_badges.csv, team_comms.json",
        "description": "The Lifeboat thrusters were sabotaged at 02:14:33 UTC and forged logs point at HERO_ROGERS. The archive contains physical badge swipes, team comms, and auth logs. Submit the real saboteur's node and alias as FLAG{NODE-XX_ALIAS}.",
        "hint": "Open all three files side by side. Use campus_badges.csv (and team_comms.json) at 02:14 to prove Rogers had an alibi. Then search sabotage_auth.log for the exact timestamp 02:14:33.",
        "tools": ["Text Editor", "CSV / JSON Viewer"],
        "flag_format": "FLAG{NODE-XX_ALIAS}",
        "answer": "FLAG{NODE-07_ZEMO_PROXY}",
        "points": 200,
        "archive_name": "Round3_Updated.zip",
    },
    {
        "id": "3.2",
        "round_num": 3,
        "track": "all",
        "title": "Carving the Saboteur's Drive",
        "filename": "recovered_disk_fragments/recovery_index.csv",
        "description": "SHIELD recovered eight fragments from the saboteur's drive alongside a recovery index. Reconstruct revision 7 of manifest_deleted.txt from verified parts to read its two-digit decimal key. Submit FLAG{KEY_XX_CARVED}.",
        "hint": "Match the original filename, revision 7 and state verified. Read part numbers in ascending order.",
        "tools": ["Notepad / Spreadsheet"],
        "flag_format": "FLAG{KEY_XX_CARVED}",
        "answer": "FLAG{KEY_42_CARVED}",
        "points": 200,
        "archive_name": "Round3_Updated.zip",
    },
    {
        "id": "3.3",
        "round_num": 3,
        "track": "all",
        "title": "Breaking the Lifeboat Override",
        "filename": "lifeboat_override.txt",
        "description": "A reserve copy of the Lifeboat door override survived with an encoded payload and a reserve key card. Submit the full decoded flag in FLAG{...}.",
        "hint": "Multiply racks by cells per rack, then subtract the offline cells once. Use this number as a decimal key.",
        "tools": ["Notepad", "CyberChef"],
        "flag_format": "FLAG{...}",
        "answer": "FLAG{LIFEBOAT_ANCHOR_UNLOCKED}",
        "points": 200,
        "archive_name": "Round3_Updated.zip",
    },
    {
        "id": "4.1",
        "round_num": 4,
        "track": "r4",
        "title": "Level 1: Spectral Signal Intercept",
        "filename": "intercepted_burst.wav + sector_clues.zip",
        "description": "An audio static burst and a password-protected clue archive contain the hidden campus landmark photo. Submit the Sector Code shown on the landmark (SECTOR-XX).",
        "hint": "Open intercepted_burst.wav in Audacity (or a spectrogram viewer) and switch the view from normal blue waves to Spectrogram. Read the hidden 6-character password to unlock sector_clues.zip.",
        "tools": ["Audacity / Spectrogram Viewer"],
        "flag_format": "SECTOR-XX",
        "answer": "SECTOR-4B",
        "points": 0,
        "archive_name": "Round4.zip",
    },
    {
        "id": "4.2",
        "round_num": 4,
        "track": "r4",
        "title": "Level 2: Firmware Beacon Profile",
        "filename": "doom_beacon.bin",
        "description": "A binary firmware dump captured from Doom's hidden relic holds the beacon's device name and 128-bit service UUID. Submit as DEVICE_NAME|UUID.",
        "hint": "Run strings doom_beacon.bin in a terminal, or open doom_beacon.bin inside Notepad++ / VS Code / HxD. Search for words like LATVERIA, RELIC, or UUID.",
        "tools": ["strings", "HxD / Text Editor"],
        "flag_format": "DEVICE_NAME|UUID",
        "answer": "LATVERIA-RELIC-01|7a9c4100-d00m-4b2e-9f11-88201944001a",
        "points": 0,
        "archive_name": "Round4.zip",
    },
    {
        "id": "4.3",
        "round_num": 4,
        "track": "r4",
        "title": "Level 3: Leftover Microcontroller Code",
        "filename": "relic_leftover.py",
        "description": "A short Python validation snippet recovered from Doom's workstation enforces rules on a 4-digit override PIN. Submit any valid PIN formatted as DOOM-XXXX.",
        "hint": "Open relic_leftover.py. Rule 1: d[0] == d[3] means the 1st and 4th digit must be the same. Rule 2: sum(d) == 26 means all four digits added together must equal 26.",
        "tools": ["Text Editor", "Python"],
        "flag_format": "DOOM-XXXX",
        "answer": "DOOM-4994",
        "points": 0,
        "archive_name": "Round4.zip",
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
            "tracker_base_url": "https://doomtracker123.vercel.app",
            "excluded_systems": [],
            "testing_mode": False,
        }
        self.teams: Dict[int, Dict[str, Any]] = {}
        self.next_team_id: int = 1
        self.tasks: Dict[str, Dict[str, Any]] = {t["id"]: dict(t) for t in SEED_TASKS}
        self.submissions: Dict[tuple[int, str], Dict[str, Any]] = {}
        self.wrong_attempts: Dict[tuple[int, str], int] = {}
        self.podium: List[Dict[str, Any]] = [
            {"place": p, "team_id": None, "team_name": None, "sailboat_number": None, "usb_serial": None, "level3_key": None, "verified_at": None}
            for p in (1, 2, 3)
        ]
        self.sailboats: Dict[int, Dict[str, Any]] = {
            n: {
                "sailboat_number": n,
                "target_lat": None,
                "target_lng": None,
                "ble_device_name": f"LATVERIA-RELIC-0{n}",
                "ble_service_uuid": "7a9c4100-d00m-4b2e-9f11-88201944001a",
            }
            for n in range(1, 6)
        }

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
                    "testing_mode": bool(row.get("testing_mode", 0)),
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
                    "sailboat_number": r.get("sailboat_number"),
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
                        "sailboat_number": r.get("sailboat_number"),
                        "usb_serial": r["usb_serial"],
                        "level3_key": r["level3_key"],
                        "verified_at": r["verified_at"],
                    }
                    for r in p_rows
                ]

            sb_rows = conn.execute("SELECT * FROM sailboat_targets ORDER BY sailboat_number ASC").fetchall()
            for r in sb_rows:
                lat_val = float(r["target_lat"]) if r["target_lat"] is not None else None
                lng_val = float(r["target_lng"]) if r["target_lng"] is not None else None
                self.sailboats[int(r["sailboat_number"])] = {
                    "sailboat_number": int(r["sailboat_number"]),
                    "target_lat": lat_val,
                    "target_lng": lng_val,
                    "ble_device_name": r["ble_device_name"],
                    "ble_service_uuid": r["ble_service_uuid"],
                }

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
            st["server_ist"] = format_ist(now)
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
            solve_ts_map: Dict[int, Dict[str, str]] = {}
            for (tid, task_id), sub in self.submissions.items():
                solved_map.setdefault(tid, []).append(task_id)
                ts_val = float(sub.get("submitted_at") or 0)
                if ts_val:
                    solve_ts_map.setdefault(tid, {})[task_id] = format_ist(ts_val)

            now = time.time()
            cur_round = int(self.event_state.get("current_round") or 0)
            out = []
            for r in self.teams.values():
                r1 = int(r["score_r1"] or 0)
                r2 = int(r["score_r2"] or 0)
                r3 = int(r["score_r3"] or 0)
                comp = int(r["score_comp"] or 0)
                total = r1 + r2 + r3 + comp
                round_score = r1 if cur_round == 1 else r2 if cur_round == 2 else r3 if cur_round == 3 else 0
                stuck_seconds = 0
                if r["task_started_at"] and r["status"] in ("active", "mvp_tether", "mvp_rescued"):
                    stuck_seconds = int(max(0, now - float(r["task_started_at"])))
                out.append(
                    {
                        **r,
                        "score_r1": r1,
                        "score_r2": r2,
                        "score_r3": r3,
                        "score_comp": comp,
                        "round_score": round_score,
                        "total_score": total,
                        "stuck_seconds": stuck_seconds,
                        "solved_tasks": solved_map.get(r["id"], []),
                        "solve_timestamps": solve_ts_map.get(r["id"], {}),
                    }
                )
            if cur_round == 2:
                out.sort(key=lambda x: (-x["score_r2"], -x["total_score"], x["last_solve_at"], x["id"]))
            else:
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
            tracker_base_url TEXT NOT NULL DEFAULT 'https://doomtracker123.vercel.app',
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
            sailboat_number INTEGER DEFAULT NULL,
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
            archive_name TEXT NOT NULL,
            hint TEXT NOT NULL DEFAULT ''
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
            sailboat_number INTEGER DEFAULT NULL,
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
        """
        CREATE TABLE IF NOT EXISTS sailboat_targets (
            sailboat_number INTEGER PRIMARY KEY CHECK (sailboat_number BETWEEN 1 AND 5),
            target_lat DOUBLE PRECISION DEFAULT NULL,
            target_lng DOUBLE PRECISION DEFAULT NULL,
            ble_device_name TEXT NOT NULL DEFAULT 'LATVERIA-RELIC-01',
            ble_service_uuid TEXT NOT NULL DEFAULT '7a9c4100-d00m-4b2e-9f11-88201944001a',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
    ]

    with db_session() as conn:
        for stmt in ddl_statements:
            conn.execute(stmt)

        conn.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS hint TEXT NOT NULL DEFAULT ''")
        conn.execute("ALTER TABLE teams ADD COLUMN IF NOT EXISTS sailboat_number INTEGER DEFAULT NULL")
        conn.execute("ALTER TABLE podium ADD COLUMN IF NOT EXISTS sailboat_number INTEGER DEFAULT NULL")
        conn.execute("ALTER TABLE event_state ADD COLUMN IF NOT EXISTS testing_mode INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sailboat_targets ALTER COLUMN target_lat DROP NOT NULL")
        conn.execute("ALTER TABLE sailboat_targets ALTER COLUMN target_lng DROP NOT NULL")
        conn.execute("ALTER TABLE sailboat_targets ALTER COLUMN target_lat DROP DEFAULT")
        conn.execute("ALTER TABLE sailboat_targets ALTER COLUMN target_lng DROP DEFAULT")
        # Clear legacy hardcoded default coordinates & old placeholder tracker URL
        conn.execute("UPDATE sailboat_targets SET target_lat = NULL, target_lng = NULL WHERE ABS(target_lat - 13.0775) < 0.0001 AND ABS(target_lng - 80.1972) < 0.0001")
        conn.execute("UPDATE event_state SET tracker_base_url = 'https://doomtracker123.vercel.app' WHERE tracker_base_url = 'https://doom-tracer.local'")

        if not conn.execute("SELECT id FROM event_state WHERE id = 1").fetchone():
            conn.execute("INSERT INTO event_state (id, timer_updated_at) VALUES (1, %s)", (time.time(),))

        for place in (1, 2, 3):
            conn.execute("INSERT INTO podium (place) VALUES (%s) ON CONFLICT (place) DO NOTHING", (place,))

        for boat_num in range(1, 6):
            conn.execute(
                """
                INSERT INTO sailboat_targets (sailboat_number, target_lat, target_lng, ble_device_name, ble_service_uuid)
                VALUES (%s, NULL, NULL, %s, %s)
                ON CONFLICT (sailboat_number) DO NOTHING
                """,
                (boat_num, f"LATVERIA-RELIC-0{boat_num}", "7a9c4100-d00m-4b2e-9f11-88201944001a"),
            )

        task_rows = [{**t, "tools": json.dumps(t["tools"]), "hint": t.get("hint", "")} for t in SEED_TASKS]
        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO tasks (id, round_num, track, title, filename, description, tools, flag_format, answer, points, archive_name, hint)
                VALUES (%(id)s, %(round_num)s, %(track)s, %(title)s, %(filename)s, %(description)s, %(tools)s, %(flag_format)s, %(answer)s, %(points)s, %(archive_name)s, %(hint)s)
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
                    archive_name = excluded.archive_name,
                    hint = excluded.hint
                """,
                task_rows,
            )

        store.load_from_db(conn)
    start_sync_worker()
