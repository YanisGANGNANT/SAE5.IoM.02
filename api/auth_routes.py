#!/usr/bin/env python3
"""
Routes API pour l'authentification
"""
from fastapi import APIRouter, HTTPException, Response, Request, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import mysql.connector
import bcrypt
import secrets
import logging
from datetime import datetime, timedelta
from typing import Optional

logger = logging.getLogger(__name__)

# Créer le router
router = APIRouter(prefix="/api/auth", tags=["auth"])

# Config BDD
DB_CONFIG = {
    "host": "localhost",
    "user": "sae_solaire",
    "password": "SolaireSAE2024!",
    "database": "sae_solaire_maison1"
}

# Stockage des sessions en mémoire (pour la démo - en prod utiliser Redis)
sessions = {}
SESSION_DURATION = timedelta(hours=8)

class LoginRequest(BaseModel):
    username: str
    password: str

class UserSession:
    def __init__(self, user_id: int, username: str, display_name: str, is_admin: bool, maison_id: Optional[int]):
        self.user_id = user_id
        self.username = username
        self.display_name = display_name
        self.is_admin = is_admin
        self.maison_id = maison_id
        self.created_at = datetime.now()
        self.expires_at = datetime.now() + SESSION_DURATION

def get_db_connection():
    """Crée une connexion à la base de données"""
    return mysql.connector.connect(**DB_CONFIG)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Vérifie le mot de passe avec bcrypt"""
    try:
        return bcrypt.checkpw(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))
    except Exception as e:
        logger.error(f"Erreur vérification mot de passe: {e}")
        return False

def get_user_by_username(username: str) -> Optional[dict]:
    """Récupère un utilisateur par son nom d'utilisateur"""
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            "SELECT id, username, password_hash, display_name, maison_id, is_admin FROM users WHERE username = %s",
            (username,)
        )
        user = cursor.fetchone()
        cursor.close()
        conn.close()
        return user
    except Exception as e:
        logger.error(f"Erreur récupération utilisateur: {e}")
        return None

def update_last_login(user_id: int):
    """Met à jour la date de dernière connexion"""
    try:
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE users SET last_login = NOW() WHERE id = %s",
            (user_id,)
        )
        conn.commit()
        cursor.close()
        conn.close()
    except Exception as e:
        logger.error(f"Erreur mise à jour last_login: {e}")

def create_session(user: dict) -> str:
    """Crée une nouvelle session et retourne le token"""
    token = secrets.token_urlsafe(32)
    sessions[token] = UserSession(
        user_id=user['id'],
        username=user['username'],
        display_name=user['display_name'],
        is_admin=bool(user['is_admin']),
        maison_id=user['maison_id']
    )
    return token

def get_session(token: str) -> Optional[UserSession]:
    """Récupère une session par son token"""
    session = sessions.get(token)
    if session and datetime.now() < session.expires_at:
        return session
    elif session:
        # Session expirée, la supprimer
        del sessions[token]
    return None

def get_current_user(request: Request) -> Optional[UserSession]:
    """Middleware pour récupérer l'utilisateur courant"""
    # Chercher le token dans les cookies
    token = request.cookies.get('session_token')
    if token:
        return get_session(token)
    
    # Chercher dans le header Authorization
    auth_header = request.headers.get('Authorization')
    if auth_header and auth_header.startswith('Bearer '):
        token = auth_header[7:]
        return get_session(token)
    
    return None

# ============================================
# ROUTES AUTH
# ============================================

@router.post("/login")
async def login(credentials: LoginRequest, response: Response):
    """Authentification utilisateur"""
    logger.info(f"Tentative de connexion: {credentials.username}")
    
    # Récupérer l'utilisateur
    user = get_user_by_username(credentials.username)
    if not user:
        logger.warning(f"Utilisateur non trouvé: {credentials.username}")
        raise HTTPException(status_code=401, detail="Identifiants incorrects")
    
    # Vérifier le mot de passe
    if not verify_password(credentials.password, user['password_hash']):
        logger.warning(f"Mot de passe incorrect pour: {credentials.username}")
        raise HTTPException(status_code=401, detail="Identifiants incorrects")
    
    # Créer la session
    token = create_session(user)
    
    # Mettre à jour la date de dernière connexion
    update_last_login(user['id'])
    
    logger.info(f"Connexion réussie: {credentials.username}")
    
    # Définir le cookie de session
    response.set_cookie(
        key="session_token",
        value=token,
        httponly=True,
        secure=True,  # HTTPS uniquement
        samesite="lax",
        max_age=int(SESSION_DURATION.total_seconds())
    )
    
    return {
        "success": True,
        "token": token,
        "user": {
            "id": user['id'],
            "username": user['username'],
            "display_name": user['display_name'],
            "is_admin": bool(user['is_admin']),
            "maison_id": user['maison_id']
        }
    }

@router.post("/logout")
async def logout(request: Request, response: Response):
    """Déconnexion utilisateur"""
    token = request.cookies.get('session_token')
    if token and token in sessions:
        del sessions[token]
        logger.info(f"Session supprimée: {token[:8]}...")
    
    # Supprimer le cookie
    response.delete_cookie(key="session_token")
    
    return {"success": True, "message": "Déconnecté avec succès"}

@router.get("/me")
async def get_current_user_info(request: Request):
    """Récupère les informations de l'utilisateur connecté"""
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Non authentifié")
    
    return {
        "success": True,
        "user": {
            "id": user.user_id,
            "username": user.username,
            "display_name": user.display_name,
            "is_admin": user.is_admin,
            "maison_id": user.maison_id
        }
    }

@router.get("/check")
async def check_auth(request: Request):
    """Vérifie si l'utilisateur est authentifié"""
    user = get_current_user(request)
    return {
        "authenticated": user is not None,
        "user": {
            "username": user.username,
            "display_name": user.display_name
        } if user else None
    }

# Route pour servir la page de login
from fastapi.responses import FileResponse
import os

@router.get("/login-page")
async def serve_login_page():
    """Sert la page de login"""
    login_path = os.path.join(os.path.dirname(__file__), 'web', 'login.html')
    if os.path.exists(login_path):
        return FileResponse(login_path, media_type='text/html')
    else:
        return {"error": "Login page not found", "path": login_path}
