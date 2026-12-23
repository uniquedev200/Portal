# Avengers Doomsday — Battleworld Protocol
## Organizer Walkthrough, File Guide & Answer Key

> **CONFIDENTIAL — STAFF / ORGANIZERS ONLY**
> Keep this guide off participant screens and the main projector.

---

## 1. Quick Event-Day Operations Checklist

1. **Start the Lab LAN Server** (serves Portal, `/projector`, `/fishnchips`, and downloads on port `8000`):
   ```powershell
   cd c:\Users\suraj\Projects\DoomPortal\backend
   python -m uvicorn main:app --host 0.0.0.0 --port 8000
   ```
   - **Participant URL:** `http://<LAB_SERVER_IP>:8000/`
   - **Main Projector:** `http://<LAB_SERVER_IP>:8000/projector`
   - **Admin Console:** `http://<LAB_SERVER_IP>:8000/fishnchips` (`admin` / `fishnchips`)
2. **Testing Mode vs. Real Event:**
   - To rehearse beforehand, click **`Testing Mode (2 Teams)`** in `/fishnchips` (`ALPHA TEST` PIN `1111`, `OMEGA TEST` PIN `2222`; `Test: Auto-Solve` is enabled only in Testing Mode).
   - Before the real event starts, click **`Start Real Event (28 Teams)`** to wipe all test data and restore the 28 registered teams in standby.
3. **Seat Assignment & Start:**
   - Have participant PCs open `http://<LAB_SERVER_IP>:8000/`.
   - In `/fishnchips` → **Reassign Systems** → **Ping Devices** → **Assign to Online Only** (or **Randomly Assign**).
   - Click **Boot & Start** to move screens from `PLEASE WAIT` to `WELCOME`.
   - Set each round's duration in minutes next to **Start** before clicking **Start** (cutscenes play automatically on round Start/End).
4. **Hints & Scoring:**
   - Tasks unlock **sequentially** inside each round.
   - Each wrong attempt deducts `15 PTS` on solve (floored at 50% of base points); speed + rank bonuses reward faster solves.
   - A single **Level 2 (Medium) Hint** unlocks automatically on a team's screen after **6.5 minutes (`390s`)** stuck on a task.
   - All solve timestamps and podium check-ins are recorded in **IST (`UTC+05:30`)**.
5. **Round 4 Central Server ESP32 Listener:**
   ```powershell
   cd c:\Users\suraj\Projects\DoomPortal\hardware
   python central_server_usb.py
   ```
   Plug in each finalist's ESP32 one by one as they return to claim **1st, 2nd, and 3rd Place**.

---

## 2. Round 1 — Multiversal First Strike (`Round1_Updated.zip`)
* **Points:** `100 PTS` each (+ speed/rank bonus). No eliminations; scores determine Round 2 snake-draft seeding.
* **Cutscene:** Plays `round1_intro.mp4` automatically on Round 1 Start.

### Task 1.1 — The Latverian Phishing Hook (`intercepted_memo.eml`)
- **What the file has:** A spoofed maintenance email with custom `X-*` headers.
- **What to do:**
  1. Right-click `intercepted_memo.eml` → Open With **Notepad** / **VS Code**.
  2. Find the header:
     `X-Latveria-Payload: RkxBR3tTVEFSS19QRVJJTUVURVJfQlJFQUNIXzAxfQ==`
  3. Decode that Base64 string in CyberChef (`From Base64`) or Python/PowerShell.
- **Expected Answer:** `FLAG{STARK_PERIMETER_BREACH_01}`

### Task 1.2 — Blinded Recon Drone (`recon_drone_04.jpg`)
- **What the file has:** A valid JPEG image with embedded EXIF metadata.
- **What to do:**
  1. Inspect the original JPEG's EXIF metadata (ExifTool, Windows Properties → Details, or an online/local EXIF viewer — note: do **not** re-save/compress it first).
  2. Read `ImageDescription`: `13.0827N_80.2707E`.
- **Expected Answer:** `FLAG{13.0827N_80.2707E}`

### Task 1.3 — Outbound Beacon Capture (`perimeter_traffic.csv`)
- **What the file has:** Network request logs (`event, time_utc, source_ip, destination_ip, method, path, status, details`).
- **What to do:**
  1. Open `perimeter_traffic.csv` in Excel/LibreOffice/Notepad.
  2. Filter or search for `/exfil`. Reject `POST` with `403`/`500` and `GET` with `200`.
  3. The only successful `POST` (`200–299`) is **`EV-037`**:
     `destination_ip = 10.44.19.88`, `status = 201`, `details = file=doombot_blueprint.pdf&source=archive04`.
- **Expected Answer:** `FLAG{10.44.19.88_doombot_blueprint.pdf}`

