#!/usr/bin/env python3
"""
SAE Solaire - API Backend FastAPI
Connecte le frontend aux données MySQL et MQTT
"""
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import mysql.connector
from mysql.connector import pooling
import json
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any
import asyncio
import paho.mqtt.client as mqtt
from contextlib import asynccontextmanager
import logging

# Import des routes Meross
try:
    from meross_routes import router as meross_router
    MEROSS_AVAILABLE = True
except ImportError as e:
    MEROSS_AVAILABLE = False
    print(f"Meross routes non disponibles: {e}")

# Import des routes Shelly
try:
    from shelly_routes import router as shelly_router
    SHELLY_AVAILABLE = True
except ImportError as e:
    SHELLY_AVAILABLE = False
    print(f"Shelly routes non disponibles: {e}")

# Import des routes Prises
try:
    from prises_routes import router as prises_router
    PRISES_AVAILABLE = True
except ImportError as e:
    PRISES_AVAILABLE = False
    print(f"Prises routes non disponibles: {e}")
# Import des routes Auth
try:
    from auth_routes import router as auth_router
    AUTH_AVAILABLE = True
except ImportError as e:
    AUTH_AVAILABLE = False
    print(f"Auth routes non disponibles: {e}")


# Import du module de pilotage automatique
try:
    from auto_pilot import (
        get_auto_pilot_status, set_auto_pilot_mode, update_config as update_auto_config,
        auto_pilot_state, record_plug_power
    )
    AUTO_PILOT_AVAILABLE = True
except ImportError as e:
    AUTO_PILOT_AVAILABLE = False
    print(f"Auto-pilot non disponible: {e}")

# Configuration logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# Configuration DB
DB_CONFIG = {
    "host": "localhost",
    "user": "sae_solaire",
    "password": "SolaireSAE2024!",
    "pool_name": "sae_pool",
    "pool_size": 5
}

# Configuration MQTT
MQTT_CONFIG = {
    "host": "192.168.1.2",
    "port": 1883,
    "topic_potentiometre": "sensors/potentiometre"
}

# Pool de connexions DB
db_pool = None
mqtt_client = None
mqtt_data = {"potentiometre": 0, "last_update": None}
websocket_clients: List[WebSocket] = []

# Données ESP8266
esp_data = {
    "potentiometre": {
        "raw": 0,
        "scaled": 0,
        "timestamp": None,
        "history": []
    }
}

# État ESP pour contrôle on/off
esp_power_state = "on"

def get_db_connection(database: str = "sae_solaire_global"):
    """Retourne une connexion depuis le pool."""
    return mysql.connector.connect(
        host=DB_CONFIG["host"],
        user=DB_CONFIG["user"],
        password=DB_CONFIG["password"],
        database=database
    )

# MQTT Callbacks
def on_mqtt_connect(client, userdata, flags, rc):
    if rc == 0:
        logger.info("MQTT connecté")
        client.subscribe(MQTT_CONFIG["topic_potentiometre"])
        client.subscribe("sensors/#")
    else:
        logger.error(f"MQTT connexion échouée: {rc}")

def on_mqtt_message(client, userdata, msg):
    global mqtt_data, esp_data
    try:
        payload = msg.payload.decode()
        logger.info(f"MQTT reçu: {msg.topic} -> {payload}")
        
        if msg.topic == MQTT_CONFIG["topic_potentiometre"]:
            timestamp = datetime.now().isoformat()
            try:
                # Essayer de parser le JSON de l'ESP: {"raw":xxx,"scaled":xxx}
                data = json.loads(payload)
                raw = data.get("raw", 0)
                scaled = data.get("scaled", 0)
                
                # Mettre à jour esp_data
                esp_data["potentiometre"]["raw"] = raw
                esp_data["potentiometre"]["scaled"] = scaled
                esp_data["potentiometre"]["timestamp"] = timestamp
                
                # Ajouter à l'historique
                esp_data["potentiometre"]["history"].append({
                    "raw": raw,
                    "scaled": scaled,
                    "timestamp": timestamp,
                    "source": "esp8266"
                })
                
                # Garder seulement les 60 dernières valeurs
                if len(esp_data["potentiometre"]["history"]) > 60:
                    esp_data["potentiometre"]["history"] = esp_data["potentiometre"]["history"][-60:]
                
                # Mettre à jour mqtt_data pour compatibilité
                mqtt_data["potentiometre"] = scaled
                mqtt_data["last_update"] = timestamp
                
                logger.info(f"ESP data: raw={raw}, scaled={scaled}W")
                
            except json.JSONDecodeError:
                # Fallback pour valeur simple (non-JSON)
                try:
                    value = float(payload)
                    mqtt_data["potentiometre"] = value
                    mqtt_data["last_update"] = timestamp
                except ValueError:
                    mqtt_data["potentiometre"] = payload
                    mqtt_data["last_update"] = timestamp
    except Exception as e:
        logger.error(f"Erreur MQTT message: {e}")

