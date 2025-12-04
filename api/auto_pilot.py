#!/usr/bin/env python3
"""
Système de pilotage automatique des prises
Version 7: Tout en HTTP - plus de problème asyncio
"""
import logging
from datetime import datetime, timedelta
from typing import Dict, Optional
import threading
import time
import urllib.request
import urllib.error
import json
import ssl

logger = logging.getLogger(__name__)

# UUIDs des prises Meross
MEROSS_UUIDS = {
    "meross1": "2309263185806551081648e1e9dc997f",
    "meross2": "2309266010397351081648e1e9dc9c20"
}

# État du pilotage automatique
auto_pilot_state = {
    "enabled": False,
    "mode": "manual",
    "last_update": None,
    "last_check": None,
    "plug_power_history": {},
    "managed_plugs": ["shelly0", "shelly1", "shelly2", "shelly3", "meross1", "meross2"],
    "config": {
        "min_surplus_to_enable": 50,
        "inactivity_timeout_minutes": 5,
        "check_interval_seconds": 30,
        "power_threshold_inactive": 2,
    },
    "actions_log": [],
    "debug_info": {}
}

_auto_pilot_thread = None
_should_run = False
_ssl_context = ssl.create_default_context()
_ssl_context.check_hostname = False
_ssl_context.verify_mode = ssl.CERT_NONE
BASE_URL = "http://127.0.0.1:8000"


def set_main_loop(loop):
    """Compatibilité - plus nécessaire avec HTTP"""
    logger.info("Auto-pilot: HTTP mode, boucle asyncio non utilisée")


def get_auto_pilot_status() -> Dict:
    return {
        "success": True,
        "enabled": auto_pilot_state["enabled"],
        "mode": auto_pilot_state["mode"],
        "last_update": auto_pilot_state["last_update"],
        "last_check": auto_pilot_state["last_check"],
        "config": auto_pilot_state["config"],
        "managed_plugs": auto_pilot_state["managed_plugs"],
        "recent_actions": auto_pilot_state["actions_log"][-10:],
        "timestamp": datetime.now().isoformat(),
        "debug_info": auto_pilot_state.get("debug_info", {})
    }


def set_auto_pilot_mode(enabled: bool) -> Dict:
    global _should_run
    
    auto_pilot_state["enabled"] = enabled
    auto_pilot_state["mode"] = "auto" if enabled else "manual"
    auto_pilot_state["last_update"] = datetime.now().isoformat()
    
    action = "activé" if enabled else "désactivé"
    log_action(f"Mode automatique {action}")
    
    if enabled:
        start_auto_pilot_thread()
    else:
        stop_auto_pilot_thread()
    
    logger.info(f"Pilotage automatique: {auto_pilot_state['mode']}")
    return get_auto_pilot_status()


def update_config(config: Dict) -> Dict:
    for key, value in config.items():
        if key in auto_pilot_state["config"]:
            auto_pilot_state["config"][key] = value
    auto_pilot_state["last_update"] = datetime.now().isoformat()
    return get_auto_pilot_status()


def log_action(message: str, plug_id: str = None, action_type: str = "info"):
    auto_pilot_state["actions_log"].append({
        "timestamp": datetime.now().isoformat(),
        "message": message,
        "plug_id": plug_id,
        "type": action_type
    })
    if len(auto_pilot_state["actions_log"]) > 100:
        auto_pilot_state["actions_log"] = auto_pilot_state["actions_log"][-50:]


def record_plug_power(plug_id: str, power: float):
    if plug_id not in auto_pilot_state["plug_power_history"]:
        auto_pilot_state["plug_power_history"][plug_id] = []
    
    history = auto_pilot_state["plug_power_history"][plug_id]
    history.append({"timestamp": datetime.now(), "power": power})
    if len(history) > 30:
        auto_pilot_state["plug_power_history"][plug_id] = history[-20:]


