#!/usr/bin/env python3
"""
Routes API pour les prises Meross
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional
import logging
import traceback

import mysql.connector
# Import du contrôleur
from meross_controller import meross_controller

logger = logging.getLogger(__name__)

# Créer le router
router = APIRouter(prefix="/api/meross", tags=["meross"])

class ToggleRequest(BaseModel):
    state: bool  # True = on, False = off

class ConfigRequest(BaseModel):
    email: str
    password: str
    api_base_url: Optional[str] = "https://iotx-eu.meross.com"

# ============================================
# ROUTES MEROSS
# ============================================

@router.get("/status")
async def get_meross_status():
    """Vérifie l'état de la connexion Meross."""
    return {
        "connected": meross_controller.connected,
        "devices_count": len(meross_controller.devices),
        "config_loaded": bool(meross_controller.config)
    }

@router.post("/connect")
async def connect_meross():
    """Établit la connexion au cloud Meross."""
    try:
        success = await meross_controller.connect()
        if success:
            devices = await meross_controller.list_devices()
            return {
                "success": True,
                "message": "Connexion Meross établie",
                "devices": devices
            }
        else:
            return {
                "success": False,
                "error": "Échec de connexion. Vérifiez les credentials dans meross_config.json"
            }
    except Exception as e:
        logger.error(f"Erreur connexion Meross: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/disconnect")
async def disconnect_meross():
    """Ferme la connexion Meross."""
    try:
        await meross_controller.disconnect()
        return {"success": True, "message": "Déconnexion effectuée"}
    except Exception as e:
        logger.error(f"Erreur déconnexion Meross: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/devices")
async def list_meross_devices():
    """Liste tous les appareils Meross découverts."""
    try:
        devices = await meross_controller.list_devices()
        return {
            "success": True,
            "count": len(devices),
            "devices": devices
        }
    except Exception as e:
        logger.error(f"Erreur liste devices: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/plugs/{plug_id}")
async def get_plug_status(plug_id: str):
    """
    Récupère l'état d'une prise Meross.
    plug_id: meross_130, meross_132, ou le nom de la prise
    """
    try:
        result = await meross_controller.get_status(plug_id)
        if result.get("success"):
            update_plug_status_in_db(plug_id, "on")
            return result
        else:
            raise HTTPException(status_code=404, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur status plug: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/plugs/{plug_id}/on")
async def turn_on_plug(plug_id: str):
    """
    Allume une prise Meross.
    plug_id: meross_130, meross_132, ou le nom de la prise
    """
    try:
        result = await meross_controller.turn_on(plug_id)
        if result.get("success"):
            update_plug_status_in_db(plug_id, "on")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur allumage plug: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/plugs/{plug_id}/off")
async def turn_off_plug(plug_id: str):
    """
    Éteint une prise Meross.
    plug_id: meross_130, meross_132, ou le nom de la prise
    """
    # DEBUG: Log avec stack trace pour tracer qui appelle cette fonction
    logger.warning(f"=== MEROSS OFF CALLED: {plug_id} === Stack: " + str(traceback.format_stack()[-5:-1]))
    try:
        result = await meross_controller.turn_off(plug_id)
        if result.get("success"):
            update_plug_status_in_db(plug_id, "off")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur extinction plug: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/plugs/{plug_id}/toggle")
async def toggle_plug(plug_id: str, request: ToggleRequest):
    """
    Toggle une prise Meross (on/off basé sur le state).
    plug_id: meross_130, meross_132, ou le nom de la prise
    """
    try:
        if request.state:
            result = await meross_controller.turn_on(plug_id)
        else:
            result = await meross_controller.turn_off(plug_id)
        
        if result.get("success"):
            update_plug_status_in_db(plug_id, "on" if request.state else "off")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur toggle plug: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/plugs/{plug_id}/power")
async def get_plug_power(plug_id: str):
    """
    Récupère la consommation électrique d'une prise Meross.
    plug_id: meross_130, meross_132, ou le nom de la prise
    
    Retourne:
    - power_watts: Puissance en watts
    - voltage_volts: Tension en volts
    - current_amps: Courant en ampères
    """
    try:
        result = await meross_controller.get_power(plug_id)
        if result.get("success"):
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur lecture power: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/config")
async def update_meross_config(request: ConfigRequest):
    """
    Met à jour la configuration Meross (email, password).
    Ceci sauvegarde dans meross_config.json et reconnecte.
    """
    import json
    
    try:
        # Charger la config existante
        config_path = "/home/yanis/sae_api/meross_config.json"
        try:
            with open(config_path, 'r') as f:
                config = json.load(f)
        except:
            config = {"plugs": {}}
        
        # Mettre à jour
        config["email"] = request.email
        config["password"] = request.password
        config["api_base_url"] = request.api_base_url
        
        # Sauvegarder
        with open(config_path, 'w') as f:
            json.dump(config, f, indent=4)
        
        # Déconnecter l'ancienne connexion
        if meross_controller.connected:
            await meross_controller.disconnect()
        
        # Recharger la config
        meross_controller.config = {}
        meross_controller.load_config(config_path)
        
        # Reconnecter
        success = await meross_controller.connect()
        
        if success:
            devices = await meross_controller.list_devices()
            return {
                "success": True,
                "message": "Configuration mise à jour et connexion établie",
                "devices": devices
            }
        else:
            return {
                "success": False,
                "error": "Configuration sauvegardée mais connexion échouée"
            }
    except Exception as e:
        logger.error(f"Erreur config Meross: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# ============================================
# CONFIGURATION BDD
# ============================================
DB_CONFIG = {
    "host": "localhost",
    "user": "sae_solaire",
    "password": "SolaireSAE2024!",
}

def update_plug_status_in_db(plug_id: str, status: str):
    """Met à jour le statut de la prise dans la BDD"""
    try:
        conn = mysql.connector.connect(**DB_CONFIG, database="sae_solaire_maison1")
        cursor = conn.cursor()
        
        # Trouver par nom ou UUID
        cursor.execute("""
            UPDATE prises SET status = %s, updated_at = NOW()
            WHERE nom = %s OR meross_uuid = %s
        """, (status, plug_id, plug_id))
        
        conn.commit()
        affected = cursor.rowcount
        cursor.close()
        conn.close()
        
        if affected > 0:
            logger.info(f"BDD Meross mise à jour: {plug_id} -> {status}")
        return affected > 0
    except Exception as e:
        logger.error(f"Erreur mise à jour BDD Meross: {e}")
        return False
