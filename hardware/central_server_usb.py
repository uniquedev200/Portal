"""Central Server ESP32 USB Verification Listener for Round 4 Podium (1st, 2nd, 3rd Place).

Supports two modes:
  1. Auto-detect USB Serial if `pyserial` is installed (reads LIFEBOAT=<N>|USB_SERIAL=...|TOKEN=...)
  2. Manual Lifeboat Number entry (plug in one by one and type 1-5)
"""
import json
import os
import re
import time
import urllib.request

SERVER_URL = os.getenv("DOOM_SERVER_URL", "http://127.0.0.1:8000")
CENTRAL_KEY = os.getenv("DOOM_CENTRAL_KEY", "RELIC_HW_TOKEN_2026")


def verify_lifeboat_podium(lifeboat_number: int, usb_serial: str, level3_key: str = "", central_key: str = CENTRAL_KEY):
    body = {
        "lifeboat_number": int(lifeboat_number),
        "usb_serial": usb_serial.strip() or f"ESP32-BOAT-{lifeboat_number:02d}",
        "central_key": central_key,
    }
    if level3_key.strip():
        body["level3_key"] = level3_key.strip().upper()
    req = urllib.request.Request(
        f"{SERVER_URL}/api/podium/verify",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            print(
                f"[VERIFIED] Boat #{data.get('sailboat_number')} ({data.get('team_name')}) "
                f"locked Place #{data.get('place')} at {data.get('verified_at', 'IST')}!"
            )
    except Exception as exc:
        print(f"[ERROR] Verification failed: {exc}")


def try_serial_listener():
    try:
        import serial
        import serial.tools.list_ports
    except ImportError:
        return False

    ports = list(serial.tools.list_ports.comports())
    if not ports:
        print("[SERIAL] No USB serial ports detected. Falling back to manual mode.")
        return False

    print("[SERIAL] Found ports:", ", ".join(p.device for p in ports))
    seen_boats = set()
    while True:
        for p in serial.tools.list_ports.comports():
            try:
                with serial.Serial(p.device, 115200, timeout=2) as ser:
                    line = ser.readline().decode("utf-8", errors="ignore").strip()
                    m = re.search(r"LIFEBOAT=(\d+)\|USB_SERIAL=([^|]+)\|TOKEN=(\S+)", line)
                    if m:
                        boat = int(m.group(1))
                        usb_id = m.group(2)
                        token = m.group(3)
                        if boat not in seen_boats:
                            seen_boats.add(boat)
                            print(f"[SERIAL] Detected {usb_id} on {p.device} -> Lifeboat #{boat}")
                            verify_lifeboat_podium(boat, usb_id, central_key=token)
            except Exception:
                pass
        time.sleep(1.0)


if __name__ == "__main__":
    print("=== Battleworld Central Server ESP32 Podium Verifier ===")
    print(f"Target Server: {SERVER_URL}")
    mode = input("Press [Enter] for manual Lifeboat check-in, or type 'auto' for USB serial watcher: ").strip().lower()
    if mode == "auto":
        if try_serial_listener():
            raise SystemExit(0)
    while True:
        raw = input("\nPlugged-in ESP32 Lifeboat Number (1-5, or 'q' to quit): ").strip()
        if raw.lower() == "q":
            break
        if not raw.isdigit() or not (1 <= int(raw) <= 5):
            print("Enter a number from 1 to 5.")
            continue
        boat_num = int(raw)
        usb = input(f"USB Serial (default ESP32-BOAT-{boat_num:02d}): ").strip() or f"ESP32-BOAT-{boat_num:02d}"
        key = input("Optional Level 3 Key (press Enter to skip): ").strip()
        verify_lifeboat_podium(boat_num, usb, key)
