# MicroPython USB Serial Check-In Beacon for Raspberry Pi Pico (NO BLE)
# Set LIFEBOAT_NUMBER (1..5) for each team's physical relic enclosure.
import time

LIFEBOAT_NUMBER = 1
USB_SERIAL_ID = f"PICO-BOAT-{LIFEBOAT_NUMBER:02d}"
HARDWARE_TOKEN = "RELIC_HW_TOKEN_2026"

while True:
    print(f"LIFEBOAT={LIFEBOAT_NUMBER}|USB_SERIAL={USB_SERIAL_ID}|TOKEN={HARDWARE_TOKEN}")
    time.sleep(1.5)