### Task 1.4 — Breach Timestamp Audit (`stark_auth.log`)
- **What the file has:** 251 lines of SSH auth logs (`Failed password` brute-force burst followed by 1 success).
- **What to do:**
  1. Open `stark_auth.log` in Notepad/VS Code or search (`Ctrl+F` / `grep`) for `Accepted`.
  2. Read the single matching line:
     `2026-12-16T02:14:09Z stark-gw sshd[2551]: Accepted password for maintenance from 10.44.19.88 port 41470 ssh2`
- **Expected Answer:** `FLAG{2026-12-16T02:14:09Z}`

---

## 3. Round 2 — Incursion Protocol (`Round2.zip`)
* **Packs:** Split automatically on the portal into `Avengers_DFIR_Pack.zip` (Avengers) and `Doom_Recon_Pack.zip` (Doom).
* **Points:** `150 PTS` each. Winning faction advances in full; **Top 2–3** highest-scoring losing-faction teams (with ≥ 2 R2 solves) are rescued as MVPs.
* **Cutscenes:** Round 2 Start plays Doom draft → Iron Man draft automatically. Round 2 End plays Loki/Stark or Doom Victory (`~15.8s` spare cue) automatically.

### Avengers Track (`Avengers_DFIR_Pack.zip`)

#### Task 2A.1 — Tainted Browser Trail (`browser_history.csv`)
- **What to do:** Open `browser_history.csv`, search for `.exe` → `2026-12-16,09:42:18,download,https://patch-mirror.example/bin/latveria-drop.exe,latveria-drop.exe`.
- **Expected Answer:** `FLAG{09:42:18_latveria-drop.exe}`

#### Task 2A.2 — Rogue Flash Drive (`usb_events.txt`)
- **What to do:** Open `usb_events.txt` and find the `Mass Storage | Removable` entry (ignoring Dell keyboards/mice/hubs):
  `09:40:56 CONNECT Mass Storage | Removable | Serial=USB-SN-8841-VVD | unregistered`
- **Expected Answer:** `FLAG{USB-SN-8841-VVD}`

#### Task 2A.3 — Salvaged Trash Note (`Deleted_Files_Dump/`)
- **What to do:** Check the 6 `REC_*.txt` files inside `Deleted_Files_Dump/`. `REC_158.txt` contains `NRTVF_FUVRYQ_BIREEVQR_77`. Apply **ROT13** in CyberChef.
- **Expected Answer:** `FLAG{AEGIS_SHIELD_OVERRIDE_77}`

#### Task 2A.4 — Startup Kill-Switch (`startup_config.bat`)
- **What to do:** Right-click `startup_config.bat` → Edit / Open With Notepad (do **not** double-click!). Read the last line: `rem relay-client --reconnect 172.16.99.4`.
- **Expected Answer:** `FLAG{KILLSWITCH_172.16.99.4}`

---

### Doom Track (`Doom_Recon_Pack.zip`)

#### Task 2D.1 — The Sensor Blind Spot (`door_access.log`)
- **What to do:** Scan the timestamps in `door_access.log` (1-minute intervals). Between `02:17:00` and `02:21:00` is a 4-minute gap. The badge logged immediately before the gap is `BADGE_RICHARDS_042`.
- **Expected Answer:** `FLAG{BADGE_RICHARDS_042}`

#### Task 2D.2 — Misfiled Vault Record (`vault_index.csv` + `archive_labels.csv`)
- **What to do:**
  1. In `vault_index.csv`, slot `03` (`active`) has `record_id = VLT-821` (watch out for transposed decoys `VLT-812` and `VLT-182`).
  2. Look up `VLT-821` in `archive_labels.csv` → `victorious_latveria_2026`.
- **Expected Answer:** `FLAG{victorious_latveria_2026}`

#### Task 2D.3 — Encrypted Orbital Ping (`orbital_ping.txt`)
- **What to do:** Copy the Morse string `...- .... ..-. .-- .-. ..- / .-. .--. .... .--- -.. / ....- ----- ----.` into CyberChef:
  1. `From Morse Code` → `VHFWRU_RPHJD_409`
  2. `ROT13` (amount **`-3`** / Caesar `-3`) → `SECTOR_OMEGA_409`
- **Expected Answer:** `FLAG{SECTOR_OMEGA_409}`

#### Task 2D.4 — Relay Handshake Spoof (`relay_handshake.json`)
- **What to do:** Open `relay_handshake.json` and follow `_comment`: `primary_session_id (4821) + backup_session_id (3654) = 8475`.
- **Expected Answer:** `FLAG{8475}`

---

### Shared Mid-Round Event — Incursion Surge (`2S.1`, Admin Triggered)
- **Projector Binary:** `01000100 01001111 01001111 01001101`
- **What to do:** Convert Binary → ASCII (`DOOM`). First team to submit wins `+200 PTS` for their entire faction.
- **Expected Answer:** `FLAG{DOOM}`

---

