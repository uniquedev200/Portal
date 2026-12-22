"""Central Server ESP32 USB Verification Listener for Round 4 Podium (1st, 2nd, 3rd Place).

Auto-watches USB Serial ports (skipping virtual Bluetooth COM ports) and verifies
plugged-in ESP32s carrying `LIFEBOAT=<N>|USB_SERIAL=...|TOKEN=...` one by one.
"""
import json
import os
import re
import sys
import time
import urllib.error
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
            return True
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        try:
            detail = json.loads(err_body).get("detail", err_body)
        except Exception:
            detail = err_body or str(exc)
        print(f"[ERROR] Verification failed ({exc.code}): {detail}")
        return False
    except Exception as exc:
        print(f"[ERROR] Verification failed: {exc}")
        return False


def is_usb_esp_port(port_info) -> bool:
    hwid = (port_info.hwid or "").upper()
    desc = (port_info.description or "").upper()
    if "BTHENUM" in hwid or "BLUETOOTH" in desc:
        return False
    return "USB" in hwid or any(k in desc for k in ("CP210", "CH340", "UART", "SERIAL", "USB"))


def run_auto_serial_watcher():
    try:
        import serial
        import serial.tools.list_ports
    except ImportError:
        print("[WARN] pyserial is not installed (`pip install pyserial`). Falling back to manual mode.")
        return False

    print("[AUTO] Watching USB ports for ESP32 beacons (Ctrl+C to stop)...")
    seen_boats = set()
    announced_waiting = False

    while True:
        usb_ports = [p for p in serial.tools.list_ports.comports() if is_usb_esp_port(p)]
        if not usb_ports:
            if not announced_waiting:
                print("[AUTO] No ESP32 USB port connected yet. Waiting for plug-in...")
                announced_waiting = True
            time.sleep(1.0)
            continue

        announced_waiting = False
        for p in usb_ports:
            try:
                with serial.Serial(p.device, 115200, timeout=2.2) as ser:
                    for _ in range(3):
                        line = ser.readline().decode("utf-8", errors="ignore").strip()
                        if not line:
                            continue
                        m = re.search(r"LIFEBOAT=(\d+)\|USB_SERIAL=([^|]+)\|TOKEN=(\S+)", line)
                        if m:
                            boat = int(m.group(1))
                            usb_id = m.group(2)
                            token = m.group(3)
                            if boat not in seen_boats:
                                print(f"[SERIAL] Detected {usb_id} on {p.device} -> Lifeboat #{boat}")
                                if verify_lifeboat_podium(boat, usb_id, central_key=token):
                                    seen_boats.add(boat)
                            break
            except Exception as exc:
                print(f"[SERIAL] Waiting on {p.device}: {exc}")
        time.sleep(1.0)


def run_manual_mode():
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


if __name__ == "__main__":
    print("=== Battleworld Central Server ESP32 Podium Verifier ===")
    print(f"Target Server: {SERVER_URL}")
    if "--manual" in sys.argv:
        run_manual_mode()
    else:
        if not run_auto_serial_watcher():
            run_manual_mode()