def check_plug_inactive(plug_id: str) -> bool:
    config = auto_pilot_state["config"]
    history = auto_pilot_state["plug_power_history"].get(plug_id, [])
    
    if len(history) < 5:
        return False
    
    timeout = timedelta(minutes=config["inactivity_timeout_minutes"])
    threshold = config["power_threshold_inactive"]
    cutoff = datetime.now() - timeout
    recent = [h for h in history if h["timestamp"] > cutoff]
    
    if len(recent) < 3:
        return False
    
    return all(h["power"] < threshold for h in recent)


def start_auto_pilot_thread():
    global _auto_pilot_thread, _should_run
    
    if _auto_pilot_thread and _auto_pilot_thread.is_alive():
        return
    
    _should_run = True
    _auto_pilot_thread = threading.Thread(target=_auto_pilot_loop, daemon=True)
    _auto_pilot_thread.start()
    logger.info("Thread auto-pilote démarré")


def stop_auto_pilot_thread():
    global _should_run
    _should_run = False
    logger.info("Arrêt du thread auto-pilote demandé")


def _auto_pilot_loop():
    global _should_run
    interval = auto_pilot_state["config"]["check_interval_seconds"]
    
    while _should_run:
        try:
            _check_and_act()
            auto_pilot_state["last_check"] = datetime.now().isoformat()
        except Exception as e:
            logger.error(f"Erreur auto-pilot: {e}")
            import traceback
            logger.error(traceback.format_exc())
        
        for _ in range(interval * 2):
            if not _should_run:
                break
            time.sleep(0.5)


def _http_get(url: str) -> Optional[dict]:
    """Requête HTTP GET avec SSL désactivé"""
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=5, context=_ssl_context) as response:
            return json.loads(response.read().decode())
    except Exception as e:
        logger.warning(f"HTTP GET {url}: {e}")
        return None


def _http_post(url: str) -> Optional[dict]:
    """Requête HTTP POST avec SSL désactivé"""
    try:
        req = urllib.request.Request(url, method='POST', data=b'')
        with urllib.request.urlopen(req, timeout=10, context=_ssl_context) as response:
            return json.loads(response.read().decode())
    except Exception as e:
        logger.warning(f"HTTP POST {url}: {e}")
        return None


def _get_energy_balance() -> Dict:
    """Récupère les bilans énergétiques via l'API interne"""
    result = {
        "pharma_balance": 0,
        "total_prod": 0,
        "total_conso": 0,
        "surplus_global": 0
    }
    
    data = _http_get(f"{BASE_URL}/api/maisons")
    if not data:
        return result
    
    maisons = data.get("maisons", [])
    
    for maison in maisons:
        prod = maison.get("production_wh", 0) or 0
        conso = maison.get("consommation_wh", 0) or 0
        result["total_prod"] += prod
        result["total_conso"] += conso
        
        # Maison 1 = Pharmacie
        if maison.get("id") == 1:
            result["pharma_balance"] = prod - conso
    
    result["surplus_global"] = result["total_prod"] - result["total_conso"]
    return result


def _get_all_plugs_status() -> Dict:
    """Récupère l'état de toutes les prises via HTTP"""
    plugs = {}
    
    # === Shelly ===
    try:
        from shelly_controller import shelly_controller
        for i in range(4):
            status = shelly_controller.get_switch_status(i)
            if status.get("success"):
                plugs[f"shelly{i}"] = {
                    "state": "on" if status.get("output", False) else "off",
                    "output": status.get("output", False),
                    "power": status.get("power_watts", 0)
                }
    except Exception as e:
        logger.warning(f"Erreur Shelly: {e}")
    
    # === Meross via HTTP ===
    for plug_id, uuid in MEROSS_UUIDS.items():
        try:
            data = _http_get(f"{BASE_URL}/api/meross/plugs/{uuid}/power")
            if data and data.get("success"):
                power = data.get("power_watts", 0)
                plugs[plug_id] = {
                    "state": "on" if power > 1 else "off",
                    "output": power > 1,
                    "power": power,
                    "uuid": uuid
                }
        except Exception as e:
            logger.warning(f"Erreur Meross HTTP {plug_id}: {e}")
    
    return plugs


