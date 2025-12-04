#!/usr/bin/env python3
"""
Routes API pour le boitier Shelly Pro 4PM
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional
import logging
import mysql.connector

from shelly_controller import shelly_controller

logger = logging.getLogger(__name__)

# Créer le router
router = APIRouter(prefix="/api/shelly", tags=["shelly"])

# AUTO-CONNEXION au chargement du module
try:
    if not shelly_controller.connected:
        success = shelly_controller.connect()
        if success:
            logger.info("Shelly Pro 4PM auto-connecté au démarrage")
        else:
            logger.warning("Échec auto-connexion Shelly - connexion manuelle requise")
except Exception as e:
    logger.error(f"Erreur auto-connexion Shelly: {e}")

class ToggleRequest(BaseModel):
    state: bool  # True = on, False = off

# Config BDD
DB_CONFIG = {
    "host": "localhost",
    "user": "sae_solaire",
    "password": "SolaireSAE2024!",
}

def update_shelly_status_in_db(switch_id: int, status: str):
    """Met à jour le statut du switch Shelly dans la BDD"""
    try:
        conn = mysql.connector.connect(**DB_CONFIG, database="sae_solaire_maison1")
        cursor = conn.cursor()
        prise_nom = f"shelly_switch_{switch_id}"
        cursor.execute("""
            UPDATE prises SET status = %s, updated_at = NOW()
            WHERE nom = %s
        """, (status, prise_nom))
        conn.commit()
        affected = cursor.rowcount
        cursor.close()
        conn.close()
        if affected > 0:
            logger.info(f"BDD Shelly mise à jour: switch {switch_id} -> {status}")
        return affected > 0
    except Exception as e:
        logger.error(f"Erreur mise à jour BDD Shelly: {e}")
        return False

# ============================================
# ROUTES SHELLY
# ============================================

@router.get("/status")
async def get_shelly_status():
    """Vérifie l'état de la connexion Shelly."""
    # Tenter de reconnecter si déconnecté
    if not shelly_controller.connected:
        try:
            shelly_controller.connect()
        except:
            pass
    
    return {
        "connected": shelly_controller.connected,
        "device": shelly_controller.config.get("device", {}).get("name", "Shelly Pro 4PM"),
        "device_id": shelly_controller.config.get("device", {}).get("id", ""),
        "config_loaded": bool(shelly_controller.config)
    }

@router.post("/connect")
async def connect_shelly():
    """Établit la connexion MQTT au Shelly."""
    try:
        success = shelly_controller.connect()
        if success:
            return {
                "success": True,
                "message": "Connexion Shelly MQTT établie",
                "device": shelly_controller.config.get("device", {}).get("name")
            }
        else:
            return {
                "success": False,
                "error": "Échec de connexion MQTT. Vérifiez la config."
            }
    except Exception as e:
        logger.error(f"Erreur connexion Shelly: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/disconnect")
async def disconnect_shelly():
    """Ferme la connexion Shelly."""
    try:
        shelly_controller.disconnect()
        return {"success": True, "message": "Déconnexion effectuée"}
    except Exception as e:
        logger.error(f"Erreur déconnexion Shelly: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/switches")
async def get_all_switches():
    """Récupère l'état de tous les switches."""
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        result = shelly_controller.get_all_status()
        return result
    except Exception as e:
        logger.error(f"Erreur récupération switches: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/switches/{switch_id}")
async def get_switch_status(switch_id: int):
    """Récupère l'état d'un switch (0-3)."""
    if switch_id not in [0, 1, 2, 3]:
        raise HTTPException(status_code=400, detail="switch_id doit être 0, 1, 2 ou 3")
    
    try:
        result = shelly_controller.get_switch_status(switch_id)
        if result.get("success"):
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur status switch: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/switches/{switch_id}/on")
async def turn_on_switch(switch_id: int):
    """Allume un switch (0-3)."""
    if switch_id not in [0, 1, 2, 3]:
        raise HTTPException(status_code=400, detail="switch_id doit être 0, 1, 2 ou 3")
    
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        result = shelly_controller.turn_on(switch_id)
        if result.get("success"):
            update_shelly_status_in_db(switch_id, "on")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur allumage switch: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/switches/{switch_id}/off")
async def turn_off_switch(switch_id: int):
    """Éteint un switch (0-3)."""
    if switch_id not in [0, 1, 2, 3]:
        raise HTTPException(status_code=400, detail="switch_id doit être 0, 1, 2 ou 3")
    
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        result = shelly_controller.turn_off(switch_id)
        if result.get("success"):
            update_shelly_status_in_db(switch_id, "off")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur extinction switch: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/switches/{switch_id}/toggle")
async def toggle_switch(switch_id: int, request: ToggleRequest):
    """Toggle un switch (on/off basé sur state)."""
    if switch_id not in [0, 1, 2, 3]:
        raise HTTPException(status_code=400, detail="switch_id doit être 0, 1, 2 ou 3")
    
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        if request.state:
            result = shelly_controller.turn_on(switch_id)
        else:
            result = shelly_controller.turn_off(switch_id)
        
        if result.get("success"):
            update_shelly_status_in_db(switch_id, "on" if request.state else "off")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur toggle switch: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/switches/{switch_id}/power")
async def get_switch_power(switch_id: int):
    """Récupère la consommation d'un switch."""
    if switch_id not in [0, 1, 2, 3]:
        raise HTTPException(status_code=400, detail="switch_id doit être 0, 1, 2 ou 3")
    
    try:
        result = shelly_controller.get_power(switch_id)
        if result.get("success"):
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur lecture power: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/power")
async def get_total_power():
    """Récupère la consommation totale de tous les switches."""
    try:
        result = shelly_controller.get_total_power()
        return result
    except Exception as e:
        logger.error(f"Erreur lecture power total: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/all/on")
async def turn_all_on():
    """Allume tous les switches."""
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        result = shelly_controller.turn_all_on()
        if result.get("success"):
            for i in range(4):
                update_shelly_status_in_db(i, "on")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur all on: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/all/off")
async def turn_all_off():
    """Éteint tous les switches."""
    # Auto-reconnexion si besoin
    if not shelly_controller.connected:
        shelly_controller.connect()
    
    try:
        result = shelly_controller.turn_all_off()
        if result.get("success"):
            for i in range(4):
                update_shelly_status_in_db(i, "off")
            return result
        else:
            raise HTTPException(status_code=400, detail=result.get("error"))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erreur all off: {e}")
        raise HTTPException(status_code=500, detail=str(e))
