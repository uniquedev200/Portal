// ESP32-S3 Relic Beacon & USB Serial Secret Injector
// Advertises LATVERIA-RELIC-01 with Service UUID 7a9c4100-d00m-4b2e-9f11-88201944001a

#include <BLEDevice.h>
#include <BLEUtils.h>
#include <BLEServer.h>

#define DEVICE_NAME "LATVERIA-RELIC-01"
#define SERVICE_UUID "7a9c4100-d00m-4b2e-9f11-88201944001a"
#define CHARACTERISTIC_UUID "7a9c4101-d00m-4b2e-9f11-88201944001a"

void setup() {
  Serial.begin(115200);
  BLEDevice::init(DEVICE_NAME);
  BLEServer *pServer = BLEDevice::createServer();
  BLEService *pService = pServer->createService(SERVICE_UUID);
  BLECharacteristic *pCharacteristic = pService->createCharacteristic(
    CHARACTERISTIC_UUID,
    BLECharacteristic::PROPERTY_READ
  );
  pCharacteristic->setValue("DOOM-4994");
  pService->start();

  BLEAdvertising *pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  BLEDevice::startAdvertising();
}

void loop() {
  // Emit USB Serial verification payload when plugged into Central Server
  Serial.println("USB_SERIAL=ESP32-RELIC-01|KEY=DOOM-4994");
  delay(2000);
}
