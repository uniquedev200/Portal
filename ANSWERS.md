# Avengers Doomsday — Organizer Answer Key

## Round 1: Multiversal First Strike (`SHIELD_Breach_01.zip` — 100 pts each + speed bonus)
| Task | File | Method | Exact Answer |
| :--- | :--- | :--- | :--- |
| **1.1** | `intercepted_memo.eml` | Base64 decode `X-Payload-Trace` header | `FLAG{STARK_PERIMETER_BREACH_01}` |
| **1.2** | `recon_drone_04.jpg` | Restore first 4 bytes to `FF D8 FF E0` in hex editor, read EXIF/COM comment | `FLAG{13.0827N_80.2707E}` |
| **1.3** | `perimeter_traffic.pcap` | Follow TCP/HTTP stream in Wireshark | `FLAG{10.44.19.88_doombot_blueprint.pdf}` |
| **1.4** | `stark_auth.log` | Find `ACCEPTED_UNAUTHORIZED` timestamp | `FLAG{2026-12-16T02:14:09Z}` |

---

## Round 2: Incursion Protocol (`Avengers_DFIR_Pack.zip` & `Doom_Recon_Pack.zip` — 150 pts each)

### Avengers Track
| Task | File | Method | Exact Answer |
| :--- | :--- | :--- | :--- |
| **2A.1** | `browser_history.csv` | Locate `DOWNLOADED` executable timestamp | `FLAG{09:42:18_latveria-drop.exe}` |
| **2A.2** | `usb_events.txt` | Extract unauthorized USB Serial ID | `FLAG{USB-SN-8841-VVD}` |
| **2A.3** | `Deleted_Files_Dump/override_note.txt` | ROT13 -> Base64 decode | `FLAG{AEGIS_SHIELD_OVERRIDE_77}` |
| **2A.4** | `startup_config.bat` | Read `REM KILLSWITCH_...` | `FLAG{KILLSWITCH_172.16.99.4}` |

### Doom Track
| Task | File | Method | Exact Answer |
| :--- | :--- | :--- | :--- |
| **2D.1** | `door_access.log` | Last badge ID before 4m12s gap | `FLAG{BADGE_RICHARDS_042}` |
| **2D.2** | `leaked_hashes.txt` + `latveria_wordlist.txt` | Crack 3rd MD5 hash | `FLAG{victorious_latveria_2026}` |
| **2D.3** | `orbital_ping.txt` | Morse decode -> Caesar +3 | `FLAG{SECTOR_OMEGA_409}` |
| **2D.4** | `relay_handshake.json` | Sum `4821 + 3654` | `FLAG{8475}` |

### Incursion Surge Mini-Challenge (+200 pts to winning faction)
- Binary: `01000100 01001111 01001111 01001101` -> **Answer:** `FLAG{DOOM}`

---

## Round 3: Civil War — The Zemo Frame-Up (`Lifeboat_Sabotage_Case.zip` — 200 pts each)
| Task | File | Method | Exact Answer |
| :--- | :--- | :--- | :--- |
| **3.1** | `sabotage_auth.log`, `campus_badges.csv`, `team_comms.json` | Correlate `02:14:33Z` sabotage with badge swipes | `FLAG{NODE-07_ZEMO_PROXY}` |
| **3.2** | `saboteur_drive.img` | Carve `manifest_deleted.txt` (`strings` / FTK / Autopsy) | `FLAG{KEY_42_CARVED}` |
| **3.3** | `manifest_deleted.txt` | Base64 decode -> Single-byte XOR `42` (`0x2A`) | `FLAG{LIFEBOAT_ANCHOR_UNLOCKED}` |

---

## Round 4: Endgame — The Battleworld Relic Hunt (`Round4_Relic_Pack.zip`)
| Level | Artifact | Method | Exact Answer |
| :--- | :--- | :--- | :--- |
| **4.1** | `intercepted_burst.wav` + `sector_clues.zip` | Spectrogram shows `VON999` (12–19 kHz) | `SECTOR-4B` |
| **4.2** | `doom_beacon.bin` | `strings` reveals Device Name & Service UUID | `LATVERIA-RELIC-01\|7a9c4100-d00m-4b2e-9f11-88201944001a` |
| **4.3** | `relic_leftover.py` | Trace `digits[0] == digits[3]` and `sum(digits) == 26` | `DOOM-4994` |
