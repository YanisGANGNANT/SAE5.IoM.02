#include <ESP8266WiFi.h>
#include <PubSubClient.h>


const char* ssid = "klem";
const char* password = "tpRT9025";


const char* mqtt_server = "192.168.1.2";
const uint16_t mqtt_port = 1883;
const char* mqtt_user = "admin";
const char* mqtt_pass = "tpRT9025";


WiFiClient espClient;
PubSubClient client(espClient);


const int potPin = A0;
const int ledPin = 2;  // GPIO2 - LED intégrée Raspberry Pi Pico W (active HIGH)


unsigned long lastMsg = 0;
const long interval = 1000;
bool statusOff = false;


void callback(char* topic, byte* payload, unsigned int length) {
  Serial.print("Message reçu [");
  Serial.print(topic);
  Serial.print("]: ");
  
  char message[length + 1];
  for (int i = 0; i < length; i++) {
    message[i] = (char)payload[i];
  }
  message[length] = '\0';
  Serial.println(message);
  
  if (strcmp(topic, "status") == 0) {
    if (strcmp(message, "0") == 0 || strcmp(message, "OFF") == 0) {
      statusOff = true;
      digitalWrite(ledPin, HIGH);  // LED ALLUMÉE (inversé)
      Serial.println("STATUS OFF - LED ALLUMÉE - POT=0");
    } else {
      statusOff = false;
      digitalWrite(ledPin, LOW);   // LED ÉTEINTE (inversé)
      Serial.println("STATUS ON - LED ÉTEINTE - POT=REEL");
    }
  }
}


void setup() {
  Serial.begin(115200);
  pinMode(ledPin, OUTPUT);
  digitalWrite(ledPin, LOW);  // LED éteinte au démarrage (Pico W)
  
  Serial.println("=== ESP8266/RP2040 POT + LED MQTT ===");
  
  setup_wifi();
  client.setServer(mqtt_server, mqtt_port);
  client.setCallback(callback);
  
  Serial.println("Setup OK");
}


void setup_wifi() {
  delay(10);
  Serial.print("WiFi ");
  Serial.println(ssid);
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);
  
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.println("WiFi OK: " + WiFi.localIP().toString());
}


void reconnect() {
  while (!client.connected()) {
    Serial.print("MQTT...");
    String clientId = "ESP8266-" + String(random(0xffff), HEX);
    
    if (client.connect(clientId.c_str(), mqtt_user, mqtt_pass)) {
      Serial.println("OK");
      client.subscribe("status");
      Serial.println("Abonné status");
    } else {
      Serial.print("rc=");
      Serial.println(client.state());
      delay(5000);
    }
  }
}


void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    setup_wifi();
  }
  
  if (!client.connected()) {
    reconnect();
  }
  client.loop();


  unsigned long now = millis();
  if (now - lastMsg > interval) {
    lastMsg = now;
    
    char payload[60];
    
    if (statusOff) {
      snprintf(payload, sizeof(payload), "{\"raw\":0,\"scaled\":0}");
      Serial.println("PUB: {\"raw\":0,\"scaled\":0} (OFF)");
    } else {
      int rawValue = analogRead(potPin);
      int scaledValue = map(rawValue, 0, 1023, 0, 6000);
      snprintf(payload, sizeof(payload), "{\"raw\":%d,\"scaled\":%d}", rawValue, scaledValue);
      Serial.print("PUB: raw=");
      Serial.print(rawValue);
      Serial.print(" scaled=");
      Serial.println(scaledValue);
    }
    
    client.publish("sensors/potentiometre", payload, true);
  }
}

