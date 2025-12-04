#!/usr/bin/env python3
"""
Routes API pour gérer les prises par maison
"""
from fastapi import APIRouter, HTTPException
import logging
import mysql.connector

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/prises", tags=["prises"])

DB_CONFIG = {
    "host": "localhost",
    "user": "sae_solaire",
    "password": "SolaireSAE2024!",
}

def get_db_connection(maison_id: int):
    """Connexion à la BDD de la maison."""
    db_name = f"sae_solaire_maison{maison_id}"
    return mysql.connector.connect(**DB_CONFIG, database=db_name)

@router.get("/{maison_id}/status")
async def get_prises_status(maison_id: int):
    """Récupère l'état de toutes les prises d'une maison."""
    if maison_id not in [1, 2, 3]:
        raise HTTPException(status_code=400, detail="maison_id doit être 1, 2 ou 3")
    
    try:
        conn = get_db_connection(maison_id)
        cursor = conn.cursor(dictionary=True)
        
        cursor.execute("""
            SELECT id, nom, description, type_appareil, status, ip_address, meross_uuid, updated_at
            FROM prises
            ORDER BY id
        """)
        
        prises = cursor.fetchall()
        cursor.close()
        conn.close()
        
        # Convertir datetime en string
        for prise in prises:
            if prise.get("updated_at"):
                prise["updated_at"] = prise["updated_at"].isoformat()
        
        return {
            "success": True,
            "maison_id": maison_id,
            "prises": prises,
            "count": len(prises)
        }
        
    except mysql.connector.Error as e:
        logger.error(f"Erreur BDD prises maison {maison_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/{maison_id}/{prise_nom}/on")
async def turn_on_prise(maison_id: int, prise_nom: str):
    """Allume une prise et met à jour la BDD."""
    return await update_prise_status(maison_id, prise_nom, "on")

@router.post("/{maison_id}/{prise_nom}/off")
async def turn_off_prise(maison_id: int, prise_nom: str):
    """Éteint une prise et met à jour la BDD."""
    return await update_prise_status(maison_id, prise_nom, "off")

async def update_prise_status(maison_id: int, prise_nom: str, status: str):
    """Met à jour le status d'une prise dans la BDD."""
    if maison_id not in [1, 2, 3]:
        raise HTTPException(status_code=400, detail="maison_id doit être 1, 2 ou 3")
    
    try:
        conn = get_db_connection(maison_id)
        cursor = conn.cursor()
        
        cursor.execute("""
            UPDATE prises SET status = %s, updated_at = NOW()
            WHERE nom = %s
        """, (status, prise_nom))
        
        affected = cursor.rowcount
        conn.commit()
        cursor.close()
        conn.close()
        
        if affected > 0:
            logger.info(f"Prise {prise_nom} maison {maison_id} -> {status}")
            return {"success": True, "prise": prise_nom, "status": status}
        else:
            raise HTTPException(status_code=404, detail=f"Prise {prise_nom} non trouvée")
            
    except mysql.connector.Error as e:
        logger.error(f"Erreur update prise {prise_nom}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{maison_id}/{prise_nom}")
async def get_prise_status(maison_id: int, prise_nom: str):
    """Récupère l'état d'une prise spécifique."""
    if maison_id not in [1, 2, 3]:
        raise HTTPException(status_code=400, detail="maison_id doit être 1, 2 ou 3")
    
    try:
        conn = get_db_connection(maison_id)
        cursor = conn.cursor(dictionary=True)
        
        cursor.execute("""
            SELECT id, nom, description, type_appareil, status, ip_address, meross_uuid, updated_at
            FROM prises WHERE nom = %s
        """, (prise_nom,))
        
        prise = cursor.fetchone()
        cursor.close()
        conn.close()
        
        if prise:
            if prise.get("updated_at"):
                prise["updated_at"] = prise["updated_at"].isoformat()
            return {"success": True, "prise": prise}
        else:
            raise HTTPException(status_code=404, detail=f"Prise {prise_nom} non trouvée")
            
    except mysql.connector.Error as e:
        logger.error(f"Erreur get prise {prise_nom}: {e}")
        raise HTTPException(status_code=500, detail=str(e))
