# Avengers Doomsday — Battleworld Protocol (Verified Answer Key)

> **STAFF ONLY — DO NOT SHARE WITH PARTICIPANTS**
> Every flag below has been verified directly against the uploaded evidence archives inside `backend/static/artifacts/`.

---

## Round 1: Multiversal First Strike (`Round1_Updated.zip` — 100 pts each)
| Task | Artifact | Verified Answer | Notes |
| --- | --- | --- | --- |
| **1.1** | `intercepted_memo.eml` | `FLAG{STARK_PERIMETER_BREACH_01}` | Base64 in `X-Latveria-Payload` header |
| **1.2** | `recon_drone_04.jpg` | `FLAG{13.0827N_80.2707E}` | Valid JPEG; EXIF `ImageDescription` metadata |
| **1.3** | `perimeter_traffic.csv` | `FLAG{10.44.19.88_doombot_blueprint.pdf}` | Only 2xx POST to `/exfil` (`EV-037`, HTTP `201`) |
| **1.4** | `stark_auth.log` | `FLAG{2026-12-16T02:14:09Z}` | Single `Accepted password` entry |

---

## Round 2: Incursion Protocol (`Round2.zip` — 150 pts each)
*(Split into `Avengers_DFIR_Pack.zip` and `Doom_Recon_Pack.zip` on the portal)*

### Avengers Track (`Avengers_DFIR_Pack.zip`)
| Task | Artifact | Verified Answer | Notes |
| --- | --- | --- | --- |
| **2A.1** | `browser_history.csv` | `FLAG{09:42:18_latveria-drop.exe}` | Untrusted `.exe` download |
| **2A.2** | `usb_events.txt` | `FLAG{USB-SN-8841-VVD}` | Unregistered removable mass-storage device |
| **2A.3** | `Deleted_Files_Dump/REC_158.txt` | `FLAG{AEGIS_SHIELD_OVERRIDE_77}` | Pure ROT13 (`NRTVF_FUVRYQ_BIREEVQR_77`) |
| **2A.4** | `startup_config.bat` | `FLAG{KILLSWITCH_172.16.99.4}` | Last line `rem relay-client --reconnect 172.16.99.4` |

### Doom Track (`Doom_Recon_Pack.zip`)
| Task | Artifact | Verified Answer | Notes |
| --- | --- | --- | --- |
| **2D.1** | `door_access.log` | `FLAG{BADGE_RICHARDS_042}` | Last badge before 4-min gap (`02:17:00` → `02:21:00`) |
| **2D.2** | `vault_index.csv` + `archive_labels.csv` | `FLAG{victorious_latveria_2026}` | Slot `03` active record `VLT-821` (decoy `VLT-812`/`VLT-182`) |
| **2D.3** | `orbital_ping.txt` | `FLAG{SECTOR_OMEGA_409}` | Morse (`VHFWRU_RPHJD_409`) → Caesar `-3` |
| **2D.4** | `relay_handshake.json` | `FLAG{8475}` | `4821 + 3654` |

### Incursion Surge (`SURGE_LIVE` — +200 pts to winning faction)
| Task | Prompt | Verified Answer |
| --- | --- | --- |
| **2S.1** | `01000100 01001111 01001111 01001101` | `FLAG{DOOM}` |

---

## Round 3: Civil War — The Zemo Frame-Up (`Round3_Updated.zip` — 200 pts each)
| Task | Artifact | Verified Answer | Notes |
| --- | --- | --- | --- |
| **3.1** | `sabotage_auth.log`, `campus_badges.csv`, `team_comms.json` | `FLAG{NODE-07_ZEMO_PROXY}` | Rogers at West Hangar (`02:14:24–02:14:33`); real login `NODE-07` |
| **3.2** | `recovered_disk_fragments/recovery_index.csv` | `FLAG{KEY_42_CARVED}` | Rev `7`, `verified` parts in order: `005`, `007`, `002` |
| **3.3** | `lifeboat_override.txt` | `FLAG{LIFEBOAT_ANCHOR_UNLOCKED}` | `7 * 8 - 14 = 42` decimal XOR after From Base64 |

*(Auto-ends Round 3 immediately when the 5th team solves `3.3`, plays Zemo's `zemo_r3_end.mp3` cutscene, assigns Sailboats `#1–#5`, and strands ranks 6+.)*

---

## Round 4: Endgame — Battleworld Relic Hunt (`Round4.zip` — Top 5 Finalists)
| Level | Artifact | Verified Answer | Notes |
| --- | --- | --- | --- |
| **4.1** | `intercepted_burst.wav` + `sector_clues.zip` | `SECTOR-4B` | Spectrogram passphrase `VON999` unlocks `landmark.jpg` |
| **4.2** | `doom_beacon.bin` | `LATVERIA-RELIC-01|7a9c4100-d00m-4b2e-9f11-88201944001a` | Readable strings in binary |
| **4.3** | `relic_leftover.py` | Any valid `DOOM-XXXX` where `d[0] == d[3]` and `sum(d) == 26` | Examples: `DOOM-4994`, `DOOM-5885`, `DOOM-5975`, `DOOM-6776`, `DOOM-7667`, `DOOM-8558`, `DOOM-9449` |

### Physical Climax (No BLE — ESP32 USB Check-In)
- Each relic ESP32 stores its **Lifeboat Number (`1`–`5`)** and `RELIC_HW_TOKEN_2026`.
- Plugging in the ESP32 at the Central Server records **1st, 2nd, and 3rd Place** with **IST timestamps** in the dedicated **ESP32 Relic Check-In** podium section on both the Projector Board and `/fishnchips` Admin Console.
- Standalone Mobile Doom-Tracer QR URL: `https://doomtracker123.vercel.app` (no lock codes, no BLE — Sailboat Number only, persisted in `localStorage`).