def _check_and_act():
    # Récupérer les bilans énergétiques
    energy = _get_energy_balance()
    pharma_balance = energy["pharma_balance"]
    surplus_global = energy["surplus_global"]
    
    redistribution_enabled = True
    
    # Récupérer état des prises
    plugs_status = _get_all_plugs_status()
    config = auto_pilot_state["config"]
    
    # Debug info
    auto_pilot_state["debug_info"] = {
        "energy": energy,
        "plugs_count": len(plugs_status),
        "plugs_on": [p for p, info in plugs_status.items() if info.get("output", False)]
    }
    
    actions_taken = []
    
    for plug_id, plug_info in plugs_status.items():
        if plug_id not in auto_pilot_state["managed_plugs"]:
            continue
        
        is_on = plug_info.get("state") == "on" or plug_info.get("output", False)
        power = plug_info.get("power", 0)
        record_plug_power(plug_id, power)
        
        if is_on:
            # Vérifier inactivité
            if check_plug_inactive(plug_id):
                _turn_off_plug(plug_id, f"Inactivité (>5min à <{config['power_threshold_inactive']}W)")
                actions_taken.append(f"{plug_id}:inactif")
                continue
            
            # Vérifier déficit
            if not redistribution_enabled and pharma_balance < 0:
                _turn_off_plug(plug_id, f"Mode économie (déficit: {pharma_balance:.0f}W)")
                actions_taken.append(f"{plug_id}:economie")
                continue
            
            if redistribution_enabled and surplus_global < -100:
                _turn_off_plug(plug_id, f"Déficit global ({surplus_global:.0f}W)")
                actions_taken.append(f"{plug_id}:deficit")
                continue
            
            if pharma_balance < -50:
                _turn_off_plug(plug_id, f"Bilan pharmacie négatif ({pharma_balance:.0f}W)")
                actions_taken.append(f"{plug_id}:pharma")
                continue
    
    logger.info(f"Auto-check: pharma={pharma_balance:.0f}W, surplus={surplus_global:.0f}W, plugs_on={auto_pilot_state['debug_info']['plugs_on']}, actions={actions_taken}")


def _turn_off_plug(plug_id: str, reason: str):
    success = False
    
    if plug_id.startswith("shelly"):
        try:
            from shelly_controller import shelly_controller
            idx = int(plug_id.replace("shelly", ""))
            result = shelly_controller.turn_off(idx)
            success = result.get("success", False)
        except Exception as e:
            logger.error(f"Erreur extinction Shelly {plug_id}: {e}")
    
    elif plug_id.startswith("meross"):
        uuid = MEROSS_UUIDS.get(plug_id)
        if uuid:
            result = _http_post(f"{BASE_URL}/api/meross/plugs/{uuid}/off")
            success = result is not None and result.get("success", False)
    
    if success:
        logger.info(f"Prise {plug_id} éteinte: {reason}")
        log_action(f"Prise {plug_id} éteinte: {reason}", plug_id, "off")
    else:
        logger.warning(f"Échec extinction {plug_id}")


def _turn_on_plug(plug_id: str, reason: str):
    success = False
    
    if plug_id.startswith("shelly"):
        try:
            from shelly_controller import shelly_controller
            idx = int(plug_id.replace("shelly", ""))
            result = shelly_controller.turn_on(idx)
            success = result.get("success", False)
        except Exception as e:
            logger.error(f"Erreur allumage Shelly {plug_id}: {e}")
    
    elif plug_id.startswith("meross"):
        uuid = MEROSS_UUIDS.get(plug_id)
        if uuid:
            result = _http_post(f"{BASE_URL}/api/meross/plugs/{uuid}/on")
            success = result is not None and result.get("success", False)
    
    if success:
        logger.info(f"Prise {plug_id} allumée: {reason}")
        log_action(f"Prise {plug_id} allumée: {reason}", plug_id, "on")
    else:
        logger.warning(f"Échec allumage {plug_id}")
