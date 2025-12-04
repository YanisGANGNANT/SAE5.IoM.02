#!/usr/bin/env python3
"""
Script de collecte automatique des données pour SAE Solaire
À exécuter toutes les heures via cron

Règles:
- Maison1 (Pharmacie): 0 production, conso base + 100W par prise ON (Shelly/Meross)
- Maison2 (Banque): production équilibrée avec conso
- Maison3 (Gymnase): production digichrone, faible conso
"""

import mysql.connector
import requests
import random
from datetime import datetime
import math
import logging

# Configuration logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('/home/yanis/sae_api/data_collector.log'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

# Configuration BDD
DB_CONFIG = {
    'host': 'localhost',
    'user': 'sae_solaire',
    'password': 'SolaireSAE2024!'
}

# Configuration API
API_BASE = "http://localhost:8000/api"
DIGICHRONE_URL = "http://digichrone.hd.free.fr/sae503/lecture.php"


def get_db_connection(maison_id):
    """Connexion à la base de données d'une maison"""
    config = DB_CONFIG.copy()
    config['database'] = f'sae_solaire_maison{maison_id}'
    return mysql.connector.connect(**config)


def get_real_prises_consumption():
    """
    Récupère la consommation réelle des prises Shelly et Meross
    Retourne: dict avec total_power_w et prises_on
    """
    total_power = 0
    prises_on = 0
    prises_details = []
    
    # Prises Shelly (avec puissance réelle)
    try:
        resp = requests.get(f"{API_BASE}/shelly/switches", timeout=5)
        if resp.ok:
            data = resp.json()
            if data.get('success') and data.get('switches'):
                for sw in data['switches']:
                    if sw.get('output', False):
                        prises_on += 1
                        power = sw.get('power_watts', 0) or 100  # 100W par défaut si pas de mesure
                        total_power += power
                        prises_details.append(f"Shelly_{sw.get('switch_id', '?')}:{power}W")
    except Exception as e:
        logger.warning(f"Erreur récup Shelly: {e}")
    
    # Prises Meross (100W par prise ON, pas de mesure de puissance)
    try:
        resp = requests.get(f"{API_BASE}/meross/plugs", timeout=5)
        if resp.ok:
            data = resp.json()
            if data.get('success') and data.get('plugs'):
                for plug in data['plugs']:
                    if plug.get('on', False):
                        prises_on += 1
                        total_power += 100  # 100W par prise Meross ON
                        prises_details.append(f"Meross:{plug.get('name', '?')}")
    except Exception as e:
        logger.warning(f"Erreur récup Meross: {e}")
    
    return {
        'total_power_w': total_power,
        'prises_on': prises_on,
        'details': prises_details
    }


def get_digichrone_production(hour):
    """Récupère les données de production depuis digichrone"""
    try:
        resp = requests.get(f"{DIGICHRONE_URL}?heure={hour}", timeout=10)
        if resp.ok:
            data = resp.json()
            if isinstance(data, dict):
                return data.get('production', data.get('puissance', 0))
            elif isinstance(data, (int, float)):
                return float(data)
        return 0
    except Exception as e:
        logger.warning(f"Erreur digichrone heure {hour}: {e}")
        return 0


def generate_solar_curve(hour, max_power, cloud_factor=1.0):
    """Génère une courbe de production solaire réaliste"""
    if hour < 7 or hour > 19:
        return 0
    normalized_hour = (hour - 7) / 12
    solar_factor = math.sin(normalized_hour * math.pi)
    variation = random.uniform(0.85, 1.15)
    return max(0, max_power * solar_factor * cloud_factor * variation)


def insert_or_update_data(conn, table, hour_dt, data_dict):
    """Insère ou met à jour les données pour une heure donnée"""
    cursor = conn.cursor()
    
    # Vérifier si une entrée existe
    if table == 'production':
        cursor.execute("SELECT id FROM production WHERE heure = %s", (hour_dt,))
        if cursor.fetchone():
            cursor.execute("""
                UPDATE production SET dc_input_power_w = %s WHERE heure = %s
            """, (data_dict['power'], hour_dt))
        else:
            cursor.execute("""
                INSERT INTO production (heure, dc_input_power_w, consumption_power_w, created_at)
                VALUES (%s, %s, 0, NOW())
            """, (hour_dt, data_dict['power']))
    
    elif table == 'consommation':
        cursor.execute("SELECT id FROM consommation WHERE heure = %s", (hour_dt,))
        if cursor.fetchone():
            cursor.execute("""
                UPDATE consommation SET puissance_w = %s, energie_wh = %s WHERE heure = %s
            """, (data_dict['power'], data_dict['power'], hour_dt))
        else:
            cursor.execute("""
                INSERT INTO consommation (prise_id, heure, puissance_w, energie_wh, etat, created_at)
                VALUES (1, %s, %s, %s, 1, NOW())
            """, (hour_dt, data_dict['power'], data_dict['power']))
    
    conn.commit()


