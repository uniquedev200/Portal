"""Central Server USB Verification Listener for Round 4 Podium (1st, 2nd, 3rd Place)."""
import json
import os
import urllib.request

SERVER_URL = os.getenv("DOOM_SERVER_URL", "http://127.0.0.1:8000")
CENTRAL_KEY = os.getenv("DOOM_CENTRAL_KEY", "BATTLEWORLD-USB-KEY-2026")


def verify_team_podium(team_code: str, level3_key: str, usb_serial: str):
    payload = json.dumps(
        {
            "team_code": team_code.strip().upper(),
            "level3_key": level3_key.strip().upper(),
            "usb_serial": usb_serial.strip(),
            "central_key": CENTRAL_KEY,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{SERVER_URL}/api/podium/verify",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            print(f"[VERIFIED] Team {team_code} locked Place #{data.get('place')}!")
    except Exception as exc:
        print(f"[ERROR] Verification failed: {exc}")


if __name__ == "__main__":
    print("=== Battleworld Central Server Podium Verifier ===")
    print(f"Target Server: {SERVER_URL}")
    while True:
        team_code = input("\nEnter Team Code (e.g. TEAM-01, or 'q' to quit): ").strip()
        if team_code.lower() == "q":
            break
        key = input("Enter Level 3 Key (DOOM-4994): ").strip() or "DOOM-4994"
        usb = input("USB Serial (default ESP32-RELIC-01): ").strip() or "ESP32-RELIC-01"
        verify_team_podium(team_code, key, usb)
