import base64
import codecs
import hashlib
import json
import math
import struct
import wave
import zipfile
from pathlib import Path
from PIL import Image, PngImagePlugin

OUT_DIR = Path(__file__).resolve().parent / "backend" / "static" / "artifacts"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def build_pcap_bytes(src_ip: str, dst_ip: str, payload: bytes) -> bytes:
    """Builds a minimal valid libpcap file with one Ethernet/IPv4/TCP/HTTP packet."""
    # Ethernet header (14 bytes)
    eth = b"\x00\x11\x22\x33\x44\x55\x66\x77\x88\x99\xaa\xbb\x08\x00"
    src_b = bytes(map(int, src_ip.split(".")))
    dst_b = bytes(map(int, dst_ip.split(".")))
    tcp_hdr = struct.pack("!HHIIBBHHH", 51422, 80, 1, 1, 0x50, 0x18, 65535, 0, 0)
    ip_total = 20 + len(tcp_hdr) + len(payload)
    ip_hdr = struct.pack("!BBHHHBBH4s4s", 0x45, 0, ip_total, 1, 0, 64, 6, 0, src_b, dst_b)
    frame = eth + ip_hdr + tcp_hdr + payload

    global_hdr = struct.pack("<IHHIIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    pkt_hdr = struct.pack("<IIII", 1765851249, 0, len(frame), len(frame))
    return global_hdr + pkt_hdr + frame


def build_corrupted_jpeg_bytes() -> bytes:
    """Creates a real JPEG with EXIF/COM comment and zeroes out its first 4 magic bytes."""
    import io
    img = Image.new("RGB", (400, 160), color=(11, 15, 13))
    buf = io.BytesIO()
    comment = b"GPS: 13.0827N 80.2707E | FLAG{13.0827N_80.2707E}"
    img.save(buf, format="JPEG", comment=comment)
    raw = bytearray(buf.getvalue())
    # Zero out FF D8 FF E0
    raw[0:4] = b"\x00\x00\x00\x00"
    return bytes(raw)


def build_spectrogram_wav(path: Path, text: str = "VON999"):
    """Generates a 44.1kHz WAV whose spectrogram renders `VON999` in 12-19 kHz."""
    font_5x7 = {
        "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
        "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
        "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
        "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    }
    sr = 44100
    col_dur = 0.045
    samples_per_col = int(sr * col_dur)
    cols = []
    for ch in text:
        glyph = font_5x7[ch]
        for c in range(5):
            cols.append([glyph[r][c] == "1" for r in range(7)])
        cols.append([False] * 7)

    pcm = bytearray()
    freqs = [19000 - r * 1000 for r in range(7)]
    for col_idx, active_rows in enumerate(cols):
        for n in range(samples_per_col):
            t = (col_idx * samples_per_col + n) / sr
            val = 0.0
            for r, on in enumerate(active_rows):
                if on:
                    val += math.sin(2 * math.pi * freqs[r] * t)
            val = max(-1.0, min(1.0, val / 4.0))
            pcm.extend(struct.pack("<h", int(val * 30000)))

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(bytes(pcm))


def generate_all():
    # ------------------------------------------------------------------
    # Round 1: SHIELD_Breach_01.zip
    # ------------------------------------------------------------------
    b64_r1 = base64.b64encode(b"FLAG{STARK_PERIMETER_BREACH_01}").decode()
    eml = (
        "From: director-fury@shield.internal\n"
        "To: perimeter-ops@stark.internal\n"
        "Subject: URGENT: Telemetry Integrity Check\n"
        f"X-Payload-Trace: {b64_r1}\n\n"
        "Analyze the attached breach telemetry immediately.\n"
    )
    jpg_bytes = build_corrupted_jpeg_bytes()
    http_payload = (
        b"GET /exfil/doombot_blueprint.pdf HTTP/1.1\r\n"
        b"Host: 10.44.19.88\r\n"
        b"X-Flag: FLAG{10.44.19.88_doombot_blueprint.pdf}\r\n\r\n"
    )
    pcap_bytes = build_pcap_bytes("192.168.1.44", "10.44.19.88", http_payload)
    auth_lines = [
        "2026-12-16T02:13:55Z FAILED_LOGIN user=root src=10.44.19.88",
        "2026-12-16T02:13:58Z FAILED_LOGIN user=root src=10.44.19.88",
        "2026-12-16T02:14:01Z FAILED_LOGIN user=stark src=10.44.19.88",
        "2026-12-16T02:14:05Z FAILED_LOGIN user=stark src=10.44.19.88",
        "2026-12-16T02:14:09Z ACCEPTED_UNAUTHORIZED user=stark_admin src=10.44.19.88",
        "2026-12-16T02:15:12Z SESSION_CLOSED user=stark_admin",
    ]
    with zipfile.ZipFile(OUT_DIR / "SHIELD_Breach_01.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("intercepted_memo.eml", eml)
        zf.writestr("recon_drone_04.jpg", jpg_bytes)
        zf.writestr("perimeter_traffic.pcap", pcap_bytes)
        zf.writestr("stark_auth.log", "\n".join(auth_lines) + "\n")

    # ------------------------------------------------------------------
    # Round 2A: Avengers_DFIR_Pack.zip
    # ------------------------------------------------------------------
    browser_csv = (
        "timestamp,url,status\n"
        "09:40:11,https://intranet.stark.local/dashboard,OK\n"
        "09:42:18,https://cdn.latveria.invalid/latveria-drop.exe,DOWNLOADED\n"
        "09:45:02,https://docs.shield.local/handbook.pdf,OK\n"
    )
    usb_txt = (
        "[2026-12-16 09:44:10] USB_INSERT Vendor=LatveriaLabs Serial=USB-SN-8841-VVD Status=UNAUTHORIZED\n"
        "[2026-12-16 09:44:12] MOUNT_POINT=E:\\\n"
    )
    b64_2a3 = base64.b64encode(b"FLAG{AEGIS_SHIELD_OVERRIDE_77}").decode()
    rot13_2a3 = codecs.encode(b64_2a3, "rot_13")
    bat_2a4 = (
        "@echo off\n"
        "REM Stark Perimeter Startup\n"
        "set C2_HOST=172.16.99.4\n"
        "REM KILLSWITCH_172.16.99.4\n"
        "echo Connecting...\n"
    )
    with zipfile.ZipFile(OUT_DIR / "Avengers_DFIR_Pack.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("browser_history.csv", browser_csv)
        zf.writestr("usb_events.txt", usb_txt)
        zf.writestr("Deleted_Files_Dump/.trashinfo", "[Trash Info]\nPath=/opt/shield/override_note.txt\n")
        zf.writestr("Deleted_Files_Dump/override_note.txt", f"ROT13(Base64): {rot13_2a3}\n")
        zf.writestr("startup_config.bat", bat_2a4)

    # ------------------------------------------------------------------
    # Round 2D: Doom_Recon_Pack.zip
    # ------------------------------------------------------------------
    door_log = (
        "01:12:04 BADGE_STARK_001 GATE_NORTH OK\n"
        "01:14:00 BADGE_RICHARDS_042 VAULT_DOOR OK\n"
        "01:18:12 SENSOR_RESTORED VAULT_DOOR (4m12s GAP DETECTED)\n"
    )
    target_word = "victorious_latveria_2026"
    hashes = [
        hashlib.md5(b"doom_alpha").hexdigest(),
        hashlib.md5(b"latveria_rise").hexdigest(),
        hashlib.md5(target_word.encode()).hexdigest(),
    ]
    wordlist = "doom_alpha\nlatveria_rise\nvictorious_latveria_2026\niron_man_fail\n"
    # Caesar -3 of "SECTOR OMEGA 409" -> "PBZQLO LJBDF 409"
    # Wait: S(-3)=P, E(-3)=B, C(-3)=Z, T(-3)=Q, O(-3)=L, R(-3)=O -> PBZQLO
    # O(-3)=L, M(-3)=J, E(-3)=B, G(-3)=D, A(-3)=X -> LJBDX
    morse_map = {
        "P": ".--.", "B": "-...", "Z": "--..", "Q": "--.-", "L": ".-..", "O": "---",
        "J": ".---", "D": "-..", "X": "-..-", "4": "....-", "0": "-----", "9": "----.",
    }
    plain_shifted = "PBZQLO LJBDX 409"
    morse_str = " / ".join(" ".join(morse_map[c] for c in word) for word in plain_shifted.split())
    orbital_txt = (
        "# HEADER: Decode Morse, then apply Caesar Shift +3 (wrap A-Z), join with underscores -> FLAG{...}\n"
        f"{morse_str}\n"
    )
    relay_json = json.dumps({"session_id_a": 4821, "session_id_b": 3654, "note": "Sum both IDs for 4-digit PIN"}, indent=2)
    with zipfile.ZipFile(OUT_DIR / "Doom_Recon_Pack.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("door_access.log", door_log)
        zf.writestr("leaked_hashes.txt", "\n".join(hashes) + "\n")
        zf.writestr("latveria_wordlist.txt", wordlist)
        zf.writestr("orbital_ping.txt", orbital_txt)
        zf.writestr("relay_handshake.json", relay_json)

    # ------------------------------------------------------------------
    # Round 3: Lifeboat_Sabotage_Case.zip
    # ------------------------------------------------------------------
    sabotage_log = (
        "02:14:30Z INFO Auth check\n"
        "02:14:33Z CRITICAL LIFEBOAT_ANCHOR_SABOTAGED workstation=NODE-07 user=ZEMO_PROXY\n"
    )
    badges_csv = (
        "timestamp,person,location\n"
        "02:14:30Z,Bucky Barnes,Cafeteria Gate\n"
        "02:14:28Z,Zemo Proxy,Server Room NODE-07\n"
    )
    comms_json = json.dumps([{"from": "NODE-07_ZEMO_PROXY", "msg": "Anchor disabled at 02:14:33Z."}], indent=2)

    xor_key = 42
    plain_flag_33 = b"FLAG{LIFEBOAT_ANCHOR_UNLOCKED}"
    xored = bytes(b ^ xor_key for b in plain_flag_33)
    b64_33 = base64.b64encode(xored).decode()
    carved_block = (
        "\n---CARVED_FILE_START: manifest_deleted.txt | Modified_Sec: 42 (0x2A)---\n"
        "HEADER_FLAG: FLAG{KEY_42_CARVED}\n"
        f"PAYLOAD_B64_XOR_42: {b64_33}\n"
        "---CARVED_FILE_END---\n"
    ).encode()
    disk_img = bytearray(b"\x00" * (256 * 1024))
    disk_img[65536 : 65536 + len(carved_block)] = carved_block

    with zipfile.ZipFile(OUT_DIR / "Lifeboat_Sabotage_Case.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("sabotage_auth.log", sabotage_log)
        zf.writestr("campus_badges.csv", badges_csv)
        zf.writestr("team_comms.json", comms_json)
        zf.writestr("saboteur_drive.img", bytes(disk_img))

    # ------------------------------------------------------------------
    # Round 4: Round4_Relic_Pack.zip
    # ------------------------------------------------------------------
    wav_path = OUT_DIR / "_tmp_burst.wav"
    build_spectrogram_wav(wav_path, "VON999")
    beacon_bin = (
        b"\x7fELF\x02\x01\x01\x00" + b"\x00" * 64 +
        b"BLE_DEVICE_NAME=LATVERIA-RELIC-01\x00" +
        b"BLE_SERVICE_UUID=7a9c4100-d00m-4b2e-9f11-88201944001a\x00" +
        b"\x00" * 64
    )
    relic_py = '''def validate_key(key: str) -> bool:
    """Derive the 4-digit DOOM-XXXX key."""
    if not key.startswith("DOOM-"):
        return False
    digits = [int(c) for c in key.split("-")[1]]
    # Hint: outer digits match and middle pair is 9,9 -> sum == 26
    return len(digits) == 4 and digits[0] == digits[3] and digits[1] == 9 and digits[2] == 9 and sum(digits) == 26
'''
    inner_zip_path = OUT_DIR / "_tmp_sector.zip"
    with zipfile.ZipFile(inner_zip_path, "w", zipfile.ZIP_DEFLATED) as izf:
        izf.writestr("landmark_clue.txt", "Spectrogram Code: VON999\nCampus Sector Code: SECTOR-4B\n")

    with zipfile.ZipFile(OUT_DIR / "Round4_Relic_Pack.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(wav_path, arcname="intercepted_burst.wav")
        zf.write(inner_zip_path, arcname="sector_clues.zip")
        zf.writestr("doom_beacon.bin", beacon_bin)
        zf.writestr("relic_leftover.py", relic_py)

    wav_path.unlink(missing_ok=True)
    inner_zip_path.unlink(missing_ok=True)
    print(f"Generated all forensic packs in {OUT_DIR}")


if __name__ == "__main__":
    generate_all()
