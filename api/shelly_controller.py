#!/usr/bin/env python3
"""
Contrôleur pour Shelly Pro 4PM via MQTT
Avec reconnexion automatique
"""
import json
import logging
import threading
import time
from datetime import datetime
from typing import Dict, Optional, Any
import paho.mqtt.client as mqtt

logger = logging.getLogger(__name__)

class ShellyController:
    """Contrôleur pour communiquer avec Shelly Pro 4PM via MQTT"""
    
    def __init__(self, config_path: str = "/home/yanis/sae_api/shelly_config.json"):
        self.config: Dict = {}
        self.mqtt_client: Optional[mqtt.Client] = None
        self.connected = False
        self.config_path = config_path
        self._reconnect_thread = None
        self._should_reconnect = True
        
        # Données des switches (4 sorties sur le Pro 4PM)
        self.switches_data: Dict[int, Dict] = {
            0: {"id": 0, "output": False, "apower": 0.0, "aenergy": {"total": 0.0, "by_minute": []}, "timestamp": None},
            1: {"id": 1, "output": False, "apower": 0.0, "aenergy": {"total": 0.0, "by_minute": []}, "timestamp": None},
            2: {"id": 2, "output": False, "apower": 0.0, "aenergy": {"total": 0.0, "by_minute": []}, "timestamp": None},
            3: {"id": 3, "output": False, "apower": 0.0, "aenergy": {"total": 0.0, "by_minute": []}, "timestamp": None},
        }
        
        # Compteur pour les IDs de requêtes RPC
        self.rpc_id = 700
        
        # Charger la config
        self.load_config()
    
    def load_config(self):
        """Charge la configuration depuis le fichier JSON"""
        try:
            with open(self.config_path, 'r') as f:
                self.config = json.load(f)
            logger.info(f"Config Shelly chargée: {self.config_path}")
        except FileNotFoundError:
            logger.warning(f"Config Shelly non trouvée: {self.config_path}")
            self.config = {
                "mqtt": {
                    "host": "192.168.1.2",
                    "port": 1883,
                    "username": "admin",
                    "password": "tpRT9025",
                    "topic_prefix": "test"
                },
                "device": {
                    "id": "shellypro4pm-0cb815fb39fc",
                    "ip": "192.168.1.143",
                    "name": "Shelly Pro 4PM"
                }
            }
        except Exception as e:
            logger.error(f"Erreur chargement config Shelly: {e}")
    
    def _on_connect(self, client, userdata, flags, rc):
        """Callback connexion MQTT"""
        if rc == 0:
            self.connected = True
            logger.info("Shelly MQTT connecté")
            # S'abonner aux topics du Shelly
            device_id = self.config.get("device", {}).get("id", "shellypro4pm-0cb815fb39fc")
            # Topics Shelly Gen2 standard
            client.subscribe(f"{device_id}/events/rpc")
            client.subscribe(f"{device_id}/status/#")
            logger.info(f"Abonné aux topics Shelly: {device_id}/events/rpc, {device_id}/status/#")
        else:
            self.connected = False
            logger.error(f"Shelly MQTT connexion échouée: {rc}")
    
    def _on_disconnect(self, client, userdata, rc):
        """Callback déconnexion MQTT - tente reconnexion"""
        self.connected = False
        if rc != 0:
            logger.warning(f"Shelly MQTT déconnecté inattendu: {rc}, tentative reconnexion...")
            self._schedule_reconnect()
        else:
            logger.info("Shelly MQTT déconnecté proprement")
    
    def _schedule_reconnect(self):
        """Planifie une reconnexion dans un thread séparé"""
        if self._reconnect_thread and self._reconnect_thread.is_alive():
            return  # Reconnexion déjà en cours
        
        def reconnect_worker():
            retry_count = 0
            max_retries = 5
            while self._should_reconnect and not self.connected and retry_count < max_retries:
                retry_count += 1
                time.sleep(2)  # Attendre 2 secondes avant retry
                logger.info(f"Shelly MQTT reconnexion tentative {retry_count}/{max_retries}...")
                try:
                    if self.mqtt_client:
                        self.mqtt_client.reconnect()
                        time.sleep(1)
                        if self.connected:
                            logger.info("Shelly MQTT reconnecté avec succès")
                            break
                except Exception as e:
                    logger.error(f"Erreur reconnexion Shelly: {e}")
        
        self._reconnect_thread = threading.Thread(target=reconnect_worker, daemon=True)
        self._reconnect_thread.start()
    
    def _on_message(self, client, userdata, msg):
        """Callback réception message MQTT"""
        try:
            payload = msg.payload.decode()
            data = json.loads(payload)
            
            # Parser les notifications de status
            if data.get("method") == "NotifyStatus":
                params = data.get("params", {})
                
                # Chercher les données de switch
                for i in range(4):
                    switch_key = f"switch:{i}"
                    if switch_key in params:
                        switch_data = params[switch_key]
                        self._update_switch_data(i, switch_data)
            
            # Parser les réponses RPC
            elif "result" in data:
                logger.info(f"Shelly RPC réponse: {data}")
                
        except json.JSONDecodeError:
            logger.debug(f"Message non-JSON reçu: {msg.payload}")
        except Exception as e:
            logger.error(f"Erreur parsing message Shelly: {e}")
    
    def _update_switch_data(self, switch_id: int, data: Dict):
        """Met à jour les données d'un switch"""
        timestamp = datetime.now().isoformat()
        
        if "output" in data:
            self.switches_data[switch_id]["output"] = data["output"]
        
        if "apower" in data:
            self.switches_data[switch_id]["apower"] = data["apower"]
        
        if "aenergy" in data:
            self.switches_data[switch_id]["aenergy"] = data["aenergy"]
        
        if "ret_aenergy" in data:
            self.switches_data[switch_id]["ret_aenergy"] = data["ret_aenergy"]
        
        self.switches_data[switch_id]["timestamp"] = timestamp
        logger.debug(f"Switch {switch_id} mis à jour: power={self.switches_data[switch_id]['apower']}W")
    
    def connect(self) -> bool:
        """Établit la connexion MQTT"""
        try:
            # Si déjà connecté, ne pas reconnecter
            if self.connected and self.mqtt_client:
                return True
            
            mqtt_config = self.config.get("mqtt", {})
            
            # Créer un nouveau client avec un ID unique
            client_id = f"sae_shelly_{int(time.time())}"
            self.mqtt_client = mqtt.Client(client_id=client_id)
            self.mqtt_client.on_connect = self._on_connect
            self.mqtt_client.on_disconnect = self._on_disconnect
            self.mqtt_client.on_message = self._on_message
            
            # Authentification
            username = mqtt_config.get("username")
            password = mqtt_config.get("password")
            if username and password:
                self.mqtt_client.username_pw_set(username, password)
            
            # Connexion
            host = mqtt_config.get("host", "192.168.1.2")
            port = mqtt_config.get("port", 1883)
            
            self.mqtt_client.connect(host, port, 60)
            self.mqtt_client.loop_start()
            
            # Attendre la connexion
            for _ in range(10):  # Attendre jusqu'à 5 secondes
                if self.connected:
                    break
                time.sleep(0.5)
            
            return self.connected
        except Exception as e:
            logger.error(f"Erreur connexion Shelly MQTT: {e}")
            return False
    
    def ensure_connected(self) -> bool:
        """S'assure que la connexion est établie, reconnecte si nécessaire"""
        if not self.connected or not self.mqtt_client:
            logger.info("Shelly MQTT non connecté, tentative de connexion...")
            return self.connect()
        return True
    
    def disconnect(self):
        """Ferme la connexion MQTT"""
        self._should_reconnect = False
        if self.mqtt_client:
            self.mqtt_client.loop_stop()
            self.mqtt_client.disconnect()
            self.connected = False
            logger.info("Shelly MQTT déconnecté")
    
    def _get_next_rpc_id(self) -> int:
        """Génère un ID unique pour les requêtes RPC"""
        self.rpc_id += 1
        return self.rpc_id
    
    def _send_rpc(self, method: str, params: Dict) -> bool:
        """Envoie une commande RPC via MQTT"""
        # S'assurer qu'on est connecté
        if not self.ensure_connected():
            logger.error("Impossible de se connecter au MQTT pour Shelly")
            return False
        
        # Le Shelly écoute sur test/rpc (configuré dans topic_prefix)
        topic_prefix = self.config.get("mqtt", {}).get("topic_prefix", "test")
        topic = f"{topic_prefix}/rpc"
        
        payload = {
            "id": self._get_next_rpc_id(),
            "src": "sae_api",
            "method": method,
            "params": params
        }
        
        try:
            result = self.mqtt_client.publish(topic, json.dumps(payload), qos=1)
            result.wait_for_publish(timeout=2)
            logger.info(f"Shelly RPC envoyé sur {topic}: {method} -> {params}")
            return True
        except Exception as e:
            logger.error(f"Erreur publication MQTT Shelly: {e}")
            return False
    
    def _fetch_switch_status_http(self, switch_id: int) -> Optional[Dict]:
        """Récupère le status d'un switch via HTTP (plus fiable que MQTT pour les lectures)"""
        import requests
        try:
            device_ip = self.config.get("device", {}).get("ip", "192.168.1.143")
            url = f"http://{device_ip}/rpc/Switch.GetStatus?id={switch_id}"
            response = requests.get(url, timeout=5)
            if response.status_code == 200:
                data = response.json()
                # Mettre à jour les données locales
                self._update_switch_data(switch_id, data)
                return data
            else:
                logger.warning(f"HTTP Shelly switch {switch_id}: status {response.status_code}")
                return None
        except Exception as e:
            logger.error(f"Erreur HTTP Shelly switch {switch_id}: {e}")
            return None
    
    def _fetch_all_switches_http(self) -> bool:
        """Récupère le status de tous les switches via HTTP"""
        success = True
        for i in range(4):
            result = self._fetch_switch_status_http(i)
            if result is None:
                success = False
        return success
    
    def set_switch(self, switch_id: int, on: bool) -> Dict:
        """Allume ou éteint un switch"""
        if switch_id not in [0, 1, 2, 3]:
            return {"success": False, "error": "switch_id doit être 0, 1, 2 ou 3"}
        
        success = self._send_rpc("Switch.Set", {"id": switch_id, "on": on})
        
        if success:
            # Mettre à jour l'état local
            self.switches_data[switch_id]["output"] = on
            self.switches_data[switch_id]["timestamp"] = datetime.now().isoformat()
            
            return {
                "success": True,
                "switch_id": switch_id,
                "state": "on" if on else "off",
                "timestamp": datetime.now().isoformat()
            }
        else:
            return {"success": False, "error": "Échec envoi commande MQTT"}
    
    def turn_on(self, switch_id: int) -> Dict:
        """Allume un switch"""
        return self.set_switch(switch_id, True)
    
    def turn_off(self, switch_id: int) -> Dict:
        """Éteint un switch"""
        return self.set_switch(switch_id, False)
    
    def turn_all_on(self) -> Dict:
        """Allume tous les switches"""
        results = []
        for i in range(4):
            result = self.turn_on(i)
            results.append(result)
        return {"success": True, "results": results}
    
    def turn_all_off(self) -> Dict:
        """Éteint tous les switches"""
        results = []
        for i in range(4):
            result = self.turn_off(i)
            results.append(result)
        return {"success": True, "results": results}
    
    def get_switch_status(self, switch_id: int) -> Dict:
        """Récupère le status d'un switch"""
        if switch_id not in [0, 1, 2, 3]:
            return {"success": False, "error": "switch_id doit être 0, 1, 2 ou 3"}
        
        # Récupérer les données fraîches via HTTP
        self._fetch_switch_status_http(switch_id)
        
        data = self.switches_data[switch_id]
        config_switches = self.config.get("device", {}).get("switches", {})
        switch_config = config_switches.get(str(switch_id), {})
        
        return {
            "success": True,
            "switch_id": switch_id,
            "name": switch_config.get("name", f"Switch {switch_id}"),
            "description": switch_config.get("description", ""),
            "output": data["output"],
            "state": "on" if data["output"] else "off",
            "power_watts": data["apower"],
            "energy": data["aenergy"],
            "timestamp": data["timestamp"]
        }
    
    def get_all_status(self) -> Dict:
        """Récupère le status de tous les switches"""
        # Récupérer les données fraîches via HTTP pour tous les switches
        self._fetch_all_switches_http()
        
        switches = []
        total_power = 0.0
        
        for i in range(4):
            status = self.get_switch_status(i)
            if status.get("success"):
                switches.append(status)
                total_power += status.get("power_watts", 0) or 0
        
        return {
            "success": True,
            "device": self.config.get("device", {}).get("name", "Shelly Pro 4PM"),
            "device_id": self.config.get("device", {}).get("id", ""),
            "connected": self.connected,
            "switches": switches,
            "total_power_watts": total_power,
            "timestamp": datetime.now().isoformat()
        }
    
    def get_power(self, switch_id: int) -> Dict:
        """Récupère la consommation d'un switch"""
        if switch_id not in [0, 1, 2, 3]:
            return {"success": False, "error": "switch_id doit être 0, 1, 2 ou 3"}
        
        # Récupérer les données fraîches via HTTP
        self._fetch_switch_status_http(switch_id)
        
        data = self.switches_data[switch_id]
        
        return {
            "success": True,
            "switch_id": switch_id,
            "power_watts": data["apower"],
            "energy_wh": data["aenergy"].get("total", 0),
            "energy_by_minute": data["aenergy"].get("by_minute", []),
            "timestamp": data["timestamp"]
        }
    
    def get_total_power(self) -> Dict:
        """Récupère la consommation totale de tous les switches"""
        # Récupérer les données fraîches via HTTP pour tous les switches
        self._fetch_all_switches_http()
        
        total_power = 0.0
        total_energy = 0.0
        details = []
        
        for i in range(4):
            data = self.switches_data[i]
            power = data["apower"] or 0
            energy = data["aenergy"].get("total", 0) or 0
            total_power += power
            total_energy += energy
            details.append({
                "switch_id": i,
                "power_watts": power,
                "energy_wh": energy
            })
        
        return {
            "success": True,
            "total_power_watts": total_power,
            "total_energy_wh": total_energy,
            "switches": details,
            "timestamp": datetime.now().isoformat()
        }


# Instance globale du contrôleur
shelly_controller = ShellyController()
