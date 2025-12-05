#!/usr/bin/env python3
"""
Contrôleur Meross pour SAE Solaire
Utilise la bibliothèque meross_iot pour contrôler les prises MSS310/MSS315
"""
import asyncio
import json
import logging
from typing import Optional, Dict, Any, List
from datetime import datetime

from meross_iot.http_api import MerossHttpClient
from meross_iot.manager import MerossManager

logger = logging.getLogger(__name__)

class MerossController:
    """Contrôleur singleton pour les prises Meross."""
    
    _instance = None
    _initialized = False
    
    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance
    
    def __init__(self):
        if MerossController._initialized:
            return
            
        self.http_client: Optional[MerossHttpClient] = None
        self.manager: Optional[MerossManager] = None
        self.devices: Dict[str, Any] = {}
        self.config: Dict[str, Any] = {}
        self.connected = False
        self._lock = asyncio.Lock()
        
        MerossController._initialized = True
    
    def load_config(self, config_path: str = "/home/yanis/sae_api/meross_config.json") -> bool:
        """Charge la configuration Meross depuis un fichier JSON."""
        try:
            with open(config_path, 'r') as f:
                self.config = json.load(f)
            
            if not self.config.get('email') or not self.config.get('password'):
                logger.warning("Configuration Meross incomplète: email ou password manquant")
                return False
            
            logger.info(f"Configuration Meross chargée depuis {config_path}")
            return True
        except FileNotFoundError:
            logger.error(f"Fichier de configuration non trouvé: {config_path}")
            return False
        except json.JSONDecodeError as e:
            logger.error(f"Erreur de parsing JSON: {e}")
            return False
    
    async def connect(self, force: bool = False) -> bool:
        """Établit la connexion au cloud Meross."""
        async with self._lock:
            # Si force=True ou si on est connecté mais sans devices, on reconnecte
            if self.connected and self.manager and len(self.devices) > 0 and not force:
                logger.info("Meross déjà connecté avec des devices")
                return True
            
            # Si on est "connecté" mais sans devices, on déconnecte d'abord
            if self.connected and len(self.devices) == 0:
                logger.info("Meross connecté mais sans devices, reconnexion...")
                try:
                    if self.manager:
                        self.manager.close()
                    if self.http_client:
                        await self.http_client.async_logout()
                except:
                    pass
                self.connected = False
                self.manager = None
                self.http_client = None
            
            if not self.config:
                if not self.load_config():
                    return False
            
            try:
                email = self.config.get('email')
                password = self.config.get('password')
                api_url = self.config.get('api_base_url', 'https://iotx-eu.meross.com')
                
                logger.info(f"Connexion à Meross cloud ({api_url})...")
                
                # Connexion HTTP
                self.http_client = await MerossHttpClient.async_from_user_password(
                    api_base_url=api_url,
                    email=email,
                    password=password
                )
                
                # Initialisation du manager
                self.manager = MerossManager(http_client=self.http_client)
                await self.manager.async_init()
                
                # Découverte des appareils
                await self.manager.async_device_discovery()
                
                # Récupérer tous les appareils
                devices = self.manager.find_devices()
                logger.info(f"Appareils découverts: {len(devices)}")
                
                self.devices = {}
                for dev in devices:
                    self.devices[dev.uuid] = dev
                    logger.info(f"  - {dev.name} ({dev.type}) UUID: {dev.uuid}")
                
                self.connected = True
                logger.info("Connexion Meross établie avec succès")
                return True
                
            except Exception as e:
                logger.error(f"Erreur de connexion Meross: {e}")
                self.connected = False
                return False
    
    async def disconnect(self):
        """Ferme la connexion Meross."""
        async with self._lock:
            try:
                if self.manager:
                    self.manager.close()
                if self.http_client:
                    await self.http_client.async_logout()
                self.connected = False
                self.devices = {}
                logger.info("Déconnexion Meross effectuée")
            except Exception as e:
                logger.error(f"Erreur lors de la déconnexion: {e}")
    
    def get_device(self, identifier: str) -> Optional[Any]:
        """
        Trouve un appareil par UUID ou nom.
        """
        # D'abord chercher par UUID exact
        if identifier in self.devices:
            return self.devices[identifier]
        
        # Puis chercher par nom (partiel)
        for dev in self.devices.values():
            if identifier.lower() in dev.name.lower():
                return dev
        
        return None
    
    async def turn_on(self, plug_id: str, channel: int = 0) -> Dict[str, Any]:
        """Allume une prise."""
        if not self.connected:
            success = await self.connect()
            if not success:
                return {"success": False, "error": "Impossible de se connecter à Meross"}
        
        device = self.get_device(plug_id)
        
        if not device:
            return {"success": False, "error": f"Appareil non trouvé: {plug_id}. Appareils disponibles: {list(self.devices.keys())}"}
        
        try:
            await device.async_turn_on(channel=channel)
            logger.info(f"Prise {device.name} allumée")
            return {
                "success": True,
                "plug_id": plug_id,
                "uuid": device.uuid,
                "name": device.name,
                "state": "on",
                "timestamp": datetime.now().isoformat()
            }
        except Exception as e:
            logger.error(f"Erreur allumage {plug_id}: {e}")
            return {"success": False, "error": str(e)}
    
    async def turn_off(self, plug_id: str, channel: int = 0) -> Dict[str, Any]:
        """Éteint une prise."""
        if not self.connected:
            success = await self.connect()
            if not success:
                return {"success": False, "error": "Impossible de se connecter à Meross"}
        
        device = self.get_device(plug_id)
        
        if not device:
            return {"success": False, "error": f"Appareil non trouvé: {plug_id}. Appareils disponibles: {list(self.devices.keys())}"}
        
        try:
            await device.async_turn_off(channel=channel)
            logger.info(f"Prise {device.name} éteinte")
            return {
                "success": True,
                "plug_id": plug_id,
                "uuid": device.uuid,
                "name": device.name,
                "state": "off",
                "timestamp": datetime.now().isoformat()
            }
        except Exception as e:
            logger.error(f"Erreur extinction {plug_id}: {e}")
            return {"success": False, "error": str(e)}
    
    async def get_power(self, plug_id: str, channel: int = 0) -> Dict[str, Any]:
        """Récupère la consommation électrique d'une prise."""
        if not self.connected:
            success = await self.connect()
            if not success:
                return {"success": False, "error": "Impossible de se connecter à Meross"}
        
        device = self.get_device(plug_id)
        
        if not device:
            return {"success": False, "error": f"Appareil non trouvé: {plug_id}"}
        
        try:
            # Vérifier si l'appareil supporte les mesures électriques
            if hasattr(device, 'async_get_instant_metrics'):
                metrics = await device.async_get_instant_metrics(channel=channel)
                return {
                    "success": True,
                    "plug_id": plug_id,
                    "uuid": device.uuid,
                    "name": device.name,
                    "power_watts": getattr(metrics, 'power', 0),
                    "voltage_volts": getattr(metrics, 'voltage', 0),
                    "current_amps": getattr(metrics, 'current', 0),
                    "timestamp": datetime.now().isoformat()
                }
            else:
                return {
                    "success": False,
                    "error": "Cet appareil ne supporte pas les mesures électriques"
                }
        except Exception as e:
            logger.error(f"Erreur lecture consommation {plug_id}: {e}")
            return {"success": False, "error": str(e)}
    
    async def get_status(self, plug_id: str) -> Dict[str, Any]:
        """Récupère l'état d'une prise (on/off)."""
        if not self.connected:
            success = await self.connect()
            if not success:
                return {"success": False, "error": "Impossible de se connecter à Meross"}
        
        device = self.get_device(plug_id)
        
        if not device:
            return {"success": False, "error": f"Appareil non trouvé: {plug_id}"}
        
        try:
            # Mettre à jour l'état
            await device.async_update()
            
            is_on = device.is_on() if hasattr(device, 'is_on') else None
            
            return {
                "success": True,
                "plug_id": plug_id,
                "uuid": device.uuid,
                "name": device.name,
                "online": device.online_status.name if hasattr(device, 'online_status') else "unknown",
                "state": "on" if is_on else "off" if is_on is not None else "unknown",
                "timestamp": datetime.now().isoformat()
            }
        except Exception as e:
            logger.error(f"Erreur status {plug_id}: {e}")
            return {"success": False, "error": str(e)}
    
    async def list_devices(self) -> List[Dict[str, Any]]:
        """Liste tous les appareils Meross."""
        if not self.connected:
            success = await self.connect()
            if not success:
                return []
        
        result = []
        for uuid, dev in self.devices.items():
            try:
                is_on = dev.is_on() if hasattr(dev, 'is_on') else None
                result.append({
                    "uuid": uuid,
                    "name": dev.name,
                    "type": dev.type,
                    "online": dev.online_status.name if hasattr(dev, 'online_status') else "unknown",
                    "state": "on" if is_on else "off" if is_on is not None else "unknown"
                })
            except Exception as e:
                result.append({
                    "uuid": uuid,
                    "name": dev.name,
                    "type": dev.type,
                    "error": str(e)
                })
        
        return result


# Instance globale
meross_controller = MerossController()