def collect_maison1():
    """
    Maison 1 - Pharmacie:
    - Production: 0
    - Consommation: haute base + prises réelles (Shelly/Meross)
    """
    now = datetime.now()
    hour = now.hour
    hour_dt = now.replace(minute=0, second=0, microsecond=0)
    
    # Production = 0
    conn = get_db_connection(1)
    insert_or_update_data(conn, 'production', hour_dt, {'power': 0})
    
    # Consommation de base selon l'heure
    if 8 <= hour <= 20:
        base_conso = random.uniform(4000, 5500)
    elif 6 <= hour <= 22:
        base_conso = random.uniform(2000, 3000)
    else:
        base_conso = random.uniform(500, 1000)
    
    # Ajouter consommation réelle des prises
    prises = get_real_prises_consumption()
    total_conso = base_conso + prises['total_power_w']
    
    insert_or_update_data(conn, 'consommation', hour_dt, {'power': total_conso})
    conn.close()
    
    logger.info(f"Maison1 (Pharmacie): prod=0W, conso={total_conso:.0f}W "
                f"(base={base_conso:.0f}W + prises={prises['total_power_w']}W [{prises['prises_on']} ON])")
    
    return {'production': 0, 'consommation': total_conso, 'prises': prises}


def collect_maison2():
    """
    Maison 2 - Banque:
    - Production: modérée (équilibre)
    - Consommation: équilibrée avec la production
    """
    now = datetime.now()
    hour = now.hour
    hour_dt = now.replace(minute=0, second=0, microsecond=0)
    
    conn = get_db_connection(2)
    
    # Production solaire modérée
    cloud_factor = random.uniform(0.6, 1.0)
    production = generate_solar_curve(hour, 3000, cloud_factor)
    insert_or_update_data(conn, 'production', hour_dt, {'power': production})
    
    # Consommation équilibrée
    if 8 <= hour <= 18:
        base_conso = production * random.uniform(0.8, 1.2) if production > 0 else random.uniform(1500, 2500)
    else:
        base_conso = random.uniform(300, 800)
    
    insert_or_update_data(conn, 'consommation', hour_dt, {'power': base_conso})
    conn.close()
    
    bilan = production - base_conso
    logger.info(f"Maison2 (Banque): prod={production:.0f}W, conso={base_conso:.0f}W, bilan={bilan:+.0f}W")
    
    return {'production': production, 'consommation': base_conso}


def collect_maison3():
    """
    Maison 3 - Gymnase:
    - Production: haute (digichrone), surproduction
    - Consommation: faible
    """
    now = datetime.now()
    hour = now.hour
    hour_dt = now.replace(minute=0, second=0, microsecond=0)
    
    conn = get_db_connection(3)
    
    # Production depuis digichrone
    production = get_digichrone_production(hour)
    if production == 0:
        # Fallback: courbe solaire haute
        cloud_factor = random.uniform(0.7, 1.0)
        production = generate_solar_curve(hour, 8000, cloud_factor)
    else:
        production *= random.uniform(0.95, 1.05)
    
    insert_or_update_data(conn, 'production', hour_dt, {'power': production})
    
    # Consommation faible
    if 6 <= hour <= 22:
        base_conso = random.uniform(400, 1500)
    else:
        base_conso = random.uniform(200, 500)
    
    insert_or_update_data(conn, 'consommation', hour_dt, {'power': base_conso})
    conn.close()
    
    surplus = production - base_conso
    logger.info(f"Maison3 (Gymnase): prod={production:.0f}W, conso={base_conso:.0f}W, surplus={surplus:+.0f}W")
    
    return {'production': production, 'consommation': base_conso}


def main():
    logger.info("=" * 50)
    logger.info("Collecte automatique des données SAE Solaire")
    logger.info("=" * 50)
    
    try:
        m1 = collect_maison1()
        m2 = collect_maison2()
        m3 = collect_maison3()
        
        # Résumé global
        total_prod = m2['production'] + m3['production']
        total_conso = m1['consommation'] + m2['consommation'] + m3['consommation']
        bilan = total_prod - total_conso
        
        logger.info("-" * 50)
        logger.info(f"TOTAL: prod={total_prod:.0f}W, conso={total_conso:.0f}W, bilan={bilan:+.0f}W")
        logger.info("=" * 50)
        
    except Exception as e:
        logger.error(f"Erreur collecte: {e}")
        raise


if __name__ == "__main__":
    main()
