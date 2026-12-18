# MicroPython BLE Beacon for Raspberry Pi Pico W
import bluetooth
import time
from micropython import const

_ADV_INTERVAL_US = const(250_000)
DEVICE_NAME = b"LATVERIA-RELIC-01"

ble = bluetooth.BLE()
ble.active(True)

# Flags + Complete Local Name
adv_data = bytearray(b"\x02\x01\x06") + bytes([len(DEVICE_NAME) + 1, 0x09]) + DEVICE_NAME
ble.gap_advertise(_ADV_INTERVAL_US, adv_data=adv_data)

print("Broadcasting BLE:", DEVICE_NAME.decode())
while True:
    print("USB_SERIAL=PICO-RELIC-01|KEY=DOOM-4994")
    time.sleep(2)
