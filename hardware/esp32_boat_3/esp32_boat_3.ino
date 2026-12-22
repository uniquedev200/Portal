// ESP32 USB Serial Check-In Beacon — Sailboat #3 (NO BLE)
// Plug into the Central Server laptop at the end of Round 4 to claim 1st, 2nd, or 3rd place!

#define LIFEBOAT_NUMBER 3
#define USB_SERIAL_ID   "ESP32-BOAT-03"
#define HARDWARE_TOKEN  "RELIC_HW_TOKEN_2026"

void setup() {
  Serial.begin(115200);
  delay(300);
}

void loop() {
  Serial.printf("LIFEBOAT=%d|USB_SERIAL=%s|TOKEN=%s\n", LIFEBOAT_NUMBER, USB_SERIAL_ID, HARDWARE_TOKEN);
  delay(1500);
}