## 4. Round 3 — Civil War: The Zemo Frame-Up (`Round3_Updated.zip`)
* **Points:** `200 PTS` each. Factions are severed.
* **Auto-End Rule:** The moment **5 teams** solve Task `3.3`, Round 3 ends automatically, assigns **Sailboats `#1–#5`**, strands ranks 6+, and plays Zemo's `zemo_r3_end.mp3` cutscene.

### Task 3.1 — Clearing the Framed Hero (`sabotage_auth.log`, `campus_badges.csv`, `team_comms.json`)
- **What to do:**
  1. `campus_badges.csv` (`02:14:24 HERO_ROGERS West Hangar`) and `team_comms.json` (`02:14:26` & `02:14:33`) prove Steve Rogers was at West Hangar.
  2. In `sabotage_auth.log` at `02:14:33 UTC`, the actual login is `NODE-07 LOGIN alias=ZEMO_PROXY` (followed by the forged `THRUSTER_DISABLE`).
- **Expected Answer:** `FLAG{NODE-07_ZEMO_PROXY}`

### Task 3.2 — Carving the Saboteur's Drive (`recovered_disk_fragments/recovery_index.csv`)
- **What to do:**
  1. Open `recovery_index.csv` and filter for `original_file = manifest_deleted.txt`, `revision = 7`, `state = verified`.
  2. The matching fragments in ascending `part` order (`1, 2, 3`) are: `fragment_005.txt`, `fragment_007.txt`, `fragment_002.txt` (reject `004` damaged, `001`/`008` rev 6, `003`/`006` other files).
  3. Joining `fragment_005.txt` (`...XOR key (decimal) 4`) + `fragment_007.txt` (`2\r\nOverride\r\n...`) yields decimal key **`42`** across the boundary.
- **Expected Answer:** `FLAG{KEY_42_CARVED}`

### Task 3.3 — Breaking the Lifeboat Override (`lifeboat_override.txt`)
- **What to do:**
  1. Use key `42` from Task 3.2 **or** compute it from the Reserve key card (`7` racks × `8` cells − `14` offline = `42`).
  2. In CyberChef, paste `bGZrbVFmY2xvaGVrfnVrZGliZXh1f2RmZWlhb25X`, add **`From Base64`**, then **`XOR`** with Key **`42`** in **Decimal** mode (note: Hex `42` = Decimal `66`, which is wrong!).
- **Expected Answer:** `FLAG{LIFEBOAT_ANCHOR_UNLOCKED}`

---

## 5. Round 4 — Endgame: Battleworld Relic Hunt (`Round4.zip`)
* **Participants:** Top 5 teams only (eliminated/stranded teams stay locked out).
* **Cutscene:** Ultron (`ultron_round4.mp3`) plays automatically on Round 4 Start.

### Level 4.1 — Spectral Signal Intercept (`intercepted_burst.wav` + `sector_clues.zip`)
- **What to do:**
  1. Open `intercepted_burst.wav` in Audacity (or a spectrogram viewer) and switch to **Spectrogram** view to read the 6-character password: **`VON999`**.
  2. Extract `sector_clues.zip` using password `VON999` to open `landmark.jpg`, which displays **`SECTOR-4B`**.
- **Expected Answer:** `SECTOR-4B`

### Level 4.2 — Firmware Beacon Profile (`doom_beacon.bin`)
- **What to do:** Run `strings doom_beacon.bin` (or open in Notepad++/VS Code/HxD) and search for `LATVERIA` / `UUID`:
  - `BLE Device Name=LATVERIA-RELIC-01`
  - `Service UUID=7a9c4100-d00m-4b2e-9f11-88201944001a`
- **Expected Answer:** `LATVERIA-RELIC-01|7a9c4100-d00m-4b2e-9f11-88201944001a`

### Level 4.3 — Leftover Microcontroller Code (`relic_leftover.py`)
- **What to do:** Read `relic_leftover.py`:
  ```python
  return d[0] == d[3] and sum(d) == 26
  ```
  Derive any 4-digit number where the 1st and 4th digits match and all 4 digits sum to `26` (e.g., `4994`, `5885`, `5975`, `6776`, `7667`, `8558`, `9449`, etc.).
- **Expected Answer:** `DOOM-4994` *(or any valid `DOOM-XXXX` matching both rules)*

### Physical Climax — Outdoor Hunt & ESP32 Podium Check-In
1. Completing Level 4.3 unlocks the QR code (`https://doomtracker123.vercel.app`) + their **Sailboat Number (`#1–#5`)**.
2. Teams open the tracker on their phone, enter their Sailboat Number (persisted on reload; no BLE or extra locks), and locate their physical relic box.
3. Teams sprint back to the Central Server laptop and plug in their ESP32 (`central_server_usb.py` auto-detects `LIFEBOAT=<N>|USB_SERIAL=...|TOKEN=RELIC_HW_TOKEN_2026`).
4. Once **3 podium places** are locked, **Battleworld Override** triggers automatically across all screens to announce **1st, 2nd, and 3rd Place**.
