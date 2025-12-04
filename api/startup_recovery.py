#!/usr/bin/env python3
"""
SAE Solaire - Script de récupération au démarrage
Récupère les données de production manquantes depuis Digichrone API
"""
import mysql.connector
import requests
from datetime import datetime, timedelta
import logging

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)

DB_CONFIG = {
    "host": "localhost",
    "user": "root",
    "password": "tpRT9025"
}

DIGICHRONE_URL = "http://digichrone.hd.free.fr/sae503/lecture.php"

# Mapping maison_id -> device_sn
MAISONS = {
    1: {"db": "sae_solaire_maison1", "sn": "SM-MAISON1"},
    2: {"db": "sae_solaire_maison2", "sn": "SM-MAISON2"},
    3: {"db": "sae_solaire_maison3", "sn": "SM-MAISON3"},
}

def get_last_recorded_hour(cursor, maison_id):
    """Récupère la dernière heure enregistrée pour une maison."""
    db_name = MAISONS[maison_id]["db"]
    cursor.execute(f"SELECT MAX(heure) FROM {db_name}.production")
    result = cursor.fetchone()[0]
    return result

def fetch_digichrone_data(hour):
    """Récupère les données de Digichrone pour une heure donnée."""
    try:
        resp = requests.get(DIGICHRONE_URL, params={"heure": hour}, timeout=10)
        resp.raise_for_status()
        return resp.json()
    except Exception as e:
        logger.error(f"Erreur Digichrone heure {hour}: {e}")
        return None

def insert_production_data(cursor, maison_id, hour_dt, data):
    """Insère les données de production pour une maison."""
    db_name = MAISONS[maison_id]["db"]
    device_sn = MAISONS[maison_id]["sn"]
    
    # Extraire les valeurs selon la maison
    # Digichrone renvoie des données pour plusieurs onduleurs
    if isinstance(data, list) and len(data) > 0:
        # Prendre le premier onduleur ou celui correspondant
        inverter_data = data[0] if maison_id == 1 else (data[1] if len(data) > 1 and maison_id == 2 else data[-1])
        
        dc_power = float(inverter_data.get("dcInputPower", 0))
        grid_power = float(inverter_data.get("gridPower", 0))
        consumption = float(inverter_data.get("consumptionPower", dc_power * 0.3))
    else:
        dc_power = 0
        grid_power = 0
        consumption = 0
    
    cursor.execute(f"""
        INSERT INTO {db_name}.production 
        (heure, device_sn, device_id, device_state, dc_input_power_w, grid_power_w, consumption_power_w, inverter_status)
        VALUES (%s, %s, %s, 1, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE 
            dc_input_power_w = VALUES(dc_input_power_w),
            grid_power_w = VALUES(grid_power_w),
            consumption_power_w = VALUES(consumption_power_w)
    """, (hour_dt, device_sn, 1000 + maison_id, dc_power, grid_power, consumption, "Grid connected"))
    
    logger.info(f"Maison {maison_id} - {hour_dt}: DC={dc_power}W, Grid={grid_power}W, Conso={consumption}W")

def recover_missing_data():
    """Récupère toutes les données manquantes depuis la dernière enregistrée."""
    conn = mysql.connector.connect(**DB_CONFIG)
    cursor = conn.cursor()
    
    now = datetime.now()
    today = now.replace(minute=0, second=0, microsecond=0)
    
    for maison_id in MAISONS.keys():
        logger.info(f"=== Récupération Maison {maison_id} ===")
        
        last_recorded = get_last_recorded_hour(cursor, maison_id)
        
        if last_recorded is None:
            # Aucune donnée, récupérer depuis hier minuit
            start_hour = (today - timedelta(days=1)).replace(hour=0)
        else:
            # Commencer après la dernière heure enregistrée
            start_hour = last_recorded + timedelta(hours=1)
        
        logger.info(f"Dernière donnée: {last_recorded}, Début récupération: {start_hour}")
        
        # Récupérer heure par heure jusqu à maintenant
        current_hour = start_hour
        while current_hour <= today:
            hour_of_day = current_hour.hour
            
            # Récupérer les données de Digichrone
            data = fetch_digichrone_data(hour_of_day)
            
            if data:
                insert_production_data(cursor, maison_id, current_hour, data)
            
            current_hour += timedelta(hours=1)
        
        conn.commit()
    
    cursor.close()
    conn.close()
    logger.info("=== Récupération terminée ===")

if __name__ == "__main__":
    logger.info("Démarrage de la récupération des données manquantes...")
    recover_missing_data()