def setup_mqtt():
    global mqtt_client
    try:
        mqtt_client = mqtt.Client(client_id="sae_api_backend")
        mqtt_client.on_connect = on_mqtt_connect
        mqtt_client.on_message = on_mqtt_message
        mqtt_client.username_pw_set("admin", "tpRT9025")
        mqtt_client.connect(MQTT_CONFIG["host"], MQTT_CONFIG["port"], 60)
        mqtt_client.loop_start()
        logger.info("MQTT démarré")
    except Exception as e:
        logger.error(f"Erreur MQTT setup: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    setup_mqtt()
    # Auto-connexion Meross
    try:
        from meross_controller import meross_controller
        import asyncio
        asyncio.create_task(meross_controller.connect())
        # Enregistrer la boucle pour auto_pilot
        from auto_pilot import set_main_loop
        set_main_loop(asyncio.get_running_loop())
        logger.info("Meross auto-connexion lancée")
    except Exception as e:
        logger.warning(f"Meross auto-connexion: {e}")
    logger.info("API démarrée")
    yield
    # Shutdown
    if mqtt_client:
        mqtt_client.loop_stop()
        mqtt_client.disconnect()
    logger.info("API arrêtée")

# Création de l'application
app = FastAPI(
    title="SAE Solaire API",
    description="API pour le tableau de bord énergétique Smart Solar Grid",
    version="1.0.0",
    lifespan=lifespan
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Enregistrer les routes Meross
if MEROSS_AVAILABLE:
    app.include_router(meross_router)
    print("Routes Meross enregistrées")

# Enregistrer les routes Shelly
if SHELLY_AVAILABLE:
    app.include_router(shelly_router)
    print("Routes Shelly enregistrées")

# Enregistrer les routes Prises
if PRISES_AVAILABLE:
    app.include_router(prises_router)
    print("Routes Prises enregistrées")

# Enregistrer les routes Auth
if AUTH_AVAILABLE:
    app.include_router(auth_router)
    print("Routes Auth enregistrées")



# ============================================
# ROUTES API
# ============================================

@app.get("/")
async def root():
    return {"status": "ok", "message": "SAE Solaire API", "version": "1.0.0"}

@app.get("/api/health")
async def health():
    """Vérification de santé de l'API."""
    mqtt_status = "connected" if mqtt_client and mqtt_client.is_connected() else "disconnected"
    return {
        "status": "healthy",
        "mqtt": mqtt_status,
        "timestamp": datetime.now().isoformat()
    }

# ============================================
# MAISONS / SITES
# ============================================

@app.get("/api/maisons")
async def get_maisons():
    """Liste toutes les maisons avec leur état actuel (lecture directe des tables)."""
    conn_global = get_db_connection("sae_solaire_global")
    cursor_global = conn_global.cursor(dictionary=True)
    
    try:
        # Récupérer la liste des maisons
        cursor_global.execute("SELECT id, nom, description, db_name FROM maisons")
        maisons_base = cursor_global.fetchall()
        
        maisons = []
        for m in maisons_base:
            maison_id = m["id"]
            db_name = f"sae_solaire_maison{maison_id}"
            
            try:
                conn_maison = get_db_connection(db_name)
                cursor_maison = conn_maison.cursor(dictionary=True)
                
                # Récupérer la dernière production
                cursor_maison.execute("""
                    SELECT heure, dc_input_power_w as production_wh
                    FROM production ORDER BY heure DESC LIMIT 1
                """)
                prod = cursor_maison.fetchone()
                
                # Récupérer la dernière consommation
                cursor_maison.execute("""
                    SELECT heure, puissance_w as consommation_wh
                    FROM consommation ORDER BY heure DESC LIMIT 1
                """)
                conso = cursor_maison.fetchone()
                
                cursor_maison.close()
                conn_maison.close()
                
                production_wh = float(prod["production_wh"]) if prod and prod["production_wh"] else 0.0
                consommation_wh = float(conso["consommation_wh"]) if conso and conso["consommation_wh"] else 0.0
                heure = prod["heure"] if prod else (conso["heure"] if conso else None)
                
                maisons.append({
                    "id": maison_id,
                    "nom": m["nom"],
                    "description": m["description"],
                    "db_name": m["db_name"],
                    "heure": heure.isoformat() if heure else None,
                    "est_connectee": True,
                    "production_wh": production_wh,
                    "consommation_wh": consommation_wh,
                    "bilan_wh": production_wh - consommation_wh
                })
            except Exception as e:
                logger.warning(f"Erreur lecture maison {maison_id}: {e}")
                maisons.append({
                    "id": maison_id,
                    "nom": m["nom"],
                    "description": m["description"],
                    "db_name": m["db_name"],
                    "heure": None,
                    "est_connectee": False,
                    "production_wh": 0.0,
                    "consommation_wh": 0.0,
                    "bilan_wh": 0.0
                })
        
        return {"maisons": maisons}
    finally:
        cursor_global.close()
        conn_global.close()

@app.get("/api/maisons/{maison_id}")
async def get_maison(maison_id: int):
    """Détails d'une maison spécifique."""
    conn = get_db_connection("sae_solaire_global")
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT * FROM maisons WHERE id = %s", (maison_id,))
        maison = cursor.fetchone()
        if not maison:
            raise HTTPException(status_code=404, detail="Maison non trouvée")
        
        # Récupérer l'historique
        cursor.execute("""
            SELECT heure, production_wh, consommation_wh, bilan_wh, est_connectee
            FROM logs_reseau
            WHERE maison_id = %s
            ORDER BY heure DESC
            LIMIT 24
        """, (maison_id,))
        historique = cursor.fetchall()
        
        for h in historique:
            h["heure"] = h["heure"].isoformat()
            h["est_connectee"] = bool(h["est_connectee"])
            for key in ["production_wh", "consommation_wh", "bilan_wh"]:
                h[key] = float(h[key]) if h[key] else 0.0
        
        maison["historique"] = historique
        return maison
    finally:
        cursor.close()
        conn.close()

@app.get("/api/maisons/{maison_id}/production")
async def get_production(maison_id: int, heure: Optional[int] = None):
    """Données de production d'une maison."""
    db_name = f"sae_solaire_maison{maison_id}"
    conn = get_db_connection(db_name)
    cursor = conn.cursor(dictionary=True)
    
    try:
        if heure is not None:
            cursor.execute("""
                SELECT * FROM production 
                WHERE HOUR(heure) = %s
                ORDER BY heure DESC LIMIT 1
            """, (heure,))
        else:
            cursor.execute("SELECT * FROM production ORDER BY heure DESC")
        
        data = cursor.fetchall()
        for d in data:
            if d["heure"]:
                d["heure"] = d["heure"].isoformat()
            if d["created_at"]:
                d["created_at"] = d["created_at"].isoformat()
            for key in ["dc_input_power_w", "grid_power_w", "consumption_power_w"]:
                if d.get(key) is not None:
                    d[key] = float(d[key])
        
        return {"production": data}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        cursor.close()
        conn.close()

@app.get("/api/maisons/{maison_id}/consommation")
async def get_consommation(maison_id: int):
    """Données de consommation des prises d'une maison."""
    db_name = f"sae_solaire_maison{maison_id}"
    conn = get_db_connection(db_name)
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT c.*, p.nom as prise_nom
            FROM consommation c
            JOIN prises p ON c.prise_id = p.id
            ORDER BY c.heure DESC, c.prise_id
        """)
        data = cursor.fetchall()
        
        for d in data:
            if d["heure"]:
                d["heure"] = d["heure"].isoformat()
            if d["created_at"]:
                d["created_at"] = d["created_at"].isoformat()
            d["etat"] = bool(d["etat"])
            for key in ["puissance_w", "energie_wh"]:
                if d.get(key) is not None:
                    d[key] = float(d[key])
        
        return {"consommation": data}
    finally:
        cursor.close()
        conn.close()

@app.get("/api/maisons/{maison_id}/prises")
async def get_prises(maison_id: int):
    """Liste des prises d'une maison."""
    db_name = f"sae_solaire_maison{maison_id}"
    conn = get_db_connection(db_name)
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("SELECT * FROM prises")
        prises = cursor.fetchall()
        for p in prises:
            if p["created_at"]:
                p["created_at"] = p["created_at"].isoformat()
        return {"prises": prises}
    finally:
        cursor.close()
        conn.close()

# ============================================
# RÉSEAU GLOBAL
# ============================================

@app.get("/api/reseau/etat")
async def get_etat_reseau():
    """État actuel du réseau (toutes les maisons)."""
    conn = get_db_connection("sae_solaire_global")
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT 
                m.nom as maison,
                l.production_wh as production,
                l.consommation_wh as consommation,
                l.bilan_wh as bilan,
                l.est_connectee as connectee,
                l.heure
            FROM maisons m
            LEFT JOIN logs_reseau l ON m.id = l.maison_id
                AND l.heure = (SELECT MAX(heure) FROM logs_reseau WHERE maison_id = m.id)
        """)
        data = cursor.fetchall()
        
        total_prod = 0
        total_conso = 0
        
        for d in data:
            if d["heure"]:
                d["heure"] = d["heure"].isoformat()
            d["connectee"] = bool(d["connectee"])
            for key in ["production", "consommation", "bilan"]:
                if d.get(key) is not None:
                    d[key] = float(d[key])
                    if key == "production":
                        total_prod += d[key]
                    elif key == "consommation":
                        total_conso += d[key]
                else:
                    d[key] = 0.0
        
        return {
            "maisons": data,
            "totaux": {
                "production": total_prod,
                "consommation": total_conso,
                "bilan": total_prod - total_conso
            },
            "timestamp": datetime.now().isoformat()
        }
    finally:
        cursor.close()
        conn.close()

@app.get("/api/reseau/historique")
async def get_historique_reseau(heures: int = 24):
    """Historique du réseau sur les X dernières heures."""
    conn = get_db_connection("sae_solaire_global")
    cursor = conn.cursor(dictionary=True)
    
    try:
        cursor.execute("""
            SELECT 
                l.heure,
                m.nom as maison,
                l.production_wh as production,
                l.consommation_wh as consommation,
                l.bilan_wh as bilan
            FROM logs_reseau l
            JOIN maisons m ON l.maison_id = m.id
            ORDER BY l.heure DESC
            LIMIT %s
        """, (heures * 3,))  # 3 maisons
        
        data = cursor.fetchall()
        for d in data:
            d["heure"] = d["heure"].isoformat()
            for key in ["production", "consommation", "bilan"]:
                d[key] = float(d[key]) if d[key] else 0.0
        
        return {"historique": data}
    finally:
        cursor.close()
        conn.close()

# ============================================
# MQTT / CAPTEURS
# ============================================

@app.get("/api/sensors/potentiometre")
async def get_potentiometre():
    """Valeur actuelle du potentiomètre via MQTT."""
    return mqtt_data

@app.post("/api/devices/{device_id}/command")
async def send_device_command(device_id: str, command: dict):
    """Envoie une commande à un appareil via MQTT."""
    if not mqtt_client or not mqtt_client.is_connected():
        raise HTTPException(status_code=503, detail="MQTT non connecté")
    
    topic = f"grid/devices/{device_id}/command"
    payload = json.dumps(command)
    mqtt_client.publish(topic, payload)
    
    return {"status": "sent", "topic": topic, "command": command}

@app.post("/api/prises/{maison_id}/{prise_id}/toggle")
async def toggle_prise(maison_id: int, prise_id: int, etat: bool):
    """Active/désactive une prise et publie sur MQTT."""
    # Mettre à jour en DB
    db_name = f"sae_solaire_maison{maison_id}"
    conn = get_db_connection(db_name)
    cursor = conn.cursor()
    
    try:
        # Vérifier que la prise existe
        cursor.execute("SELECT nom FROM prises WHERE id = %s", (prise_id,))
        prise = cursor.fetchone()
        if not prise:
            raise HTTPException(status_code=404, detail="Prise non trouvée")
        
        prise_nom = prise[0]
        
        # Publier sur MQTT
        if mqtt_client and mqtt_client.is_connected():
            topic = f"grid/devices/{prise_nom}/command"
            payload = json.dumps({
                "maison_id": maison_id,
                "prise_id": prise_id,
                "command": "on" if etat else "off"
            })
            mqtt_client.publish(topic, payload)
        
        return {
            "status": "ok",
            "maison_id": maison_id,
            "prise_id": prise_id,
            "prise_nom": prise_nom,
            "etat": etat
        }
    finally:
        cursor.close()
        conn.close()

# ============================================
# SIMULATION API (digichrone)
# ============================================

@app.get("/api/simulation/{heure}")
async def get_simulation_data(heure: int):
    """Récupère les données de simulation pour une heure."""
    import httpx
    
    if not 0 <= heure <= 23:
        raise HTTPException(status_code=400, detail="Heure doit être entre 0 et 23")
    
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                "http://digichrone.hd.free.fr/sae503/lecture.php",
                params={"heure": heure}
            )
            resp.raise_for_status()
            return resp.json()
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"API simulation inaccessible: {e}")

# ============================================
# WEBSOCKET pour temps réel
# ============================================

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    websocket_clients.append(websocket)
    logger.info(f"WebSocket client connecté. Total: {len(websocket_clients)}")
    
    try:
        while True:
            # Envoyer les données toutes les 2 secondes
            data = {
                "type": "update",
                "sensors": mqtt_data,
                "timestamp": datetime.now().isoformat()
            }
            await websocket.send_json(data)
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        websocket_clients.remove(websocket)
        logger.info(f"WebSocket client déconnecté. Total: {len(websocket_clients)}")

# ============================================
# ESP8266 - Routes pour simulateur potentiomètre
# ============================================

@app.get("/api/esp/potentiometre")
async def get_esp_potentiometre():
    """
    Récupère la dernière valeur du potentiomètre ESP8266.
    """
    return {
        "status": "ok",
        "data": esp_data["potentiometre"],
        "mqtt_topic": "sensors/potentiometre",
        "description": "Simulateur de consommation ESP8266"
    }

@app.get("/api/esp/potentiometre/history")
async def get_esp_potentiometre_history(limit: int = 60):
    """
    Récupère l'historique des valeurs du potentiomètre.
    """
    history = esp_data["potentiometre"]["history"][-limit:]
    return {
        "status": "ok",
        "count": len(history),
        "history": history
    }

@app.get("/api/esp/status")
async def get_esp_status():
    """
    Vérifie si l'ESP8266 envoie des données.
    """
    global esp_power_state
    last_update = esp_data["potentiometre"]["timestamp"]
    
    if last_update is None:
        status = "offline"
        message = "Aucune donnée reçue"
    else:
        try:
            last_dt = datetime.fromisoformat(last_update)
            delta = datetime.now() - last_dt
            
            if delta.total_seconds() < 5:
                status = "online"
                message = "ESP connecté et actif"
            elif delta.total_seconds() < 30:
                status = "idle"
                message = "ESP connecté mais inactif"
            else:
                status = "offline"
                message = f"Dernière activité il y a {int(delta.total_seconds())}s"
        except:
            status = "unknown"
            message = "Erreur de parsing timestamp"
    
    return {
        "status": status,
        "message": message,
        "power_state": esp_power_state,
        "last_update": last_update,
        "mqtt_topic": "sensors/potentiometre",
        "expected_interval": "1s"
    }


def update_esp_status_in_db(status: str) -> bool:
    """Met à jour le statut de l ESP dans la BDD (synchrone)"""
    import sys
    print(f"[ESP DB UPDATE] Appel avec status={status}", file=sys.stderr, flush=True)
    try:
        import mysql.connector as mc
        conn = mc.connect(
            host="localhost",
            user="sae_solaire", 
            password="SolaireSAE2024!",
            database="sae_solaire_maison1"
        )
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE prises SET status = %s, updated_at = NOW() WHERE nom = %s",
            (status, "prise_esp")
        )
        conn.commit()
        affected = cursor.rowcount
        cursor.close()
        conn.close()
        print(f"[ESP DB UPDATE] OK: {affected} row(s)", file=sys.stderr, flush=True)
        return affected > 0
    except Exception as e:
        import traceback
        print(f"[ESP DB UPDATE] ERREUR: {e}", file=sys.stderr, flush=True)
        traceback.print_exc()
        return False




@app.post("/api/esp/on")
async def esp_power_on():
    """Allume la prise ESP via MQTT."""
    global esp_power_state
    esp_power_state = "on"
    
    # Publier sur MQTT pour que l'ESP reçoive la commande
    if mqtt_client and mqtt_client.is_connected():
        mqtt_client.publish("status", "ON", retain=True)
        logger.info("ESP MQTT publié: status -> ON")
    else:
        logger.warning("MQTT non connecté, commande ESP locale seulement")
    
    # Mettre à jour la DB
    update_esp_status_in_db("on")
    
    logger.info("ESP prise: ON")
    return {"success": True, "power_state": "on"}

@app.post("/api/esp/off")
async def esp_power_off():
    """Éteint la prise ESP via MQTT."""
    global esp_power_state
    esp_power_state = "off"
    
    # Publier sur MQTT pour que l'ESP reçoive la commande
    if mqtt_client and mqtt_client.is_connected():
        mqtt_client.publish("status", "OFF", retain=True)
        logger.info("ESP MQTT publié: status -> OFF")
    else:
        logger.warning("MQTT non connecté, commande ESP locale seulement")
    
    # Mettre à jour la DB
    update_esp_status_in_db("off")
    
    logger.info("ESP prise: OFF")
    return {"success": True, "power_state": "off"}

@app.post("/api/esp/potentiometre/simulate")
async def simulate_esp_value(raw: int = 512, scaled: Optional[int] = None):
    """
    Simule une valeur de potentiomètre pour les tests.
    """
    if not 0 <= raw <= 1023:
        raise HTTPException(status_code=400, detail="raw doit être entre 0 et 1023")
    
    if scaled is None:
        scaled = int(raw * 6000 / 1023)
    
    timestamp = datetime.now().isoformat()
    
    esp_data["potentiometre"]["raw"] = raw
    esp_data["potentiometre"]["scaled"] = scaled
    esp_data["potentiometre"]["timestamp"] = timestamp
    
    # Ajouter à l'historique
    esp_data["potentiometre"]["history"].append({
        "raw": raw,
        "scaled": scaled,
        "timestamp": timestamp,
        "source": "simulation"
    })
    
    # Garder seulement les 60 dernières valeurs
    if len(esp_data["potentiometre"]["history"]) > 60:
        esp_data["potentiometre"]["history"] = esp_data["potentiometre"]["history"][-60:]
    
    return {
        "status": "ok",
        "simulated": {"raw": raw, "scaled": scaled},
        "timestamp": timestamp
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

# ============================================
# REDISTRIBUTION INTER-BATIMENTS
# ============================================

redistribution_state = {
    "enabled": False,
    "to_pharmacy_enabled": True,
    "to_bank_enabled": True,
    "last_update": None
}

def init_system_config_table():
    """Crée la table system_config si elle n'existe pas et charge l'état de redistribution."""
    global redistribution_state
    try:
        conn = get_db_connection("sae_solaire_maison1")  # Utiliser maison1 comme DB commune
        cursor = conn.cursor(dictionary=True)
        
        # Créer la table si elle n'existe pas
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS system_config (
                config_key VARCHAR(50) PRIMARY KEY,
                config_value VARCHAR(255),
                last_update TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        """)
        conn.commit()
        
        # Charger les valeurs existantes
        cursor.execute("SELECT config_key, config_value FROM system_config WHERE config_key LIKE 'redistribution_%'")
        rows = cursor.fetchall()
        
        for row in rows:
            key = row["config_key"]
            value = row["config_value"]
            if key == "redistribution_enabled":
                redistribution_state["enabled"] = value == "1" or value.lower() == "true"
            elif key == "redistribution_to_pharmacy":
                redistribution_state["to_pharmacy_enabled"] = value == "1" or value.lower() == "true"
            elif key == "redistribution_to_bank":
                redistribution_state["to_bank_enabled"] = value == "1" or value.lower() == "true"
            elif key == "redistribution_last_update":
                redistribution_state["last_update"] = value
        
        cursor.close()
        conn.close()
        logger.info(f"État redistribution chargé depuis DB: enabled={redistribution_state['enabled']}, pharmacy={redistribution_state['to_pharmacy_enabled']}, bank={redistribution_state['to_bank_enabled']}")
    except Exception as e:
        logger.error(f"Erreur init_system_config_table: {e}")

def save_redistribution_state():
    """Sauvegarde l'état de redistribution dans la DB."""
    try:
        conn = get_db_connection("sae_solaire_maison1")
        cursor = conn.cursor()
        
        # Utiliser REPLACE INTO pour insérer ou mettre à jour
        cursor.execute("""
            REPLACE INTO system_config (config_key, config_value) VALUES 
            ('redistribution_enabled', %s),
            ('redistribution_to_pharmacy', %s),
            ('redistribution_to_bank', %s),
            ('redistribution_last_update', %s)
        """, (
            "1" if redistribution_state["enabled"] else "0",
            "1" if redistribution_state["to_pharmacy_enabled"] else "0",
            "1" if redistribution_state["to_bank_enabled"] else "0",
            redistribution_state["last_update"] or datetime.now().isoformat()
        ))
        conn.commit()
        cursor.close()
        conn.close()
        logger.info("État redistribution sauvegardé en DB")
    except Exception as e:
        logger.error(f"Erreur save_redistribution_state: {e}")

# Initialiser la table au chargement du module
init_system_config_table()

@app.get("/api/redistribution/status")
async def get_redistribution_status():
    """Récupère l état de la redistribution inter-bâtiments (données réelles)."""
    global redistribution_state
    
    # Fonction helper pour lire les données d une maison
    def get_maison_data(maison_id):
        db_name = f"sae_solaire_maison{maison_id}"
        try:
            conn = get_db_connection(db_name)
            cursor = conn.cursor(dictionary=True)
            
            # Dernière production
            cursor.execute("SELECT dc_input_power_w FROM production ORDER BY heure DESC LIMIT 1")
            prod = cursor.fetchone()
            production = float(prod["dc_input_power_w"]) if prod and prod["dc_input_power_w"] else 0
            
            # Dernière consommation
            cursor.execute("SELECT puissance_w FROM consommation ORDER BY heure DESC LIMIT 1")
            conso = cursor.fetchone()
            consommation = float(conso["puissance_w"]) if conso and conso["puissance_w"] else 0
            
            cursor.close()
            conn.close()
            
            return {"production": production, "consommation": consommation, "bilan": production - consommation}
        except Exception as e:
            logger.warning(f"Erreur lecture maison {maison_id}: {e}")
            return {"production": 0, "consommation": 0, "bilan": 0}
    
    # Récupérer les données de chaque maison
    pharmacie = get_maison_data(1)  # Maison 1 = Pharmacie
    banque = get_maison_data(2)     # Maison 2 = Banque
    gymnase = get_maison_data(3)    # Maison 3 = Gymnase
    
    # Calculer le surplus du gymnase
    surplus_gym = max(0, gymnase["bilan"])
    
    # Calculer les déficits (besoins réels) de chaque bâtiment
    deficit_pharmacy = max(0, -pharmacie["bilan"]) if pharmacie["bilan"] < 0 else 0
    deficit_bank = max(0, -banque["bilan"]) if banque["bilan"] < 0 else 0
    
    # Calculer les flux de redistribution intelligente
    to_pharmacy = 0
    to_bank = 0
    
    if redistribution_state["enabled"] and surplus_gym > 0:
        to_pharmacy_enabled = redistribution_state.get("to_pharmacy_enabled", True)
        to_bank_enabled = redistribution_state.get("to_bank_enabled", True)
        
        # Filtrer: éligible = activé ET en déficit (besoin réel)
        eligible_pharmacy = to_pharmacy_enabled and deficit_pharmacy > 0
        eligible_bank = to_bank_enabled and deficit_bank > 0
        
        if eligible_pharmacy and eligible_bank:
            # Les deux ont besoin: répartir proportionnellement aux besoins
            total_deficit = deficit_pharmacy + deficit_bank
            ratio_pharmacy = deficit_pharmacy / total_deficit
            ratio_bank = deficit_bank / total_deficit
            
            if surplus_gym >= total_deficit:
                # Assez pour couvrir tous les besoins
                to_pharmacy = deficit_pharmacy
                to_bank = deficit_bank
            else:
                # Pas assez: répartir proportionnellement
                to_pharmacy = min(surplus_gym * ratio_pharmacy, deficit_pharmacy)
                to_bank = min(surplus_gym * ratio_bank, deficit_bank)
        
        elif eligible_pharmacy:
            # Seule la pharmacie a besoin
            to_pharmacy = min(surplus_gym, deficit_pharmacy)
        
        elif eligible_bank:
            # Seule la banque a besoin
            to_bank = min(surplus_gym, deficit_bank)
        
        # Si aucun n'a besoin (tous en surplus ou désactivés): 0 redistribué
    
    # Calcul du surplus conservé par le gymnase
    total_redistributed = to_pharmacy + to_bank
    surplus_conserved = max(0, surplus_gym - total_redistributed)
    
    return {
        "success": True,
        "enabled": redistribution_state["enabled"],
        "to_pharmacy_enabled": redistribution_state.get("to_pharmacy_enabled", True),
        "to_bank_enabled": redistribution_state.get("to_bank_enabled", True),
        "surplus_gym_wh": surplus_gym,
        "to_pharmacy_wh": to_pharmacy,
        "to_bank_wh": to_bank,
        "surplus_conserved_wh": surplus_conserved,
        "total_redistributed_wh": total_redistributed,
        "maisons": {
            "gymnase": {
                "production": gymnase["production"],
                "consommation": gymnase["consommation"],
                "bilan": gymnase["bilan"],
                "sent": total_redistributed
            },
            "pharmacie": {
                "production": pharmacie["production"],
                "consommation": pharmacie["consommation"],
                "bilan": pharmacie["bilan"],
                "deficit": deficit_pharmacy,
                "received": to_pharmacy,
                "need_covered": (to_pharmacy / deficit_pharmacy * 100) if deficit_pharmacy > 0 else 100
            },
            "banque": {
                "production": banque["production"],
                "consommation": banque["consommation"],
                "bilan": banque["bilan"],
                "deficit": deficit_bank,
                "received": to_bank,
                "need_covered": (to_bank / deficit_bank * 100) if deficit_bank > 0 else 100
            }
        },
        "timestamp": datetime.now().isoformat()
    }

@app.post("/api/redistribution/toggle")
async def toggle_redistribution(enabled: bool = None, target: str = None):
    """
    Active ou désactive la redistribution inter-bâtiments.
    target: None (global), "pharmacy" ou "bank" pour contrôle granulaire
    """
    global redistribution_state
    
    if target == "pharmacy":
        if enabled is None:
            redistribution_state["to_pharmacy_enabled"] = not redistribution_state.get("to_pharmacy_enabled", True)
        else:
            redistribution_state["to_pharmacy_enabled"] = enabled
        logger.info(f"Redistribution vers Pharmacie: {redistribution_state['to_pharmacy_enabled']}")
    elif target == "bank":
        if enabled is None:
            redistribution_state["to_bank_enabled"] = not redistribution_state.get("to_bank_enabled", True)
        else:
            redistribution_state["to_bank_enabled"] = enabled
        logger.info(f"Redistribution vers Banque: {redistribution_state['to_bank_enabled']}")
    else:
        # Toggle global
        if enabled is None:
            redistribution_state["enabled"] = not redistribution_state["enabled"]
        else:
            redistribution_state["enabled"] = enabled
        logger.info(f"Redistribution globale: {redistribution_state['enabled']}")
    
    redistribution_state["last_update"] = datetime.now().isoformat()
    
    # Sauvegarder en DB
    save_redistribution_state()
    
    return {
        "success": True,
        "enabled": redistribution_state["enabled"],
        "to_pharmacy_enabled": redistribution_state.get("to_pharmacy_enabled", True),
        "to_bank_enabled": redistribution_state.get("to_bank_enabled", True),
        "timestamp": redistribution_state["last_update"]
    }


@app.get("/api/maisons/{maison_id}/history24h")
async def get_history_24h(maison_id: int):
    """Récupère l'historique combiné production + consommation sur 24h."""
    db_name = f"sae_solaire_maison{maison_id}"
    conn = get_db_connection(db_name)
    cursor = conn.cursor(dictionary=True)
    
    try:
        # Récupérer les 24 dernières heures de production
        cursor.execute("""
            SELECT heure, dc_input_power_w as production
            FROM production 
            ORDER BY heure DESC 
            LIMIT 24
        """)
        productions = {row["heure"]: row["production"] or 0 for row in cursor.fetchall()}
        
        # Récupérer les 24 dernières heures de consommation
        cursor.execute("""
            SELECT heure, puissance_w as consommation
            FROM consommation 
            ORDER BY heure DESC 
            LIMIT 24
        """)
        consommations = {row["heure"]: row["consommation"] or 0 for row in cursor.fetchall()}
        
        # Combiner les données par heure
        all_hours = set(list(productions.keys()) + list(consommations.keys()))
        history = []
        
        for heure in sorted(all_hours):
            prod = float(productions.get(heure, 0))
            conso = float(consommations.get(heure, 0))
            history.append({
                "heure": heure.isoformat() if hasattr(heure, 'isoformat') else str(heure),
                "production": prod,
                "consommation": conso,
                "bilan": prod - conso
            })
        
        # Garder les 24 dernières
        history = history[-24:]
        
        return {"success": True, "maison_id": maison_id, "history": history}
    
    except Exception as e:
        logger.error(f"Erreur history24h maison {maison_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        cursor.close()
        conn.close()


# ============================================
# ROUTES PILOTAGE AUTOMATIQUE
# ============================================

@app.get("/api/auto-pilot/status")
async def get_auto_pilot_status_route():
    """Récupère l'état du pilotage automatique des prises"""
    if not AUTO_PILOT_AVAILABLE:
        return {"success": False, "error": "Module auto-pilot non disponible", "enabled": False, "mode": "manual"}
    return get_auto_pilot_status()


@app.post("/api/auto-pilot/toggle")
async def toggle_auto_pilot(enabled: bool = None):
    """Active ou désactive le pilotage automatique"""
    if not AUTO_PILOT_AVAILABLE:
        raise HTTPException(status_code=500, detail="Module auto-pilot non disponible")
    
    if enabled is None:
        # Toggle
        current = auto_pilot_state["enabled"]
        enabled = not current
    
    return set_auto_pilot_mode(enabled)


@app.post("/api/auto-pilot/config")
async def update_auto_pilot_config(
    min_surplus_to_enable: int = None,
    inactivity_timeout_minutes: int = None,
    check_interval_seconds: int = None,
    power_threshold_inactive: float = None
):
    """Met à jour la configuration du pilotage automatique"""
    if not AUTO_PILOT_AVAILABLE:
        raise HTTPException(status_code=500, detail="Module auto-pilot non disponible")
    
    config = {}
    if min_surplus_to_enable is not None:
        config["min_surplus_to_enable"] = min_surplus_to_enable
    if inactivity_timeout_minutes is not None:
        config["inactivity_timeout_minutes"] = inactivity_timeout_minutes
    if check_interval_seconds is not None:
        config["check_interval_seconds"] = check_interval_seconds
    if power_threshold_inactive is not None:
        config["power_threshold_inactive"] = power_threshold_inactive
    
    return update_auto_config(config)


def get_redistribution_status_data():
    """Fonction helper pour récupérer les données de redistribution (utilisée par auto_pilot)"""
    # Copie de la logique de get_redistribution_status sans le async
    try:
        gymnase = {"production": 0, "consommation": 0, "bilan": 0}
        pharmacie = {"production": 0, "consommation": 0, "bilan": 0}
        banque = {"production": 0, "consommation": 0, "bilan": 0}
        
        for maison_id, data in [(3, gymnase), (1, pharmacie), (2, banque)]:
            db_name = f"sae_solaire_maison{maison_id}"
            conn = get_db_connection(db_name)
            cursor = conn.cursor(dictionary=True)
            
            cursor.execute("SELECT dc_input_power_w FROM production ORDER BY heure DESC LIMIT 1")
            prod = cursor.fetchone()
            data["production"] = float(prod["dc_input_power_w"]) if prod else 0
            
            cursor.execute("SELECT puissance_w FROM consommation ORDER BY heure DESC LIMIT 1")
            conso = cursor.fetchone()
            data["consommation"] = float(conso["puissance_w"]) if conso else 0
            
            data["bilan"] = data["production"] - data["consommation"]
            
            cursor.close()
            conn.close()
        
        surplus_gym = max(0, gymnase["bilan"])
        
        return {
            "enabled": redistribution_state["enabled"],
            "surplus_gym_wh": surplus_gym,
            "surplus_conserved_wh": surplus_gym,
            "maisons": {
                "gymnase": gymnase,
                "pharmacie": pharmacie,
                "banque": banque
            }
        }
    except Exception as e:
        logger.error(f"Erreur get_redistribution_status_data: {e}")
        return {"enabled": False, "surplus_gym_wh": 0, "surplus_conserved_wh": 0, "maisons": {}}

# Route de debug pour auto_pilot
@app.get("/api/auto-pilot/debug")
async def auto_pilot_debug():
    from auto_pilot import _get_energy_balance, _get_all_plugs_status
    try:
        energy = _get_energy_balance()
        plugs = _get_all_plugs_status()
        return {
            "energy": energy,
            "plugs": plugs,
            "managed": auto_pilot_state["managed_plugs"]
        }
    except Exception as e:
        return {"error": str(e)}
