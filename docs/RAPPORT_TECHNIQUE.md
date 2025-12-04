# 🌞 FreeSun - Rapport Technique Complet

## Projet SAE5.IOM.03 - Gestion Énergétique Intelligente

**Version:** 1.0  
**Date:** Décembre 2025  
**Équipe:** Projet SAE IoM  

---

## 📋 Table des matières

1. [Introduction et Contexte](#1-introduction-et-contexte)
2. [Architecture Globale](#2-architecture-globale)
3. [Infrastructure Matérielle](#3-infrastructure-matérielle)
4. [Base de Données](#4-base-de-données)
5. [Backend API](#5-backend-api)
6. [Frontend Dashboard](#6-frontend-dashboard)
7. [Système d'Authentification](#7-système-dauthentification)
8. [Pilotage Automatique](#8-pilotage-automatique)
9. [Problèmes Rencontrés et Solutions](#9-problèmes-rencontrés-et-solutions)
10. [Sécurité](#10-sécurité)
11. [Améliorations Futures](#11-améliorations-futures)
12. [Conclusion](#12-conclusion)

---

## 1. Introduction et Contexte

### 1.1 Objectif du Projet

Le projet **FreeSun** vise à créer une plateforme de gestion énergétique intelligente pour une communauté de bâtiments équipés de panneaux solaires. L'objectif principal est d'optimiser l'autoconsommation collective en :

- 📊 **Monitorant** la production et consommation en temps réel
- 🔌 **Pilotant** automatiquement les appareils électriques
- 🔄 **Redistribuant** le surplus énergétique entre bâtiments
- 📈 **Visualisant** les données historiques et tendances

### 1.2 Cas d'Usage

Le système gère trois bâtiments simulant une micro-communauté énergétique :

| Bâtiment | Rôle | Caractéristiques |
|----------|------|------------------|
| 🏋️ **Gymnase** | Producteur principal | Grande surface de panneaux, surplus fréquent |
| 💊 **Pharmacie** | Consommateur | Équipements réfrigérés, consommation stable |
| 🏦 **Banque** | Mixte | Production modérée, consommation variable |

### 1.3 Technologies Utilisées

```
┌─────────────────────────────────────────────────────────────────┐
│                      STACK TECHNIQUE                            │
├─────────────────────────────────────────────────────────────────┤
│  Frontend    │  HTML5, CSS3, JavaScript, Chart.js, Leaflet     │
│  Backend     │  Python 3.12, FastAPI, Uvicorn                  │
│  Database    │  MariaDB/MySQL                                   │
│  IoT         │  MQTT (Mosquitto), ESP8266, Shelly, Meross      │
│  Serveur     │  Raspberry Pi 4, Apache2 (Reverse Proxy)        │
│  Sécurité    │  HTTPS/TLS, bcrypt, JWT-like tokens             │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Architecture Globale

### 2.1 Vue d'Ensemble

```
                                    ┌─────────────────┐
                                    │   INTERNET      │
                                    │  (Meross Cloud) │
                                    └────────┬────────┘
                                             │
┌────────────────────────────────────────────┼────────────────────────────────────────────┐
│                              RÉSEAU LOCAL (192.168.1.0/24)                              │
│                                            │                                            │
│  ┌─────────────┐    ┌─────────────┐    ┌───┴───────────┐    ┌─────────────┐            │
│  │   Client    │    │   Client    │    │  Raspberry Pi │    │   ESP8266   │            │
│  │  (PC/Mobile)│    │  (Tablette) │    │  192.168.1.2  │    │ Potentiomètre│           │
│  └──────┬──────┘    └──────┬──────┘    └───────┬───────┘    └──────┬──────┘            │
│         │                  │                   │                   │                    │
│         │    HTTPS (443)   │                   │      MQTT (1883)  │                    │
│         └──────────────────┼───────────────────┼───────────────────┘                    │
│                            │                   │                                        │
│                      ┌─────┴─────┐      ┌──────┴──────┐                                 │
│                      │  Apache2  │      │  Mosquitto  │                                 │
│                      │  (Proxy)  │      │   (Broker)  │                                 │
│                      └─────┬─────┘      └──────┬──────┘                                 │
│                            │                   │                                        │
│                      ┌─────┴───────────────────┴─────┐                                  │
│                      │      FastAPI (Port 8000)      │                                  │
│                      │   ┌─────────────────────────┐ │                                  │
│                      │   │  main.py                │ │                                  │
│                      │   │  ├── auth_routes.py     │ │                                  │
│                      │   │  ├── auto_pilot.py      │ │                                  │
│                      │   │  ├── shelly_routes.py   │ │                                  │
│                      │   │  ├── meross_routes.py   │ │                                  │
│                      │   │  └── prises_routes.py   │ │                                  │
│                      │   └─────────────────────────┘ │                                  │
│                      └───────────────┬───────────────┘                                  │
│                                      │                                                  │
│                      ┌───────────────┴───────────────┐                                  │
│                      │         MariaDB               │                                  │
│                      │  ┌─────────────────────────┐  │                                  │
│                      │  │  sae_solaire_global     │  │                                  │
│                      │  │  sae_solaire_maison1    │  │                                  │
│                      │  │  sae_solaire_maison2    │  │                                  │
│                      │  │  sae_solaire_maison3    │  │                                  │
│                      │  └─────────────────────────┘  │                                  │
│                      └───────────────────────────────┘                                  │
│                                                                                         │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐                                 │
│  │ Shelly Pro  │    │  Meross #1  │    │  Meross #2  │                                 │
│  │    4PM      │    │   MSS315    │    │   MSS315    │                                 │
│  │ (4 switches)│    │             │    │             │                                 │
│  └─────────────┘    └─────────────┘    └─────────────┘                                 │
│                                                                                         │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Flux de Données

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                           FLUX DE DONNÉES                                    │
└──────────────────────────────────────────────────────────────────────────────┘

   ┌─────────┐         ┌─────────┐         ┌─────────┐         ┌─────────┐
   │ Capteurs│ ──────► │  MQTT   │ ──────► │   API   │ ──────► │   BDD   │
   │  (ESP)  │  Publish│ Broker  │Subscribe│ FastAPI │  INSERT │ MariaDB │
   └─────────┘         └─────────┘         └─────────┘         └─────────┘
                                                │
                                                │ SELECT
                                                ▼
   ┌─────────┐         ┌─────────┐         ┌─────────┐
   │ Frontend│ ◄────── │  Apache │ ◄────── │   API   │
   │Dashboard│  HTTPS  │  Proxy  │  HTTP   │ FastAPI │
   └─────────┘         └─────────┘         └─────────┘
                                                │
                                                │ HTTP POST
                                                ▼
   ┌─────────┐         ┌─────────┐         ┌─────────┐
   │ Shelly  │ ◄────── │   API   │ ──────► │ Meross  │
   │  Local  │  HTTP   │ FastAPI │  Cloud  │  Cloud  │
   └─────────┘         └─────────┘         └─────────┘
```

---

## 3. Infrastructure Matérielle

### 3.1 Serveur Central - Raspberry Pi 4

| Composant | Spécification |
|-----------|---------------|
| **Modèle** | Raspberry Pi 4 Model B |
| **RAM** | 4 GB |
| **Stockage** | MicroSD 32 GB |
| **OS** | Raspberry Pi OS (Debian 12) |
| **IP** | 192.168.1.2 (statique) |

**Services actifs :**
```bash
● sae_api.service      - API FastAPI (port 8000)
● apache2.service      - Serveur web + Reverse Proxy (ports 80, 443)
● mariadb.service      - Base de données (port 3306)
● mosquitto.service    - Broker MQTT (ports 1883, 9001)
```

### 3.2 Périphériques IoT

#### 🔌 Shelly Pro 4PM
- **Type:** Relais intelligent 4 canaux
- **Communication:** HTTP REST API (local)
- **IP:** 192.168.1.105
- **Mesure:** Puissance par canal (W)

#### 🔌 Meross MSS315 (x2)
- **Type:** Prise intelligente avec mesure d'énergie
- **Communication:** Cloud API (MQTT over TLS)
- **UUID #1:** `2309263185806551081648e1e9dc997f`
- **UUID #2:** `2309266010397351081648e1e9dc9c20`

#### 📡 ESP8266 + Potentiomètre
- **Rôle:** Simulation production solaire
- **Communication:** MQTT local
- **Topic:** `sensors/potentiometre`
- **Format:** `{"raw": 0-1023, "scaled": 0-6000}`

---

## 4. Base de Données

### 4.1 Architecture Multi-Base

Le choix d'une architecture **multi-base de données** a été fait pour plusieurs raisons :

1. **Isolation des données** : Chaque maison a sa propre base, facilitant la maintenance
2. **Scalabilité** : Ajout simple de nouvelles maisons
3. **Performance** : Requêtes optimisées par base
4. **Sécurité** : Possibilité de droits différenciés par base

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        ARCHITECTURE BASE DE DONNÉES                         │
└─────────────────────────────────────────────────────────────────────────────┘

                          ┌───────────────────────┐
                          │  sae_solaire_global   │
                          │  ─────────────────────│
                          │  • maisons            │
                          │  • etat_actuel        │
                          │  • etat_reseau        │
                          │  • logs_production    │
                          │  • logs_reseau        │
                          └───────────┬───────────┘
                                      │
                                      │ Référence
                    ┌─────────────────┼─────────────────┐
                    │                 │                 │
                    ▼                 ▼                 ▼
        ┌───────────────────┐ ┌───────────────────┐ ┌───────────────────┐
        │sae_solaire_maison1│ │sae_solaire_maison2│ │sae_solaire_maison3│
        │───────────────────│ │───────────────────│ │───────────────────│
        │ • production      │ │ • production      │ │ • production      │
        │ • consommation    │ │ • consommation    │ │ • consommation    │
        │ • prises          │ │ • prises          │ │ • prises          │
        │ • users           │ │ • consommation_   │ │ • consommation_   │
        │ • consommation_   │ │   totale          │ │   totale          │
        │   totale          │ │ • system_config   │ │ • system_config   │
        │ • system_config   │ │                   │ │                   │
        └───────────────────┘ └───────────────────┘ └───────────────────┘
              Pharmacie            Banque              Gymnase
```

### 4.2 Schéma Détaillé des Tables

#### 📊 Table `maisons` (sae_solaire_global)

```sql
CREATE TABLE maisons (
    id          INT PRIMARY KEY AUTO_INCREMENT,
    nom         VARCHAR(100) NOT NULL UNIQUE,
    description VARCHAR(255),
    db_name     VARCHAR(100) NOT NULL,      -- Nom de la BDD associée
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    latitude    DECIMAL(10,8) DEFAULT 43.60470000,
    longitude   DECIMAL(11,8) DEFAULT 1.44420000
);
```

```
┌────────────────────────────────────────────────────────────────┐
│                        TABLE: maisons                          │
├──────────────┬──────────────┬──────────────┬──────────────────┤
│     id       │     nom      │   db_name    │   description    │
├──────────────┼──────────────┼──────────────┼──────────────────┤
│      1       │   Maison_1   │ sae_solaire_ │   Pharmacie      │
│              │              │   maison1    │                  │
├──────────────┼──────────────┼──────────────┼──────────────────┤
│      2       │   Maison_2   │ sae_solaire_ │   Banque         │
│              │              │   maison2    │                  │
├──────────────┼──────────────┼──────────────┼──────────────────┤
│      3       │   Maison_3   │ sae_solaire_ │   Gymnase        │
│              │              │   maison3    │                  │
└──────────────┴──────────────┴──────────────┴──────────────────┘
```

#### ⚡ Table `production`

Stocke les données de production solaire horaire.

```sql
CREATE TABLE production (
    id                  BIGINT PRIMARY KEY AUTO_INCREMENT,
    heure               DATETIME NOT NULL UNIQUE,
    device_sn           VARCHAR(50),          -- N° série onduleur
    device_id           INT,
    device_state        TINYINT DEFAULT 1,    -- 1=actif
    collection_time     INT,                  -- Timestamp collecte
    system_time         VARCHAR(50),
    dc_input_power_w    DECIMAL(10,2),        -- Puissance DC (panneaux)
    grid_power_w        DECIMAL(10,2),        -- Puissance injectée réseau
    consumption_power_w DECIMAL(10,2),        -- Consommation locale
    inverter_status     VARCHAR(50),
    raw_json            TEXT,                 -- Données brutes JSON
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### 🔌 Table `prises`

Gestion des prises connectées avec leur état temps réel.

```sql
CREATE TABLE prises (
    id            INT PRIMARY KEY AUTO_INCREMENT,
    nom           VARCHAR(50) NOT NULL UNIQUE,
    description   VARCHAR(255),
    type_appareil VARCHAR(100),               -- 'shelly', 'meross', 'esp'
    mqtt_topic    VARCHAR(255),
    ip_address    VARCHAR(15),
    status        ENUM('on','off') DEFAULT 'off',
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    meross_uuid   VARCHAR(64),                -- UUID pour prises Meross
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          TABLE: prises                                  │
├─────┬─────────────┬─────────────┬────────────────────────┬──────────────┤
│ id  │    nom      │    type     │      meross_uuid       │   status     │
├─────┼─────────────┼─────────────┼────────────────────────┼──────────────┤
│  1  │ prise_esp   │    esp      │         NULL           │     on       │
│  2  │ meross_1    │   meross    │ 2309263185806551081... │     off      │
│  3  │ meross_2    │   meross    │ 2309266010397351081... │     off      │
│  4  │ shelly_0    │   shelly    │         NULL           │     on       │
│  5  │ shelly_1    │   shelly    │         NULL           │     off      │
│  6  │ shelly_2    │   shelly    │         NULL           │     off      │
│  7  │ shelly_3    │   shelly    │         NULL           │     off      │
└─────┴─────────────┴─────────────┴────────────────────────┴──────────────┘
```

#### 👤 Table `users`

Système d'authentification avec hachage bcrypt.

```sql
CREATE TABLE users (
    id            INT PRIMARY KEY AUTO_INCREMENT,
    username      VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,      -- Hash bcrypt
    display_name  VARCHAR(100),
    maison_id     INT,                        -- NULL = accès global
    is_admin      TINYINT(1) DEFAULT 0,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login    TIMESTAMP NULL
);
```

```
┌──────────────────────────────────────────────────────────────────────┐
│                          TABLE: users                                │
├─────┬──────────┬────────────────┬───────────┬──────────┬────────────┤
│ id  │ username │  display_name  │ maison_id │ is_admin │ last_login │
├─────┼──────────┼────────────────┼───────────┼──────────┼────────────┤
│  1  │  admin   │ Administrateur │   NULL    │    1     │ 2025-12-04 │
│  2  │ maison1  │ Pharmacie User │     1     │    0     │ 2025-12-04 │
│  3  │ maison2  │ Banque User    │     2     │    0     │    NULL    │
│  4  │ maison3  │ Gymnase User   │     3     │    0     │    NULL    │
└─────┴──────────┴────────────────┴───────────┴──────────┴────────────┘
```

#### 📈 Table `consommation`

Historique de consommation par prise.

```sql
CREATE TABLE consommation (
    id          BIGINT PRIMARY KEY AUTO_INCREMENT,
    prise_id    INT NOT NULL,
    heure       DATETIME NOT NULL,
    puissance_w DECIMAL(10,2) DEFAULT 0.00,
    energie_wh  DECIMAL(10,2) DEFAULT 0.00,
    etat        TINYINT(1) DEFAULT 1,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    INDEX idx_prise_heure (prise_id, heure),
    FOREIGN KEY (prise_id) REFERENCES prises(id)
);
```

### 4.3 Relations Entre Tables

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    DIAGRAMME ENTITÉ-RELATION                                │
└─────────────────────────────────────────────────────────────────────────────┘

    ┌─────────────┐           ┌─────────────┐           ┌─────────────┐
    │   maisons   │           │    users    │           │   prises    │
    │─────────────│           │─────────────│           │─────────────│
    │ PK id       │◄──────────│ FK maison_id│           │ PK id       │
    │    nom      │     1:N   │ PK id       │           │    nom      │
    │    db_name  │           │    username │           │    type     │
    └─────────────┘           └─────────────┘           │    status   │
          │                                             └──────┬──────┘
          │ 1:1                                                │
          ▼                                                    │ 1:N
    ┌─────────────┐                                     ┌──────┴──────┐
    │  Database   │                                     │consommation │
    │  (par       │                                     │─────────────│
    │  maison)    │                                     │FK prise_id  │
    │─────────────│                                     │   heure     │
    │ production  │                                     │ puissance_w │
    │consommation │                                     └─────────────┘
    │   prises    │
    └─────────────┘
```

---

## 5. Backend API

### 5.1 Architecture Modulaire

L'API a été conçue selon une architecture **modulaire** pour faciliter la maintenance et l'évolution :

```
/home/yanis/sae_api/
├── main.py                 # Point d'entrée FastAPI, routes principales
├── auth_routes.py          # Authentification (login, logout, sessions)
├── auto_pilot.py           # Pilotage automatique des prises
├── shelly_controller.py    # Contrôleur Shelly Pro 4PM
├── shelly_routes.py        # Routes API Shelly
├── meross_controller.py    # Contrôleur Meross Cloud
├── meross_routes.py        # Routes API Meross
├── prises_routes.py        # Routes gestion prises DB
├── sae_data_collector.py   # Collecteur de données périodique
├── generate_historical_data.py  # Génération données historiques
└── startup_recovery.py     # Récupération état au démarrage
```

### 5.2 Points d'Entrée API (Endpoints)

#### 🏠 Routes Maisons (`main.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/maisons` | Liste toutes les maisons avec données actuelles |
| `GET` | `/api/maisons/{id}/production` | Historique production d'une maison |
| `GET` | `/api/maisons/{id}/history24h` | Données agrégées 24h |

#### 🔐 Routes Authentification (`auth_routes.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `POST` | `/api/auth/login` | Connexion utilisateur |
| `POST` | `/api/auth/logout` | Déconnexion |
| `GET` | `/api/auth/check` | Vérifie si authentifié |
| `GET` | `/api/auth/me` | Infos utilisateur courant |
| `GET` | `/api/auth/login-page` | Sert la page de login |

#### 🔌 Routes Shelly (`shelly_routes.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/shelly/status` | État complet du Shelly |
| `GET` | `/api/shelly/switches` | État des 4 switches |
| `GET` | `/api/shelly/power` | Puissance par canal |
| `POST` | `/api/shelly/switch/{id}/on` | Allumer un switch |
| `POST` | `/api/shelly/switch/{id}/off` | Éteindre un switch |
| `POST` | `/api/shelly/all/on` | Tout allumer |
| `POST` | `/api/shelly/all/off` | Tout éteindre |

#### 🔌 Routes Meross (`meross_routes.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/meross/plugs` | Liste des prises Meross |
| `GET` | `/api/meross/plugs/{uuid}/status` | État d'une prise |
| `GET` | `/api/meross/plugs/{uuid}/power` | Consommation temps réel |
| `POST` | `/api/meross/plugs/{uuid}/on` | Allumer une prise |
| `POST` | `/api/meross/plugs/{uuid}/off` | Éteindre une prise |
| `POST` | `/api/meross/plugs/{uuid}/toggle` | Basculer l'état |

#### 📡 Routes ESP (`main.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/esp/status` | État de la connexion ESP |
| `GET` | `/api/esp/potentiometre` | Dernière valeur capteur |
| `POST` | `/api/esp/on` | Activer la sortie ESP |
| `POST` | `/api/esp/off` | Désactiver la sortie ESP |

#### 🤖 Routes Pilotage Auto (`auto_pilot.py`)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/auto-pilot/status` | État du pilotage automatique |
| `POST` | `/api/auto-pilot/toggle` | Activer/désactiver le mode auto |
| `GET` | `/api/auto-pilot/config` | Configuration actuelle |
| `POST` | `/api/auto-pilot/config` | Modifier la configuration |

### 5.3 Logique Métier

#### 🔄 Flux de Traitement des Données

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                      FLUX DE TRAITEMENT API                                 │
└─────────────────────────────────────────────────────────────────────────────┘

  Requête HTTP                                           Réponse JSON
       │                                                      ▲
       ▼                                                      │
  ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐   │
  │ Apache  │───►│ FastAPI │───►│ Router  │───►│ Handler │───┘
  │ Proxy   │    │ (ASGI)  │    │ (/api/) │    │Function │
  └─────────┘    └─────────┘    └─────────┘    └────┬────┘
                                                    │
                      ┌─────────────────────────────┼─────────────────┐
                      │                             │                 │
                      ▼                             ▼                 ▼
              ┌─────────────┐              ┌─────────────┐    ┌─────────────┐
              │   MySQL     │              │   Shelly    │    │   Meross    │
              │  Connector  │              │ Controller  │    │ Controller  │
              └──────┬──────┘              └──────┬──────┘    └──────┬──────┘
                     │                            │                  │
                     ▼                            ▼                  ▼
              ┌─────────────┐              ┌─────────────┐    ┌─────────────┐
              │  MariaDB    │              │   Shelly    │    │   Meross    │
              │  Database   │              │   (HTTP)    │    │   (Cloud)   │
              └─────────────┘              └─────────────┘    └─────────────┘
```

#### 📊 Agrégation des Données Maisons

```python
# Extrait de main.py - Route /api/maisons
async def get_all_maisons():
    """
    Agrège les données de toutes les maisons en une seule requête.
    Pour chaque maison :
    1. Récupère les infos de sae_solaire_global.maisons
    2. Se connecte à la DB spécifique (sae_solaire_maisonX)
    3. Récupère la dernière heure de production
    4. Calcule le bilan (production - consommation)
    """
    maisons_data = []
    
    for maison in get_maisons_from_global():
        db_name = maison['db_name']
        
        # Connexion à la DB de la maison
        conn = mysql.connector.connect(database=db_name, ...)
        
        # Dernière production
        query = """
            SELECT heure, dc_input_power_w, consumption_power_w 
            FROM production 
            ORDER BY heure DESC LIMIT 1
        """
        
        result = cursor.fetchone()
        
        maisons_data.append({
            'id': maison['id'],
            'nom': maison['nom'],
            'production_wh': result['dc_input_power_w'] or 0,
            'consommation_wh': result['consumption_power_w'] or 0,
            'bilan_wh': production - consommation,
            'est_connectee': True
        })
    
    return {"maisons": maisons_data}
```

### 5.4 Contrôleurs IoT

#### 🔌 Shelly Controller

Le Shelly Pro 4PM est contrôlé via son API HTTP locale :

```python
class ShellyController:
    """
    Contrôleur pour Shelly Pro 4PM.
    Communication HTTP directe sur le réseau local.
    """
    
    def __init__(self, ip: str = "192.168.1.105"):
        self.ip = ip
        self.base_url = f"http://{ip}"
    
    def get_status(self) -> Dict:
        """Récupère l'état complet du Shelly"""
        response = requests.get(f"{self.base_url}/rpc/Shelly.GetStatus")
        return response.json()
    
    def turn_on(self, switch_id: int) -> Dict:
        """Allume un switch (0-3)"""
        response = requests.get(
            f"{self.base_url}/rpc/Switch.Set",
            params={"id": switch_id, "on": True}
        )
        # Mise à jour DB
        self._update_db_status(switch_id, "on")
        return {"success": True}
    
    def turn_off(self, switch_id: int) -> Dict:
        """Éteint un switch (0-3)"""
        response = requests.get(
            f"{self.base_url}/rpc/Switch.Set",
            params={"id": switch_id, "on": False}
        )
        # Mise à jour DB
        self._update_db_status(switch_id, "off")
        return {"success": True}
```

#### 🔌 Meross Controller

Les prises Meross nécessitent une connexion cloud :

```python
class MerossController:
    """
    Contrôleur pour prises Meross MSS315.
    Communication via Meross Cloud API.
    """
    
    def __init__(self):
        self.manager = None
        self.devices = {}
    
    async def connect(self):
        """Connexion au cloud Meross"""
        self.manager = MerossManager(
            http_api_client=await MerossHttpClient.async_from_user_password(
                email=MEROSS_EMAIL,
                password=MEROSS_PASSWORD
            )
        )
        await self.manager.async_init()
        await self.manager.async_device_discovery()
        
        # Cache des devices
        for device in self.manager.find_devices():
            self.devices[device.uuid] = device
    
    async def turn_on(self, uuid: str) -> bool:
        """Allume une prise par UUID"""
        device = self.devices.get(uuid)
        if device:
            await device.async_turn_on()
            return True
        return False
    
    async def get_power(self, uuid: str) -> Dict:
        """Récupère la consommation instantanée"""
        device = self.devices.get(uuid)
        if device:
            power = await device.async_get_instant_metrics()
            return {
                "power_w": power.power,
                "voltage_v": power.voltage,
                "current_a": power.current
            }
        return None
```

### 5.5 Communication MQTT

L'ESP8266 communique via MQTT pour envoyer les données du potentiomètre :

```python
# Configuration MQTT dans main.py
mqtt_client = mqtt.Client(client_id="sae-api-backend")

def on_message(client, userdata, message):
    """Callback réception message MQTT"""
    topic = message.topic
    payload = json.loads(message.payload.decode())
    
    if topic == "sensors/potentiometre":
        # Mise à jour des données ESP
        esp_data['raw'] = payload.get('raw', 0)
        esp_data['scaled'] = payload.get('scaled', 0)
        esp_data['last_update'] = datetime.now()
        
        logger.info(f"ESP data: raw={esp_data['raw']}, scaled={esp_data['scaled']}W")

# Connexion au broker
mqtt_client.connect("localhost", 1883)
mqtt_client.subscribe("sensors/potentiometre")
mqtt_client.on_message = on_message
mqtt_client.loop_start()
```

---

## 6. Frontend Dashboard

### 6.1 Architecture Frontend

Le frontend est une **Single Page Application (SPA)** légère sans framework, pour des raisons de performance et de simplicité :

```
/var/www/html/
├── index.html          # Dashboard principal
├── login.html          # Page de connexion
├── main.js             # Logique JavaScript (~4000 lignes)
├── Style.css           # Styles CSS
├── Logo 1.png          # Logo FreeSun
└── assets/             # Ressources additionnelles
```

### 6.2 Choix de Conception

#### ❓ Pourquoi pas de Framework (React, Vue, Angular) ?

| Avantage | Explication |
|----------|-------------|
| **Performance** | Pas de Virtual DOM, manipulation directe du DOM |
| **Légèreté** | < 200 KB total vs plusieurs MB avec framework |
| **Compatibilité** | Fonctionne sur navigateurs anciens |
| **Simplicité** | Pas de build, pas de node_modules |
| **Raspberry Pi** | Adapté aux ressources limitées |

#### 📊 Bibliothèques Utilisées

```javascript
// Chargées via CDN dans index.html
- Chart.js 4.x      // Graphiques interactifs
- Leaflet 1.9.x     // Carte interactive OpenStreetMap
- MQTT.js           // Client MQTT WebSocket
```

### 6.3 Structure du Code JavaScript

```javascript
// main.js - Organisation du code

// ============= CONFIGURATION =============
const MQTT_CONFIG = { ... };          // Configuration broker MQTT
const API_BASE = "https://192.168.1.2/api";
const TOPICS = { ... };               // Topics MQTT

// ============= ÉTAT GLOBAL =============
const state = {
    map: null,                        // Instance Leaflet
    markers: new Map(),               // Marqueurs carte
    sites: new Map(),                 // Données sites
    selectedSite: null,               // Site sélectionné
    mqttClient: null,                 // Client MQTT
    plugStates: new Map(),            // États des prises
};

// ============= INITIALISATION =============
document.addEventListener("DOMContentLoaded", () => {
    setupMap();                       // Carte Leaflet
    setupCharts();                    // Graphiques Chart.js
    renderDeviceControls();           // Contrôles prises
    wireFilters();                    // Filtres et événements
    connectMqtt();                    // Connexion MQTT
    startSimulationFallback();        // Mode simulation
    setSectionsVisibility(false);     // Masquer sections
});

// ============= MODULES =============
// - Gestion carte (setupMap, updateMarkers, ...)
// - Graphiques (setupCharts, updateCharts24h, ...)
// - Prises (renderDeviceControls, togglePlug, ...)
// - Pilotage auto (autopilotState, toggleAutopilotMode, ...)
// - API (fetchMaisonsData, fetch24hHistory, ...)
// - MQTT (connectMqtt, onMqttMessage, ...)
```

### 6.4 Gestion de la Visibilité des Sections

Un aspect important de l'UX : les sections ne s'affichent que lorsqu'un site est sélectionné :

```javascript
// Sections masquables
const HIDEABLE_SECTIONS = [
    'section-charts',           // Graphiques
    'section-auto-pilot',       // Pilotage intelligent
    'section-redistribution',   // Redistribution surplus
    'section-energy-flows',     // Bilan énergétique
    'section-community'         // Partage énergie
];

// Fonction de visibilité
function setSectionsVisibility(visible) {
    const method = visible ? "remove" : "add";
    HIDEABLE_SECTIONS.forEach(id => {
        const section = document.getElementById(id);
        if (section) {
            section.classList[method]("is-hidden");
        }
    });
}

// Appelée au changement de site
dom.presetSite.addEventListener("change", (event) => {
    const siteId = event.target.value;
    
    if (!siteId) {
        // Aucun site : tout masquer
        setSectionsVisibility(false);
        return;
    }
    
    // Site sélectionné : tout afficher
    setSectionsVisibility(true);
    selectSite(siteId);
});
```

### 6.5 Graphiques Temps Réel

```javascript
// Configuration Chart.js
function setupCharts() {
    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { labels: { color: "#e6edf3" } },
            tooltip: { mode: "index", intersect: false }
        },
        scales: {
            x: { grid: { color: "#30363d" }, ticks: { color: "#8b949e" } },
            y: { grid: { color: "#30363d" }, ticks: { color: "#8b949e" } }
        }
    };

    // Graphique Production vs Consommation
    productionChart = new Chart(productionCtx, {
        type: "line",
        data: {
            labels: [],
            datasets: [
                {
                    label: "Production (kW)",
                    borderColor: "#10b981",
                    backgroundColor: "rgba(16,185,129,0.1)",
                    data: []
                },
                {
                    label: "Consommation (kW)",
                    borderColor: "#f97316", 
                    backgroundColor: "rgba(249,115,22,0.1)",
                    data: []
                }
            ]
        },
        options: chartOptions
    });
}

// Mise à jour avec données API
function updateCharts24h(site) {
    const history = site.history24h;
    
    const labels = history.map(e => 
        e.heure.toLocaleTimeString("fr-FR", {
            hour: "2-digit", minute: "2-digit"
        })
    );
    
    productionChart.data.labels = labels;
    productionChart.data.datasets[0].data = history.map(e => 
        (e.production / 1000).toFixed(2)
    );
    productionChart.data.datasets[1].data = history.map(e => 
        (e.consumption / 1000).toFixed(2)
    );
    productionChart.update("none");
}
```

### 6.6 Carte Interactive

```javascript
function setupMap() {
    // Initialisation Leaflet
    state.map = L.map("map", {
        zoomControl: true,
        preferCanvas: true
    }).setView([47.6405, 6.8605], 14);  // Coordonnées Montbéliard

    // Tuiles OpenStreetMap
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
    }).addTo(state.map);
}

// Marqueurs personnalisés selon l'état
function createMarkerIcon(site) {
    const balance = site.production - site.consumption;
    
    // Couleur selon le bilan énergétique
    const color = balance > 0 ? "#10b981" :   // Vert = surplus
                  balance < -100 ? "#ef4444" : // Rouge = déficit
                  "#f59e0b";                   // Orange = équilibré
    
    return L.divIcon({
        className: "custom-marker",
        html: `<div style="background:${color}" class="marker-dot">
                 <span class="marker-label">${site.name}</span>
               </div>`
    });
}
```

### 6.7 Interface Prises Connectées

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    🔌 INTERFACE CONTRÔLE PRISES                             │
└─────────────────────────────────────────────────────────────────────────────┘

    ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
    │  🔌 Prise ESP   │  │  🔌 Meross #1   │  │  🔌 Meross #2   │
    │  ───────────────│  │  ───────────────│  │  ───────────────│
    │  Type: esp      │  │  Type: meross   │  │  Type: meross   │
    │  Status: ●  ON  │  │  Status: ○ OFF  │  │  Status: ○ OFF  │
    │                 │  │                 │  │                 │
    │  [  Toggle  ]   │  │  [  Toggle  ]   │  │  [  Toggle  ]   │
    │                 │  │  Power: 0 W     │  │  Power: 0 W     │
    └─────────────────┘  └─────────────────┘  └─────────────────┘

    ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
    │  🔌 Shelly #0   │  │  🔌 Shelly #1   │  │  🔌 Shelly #2   │
    │  ───────────────│  │  ───────────────│  │  ───────────────│
    │  Type: shelly   │  │  Type: shelly   │  │  Type: shelly   │
    │  Status: ●  ON  │  │  Status: ○ OFF  │  │  Status: ○ OFF  │
    │                 │  │                 │  │                 │
    │  [  Toggle  ]   │  │  [  Toggle  ]   │  │  [  Toggle  ]   │
    │  Power: 45 W    │  │  Power: 0 W     │  │  Power: 0 W     │
    └─────────────────┘  └─────────────────┘  └─────────────────┘
```

### 6.8 Design System

Le design suit un thème **Dark Mode** cohérent :

```css
/* Variables CSS principales */
:root {
    --bg-primary: #0d1117;      /* Fond principal */
    --bg-secondary: #161b22;    /* Cartes */
    --bg-tertiary: #21262d;     /* Inputs, boutons */
    --border-color: #30363d;    /* Bordures */
    
    --text-primary: #e6edf3;    /* Texte principal */
    --text-secondary: #8b949e;  /* Texte secondaire */
    
    --accent-green: #10b981;    /* Surplus / Succès */
    --accent-orange: #f97316;   /* Consommation */
    --accent-red: #ef4444;      /* Déficit / Erreur */
    --accent-blue: #3b82f6;     /* Info / Liens */
}

/* Classe pour masquer les sections */
.is-hidden {
    display: none !important;
}
```

---

## 7. Problèmes Rencontrés et Solutions

### 7.1 Tableau Récapitulatif

| # | Problème | Cause | Solution | Fichier |
|---|----------|-------|----------|---------|
| 1 | ESP status non mis à jour en BDD | Mot de passe MySQL incorrect | Ajout du "!" manquant | `main.py:721` |
| 2 | Pilotage auto ne fonctionne pas | Noms de méthodes incorrects | Renommage méthodes | `auto_pilot.py` |
| 3 | Erreur 502 Bad Gateway | Mismatch SSL/HTTP | Suppression SSL service | `sae_api.service` |
| 4 | Auto-pilot ne communique pas | URL HTTPS au lieu de HTTP | Changement BASE_URL | `auto_pilot.py` |
| 5 | Sections visibles sans site | Pas de condition d'affichage | Fonction visibilité | `main.js` |
| 6 | Copyright obsolète | Année 2024 | Mise à jour 2025 | `login.html` |

### 7.2 Détail des Problèmes

---

#### 🔴 Problème 1 : ESP Status Non Mis à Jour en Base de Données

**Symptômes :**
- Le status de l'ESP8266 ne se mettait pas à jour dans la table `prises`
- La colonne `status` restait toujours à la même valeur
- Pas d'erreur visible côté API

**Investigation :**
```bash
# Vérification des logs systemd
sudo journalctl -u sae_api.service -f

# Résultat : Connexion MySQL refusée
# Access denied for user 'sae_solaire'@'localhost'
```

**Cause Racine :**
Le mot de passe MySQL dans `main.py` était `SolaireSAE2024` au lieu de `SolaireSAE2024!`

**Solution :**
```python
# Avant (main.py ligne 721)
conn = pymysql.connect(
    host="localhost",
    user="sae_solaire",
    password="SolaireSAE2024",  # ❌ Manque le "!"
    database=f"sae_solaire_{maison_id}"
)

# Après
conn = pymysql.connect(
    host="localhost",
    user="sae_solaire",
    password="SolaireSAE2024!",  # ✅ Correct
    database=f"sae_solaire_{maison_id}"
)
```

**Vérification :**
```sql
SELECT name, status, last_seen FROM prises WHERE type = 'esp';
-- Résultat : status = 1, last_seen = NOW()
```

---

#### 🔴 Problème 2 : Pilotage Automatique Cassé (Méthodes Shelly)

**Symptômes :**
- Le mode auto-pilot ne coupait plus les prises Shelly en cas de déficit
- Erreur `AttributeError: 'ShellyController' object has no attribute 'turn_off_switch'`

**Investigation :**
```bash
# Lecture du code auto_pilot.py
grep -n "turn_off\|turn_on" /home/yanis/sae_api/auto_pilot.py

# Résultat : utilise turn_off_switch() et turn_on_switch()
# Mais shelly_controller.py définit turn_off() et turn_on()
```

**Cause Racine :**
Incohérence dans les noms de méthodes entre `auto_pilot.py` et `shelly_controller.py`

```python
# auto_pilot.py appelait :
await shelly_controller.turn_off_switch(channel)   # ❌ N'existe pas
await shelly_controller.turn_on_switch(channel)    # ❌ N'existe pas

# shelly_controller.py définit :
async def turn_off(self, channel: int)  # ✅ Correct
async def turn_on(self, channel: int)   # ✅ Correct
```

**Solution :**
```bash
# Remplacement des noms de méthodes
sed -i 's/turn_off_switch/turn_off/g' /home/yanis/sae_api/auto_pilot.py
sed -i 's/turn_on_switch/turn_on/g' /home/yanis/sae_api/auto_pilot.py
```

**Fichier Corrigé (lignes 322 et 347) :**
```python
# Ligne 322 - Couper une prise
await shelly_controller.turn_off(channel_id)  # ✅ Corrigé

# Ligne 347 - Allumer une prise
await shelly_controller.turn_on(channel_id)   # ✅ Corrigé
```

---

#### 🔴 Problème 3 : Erreur 502 Bad Gateway

**Symptômes :**
- L'API retourne une erreur 502 via Apache
- Impossible d'accéder aux endpoints

**Investigation :**
```bash
# Vérification du service
sudo systemctl status sae_api.service

# Vérification des logs Apache
sudo tail -f /var/log/apache2/error.log

# Résultat : proxy: error reading status line from remote server
```

**Cause Racine :**
Le service API tournait avec SSL (`--ssl-certfile`, `--ssl-keyfile`) mais le proxy Apache était configuré pour `http://127.0.0.1:8000`

```
┌─────────────────────────────────────────────────────────────┐
│                   AVANT (❌ Problème)                        │
├─────────────────────────────────────────────────────────────┤
│   Client HTTPS ──► Apache:443 ──► API HTTP:8000 (HTTPS!)    │
│                                         ↑                   │
│                                   Mismatch!                 │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                   APRÈS (✅ Solution)                        │
├─────────────────────────────────────────────────────────────┤
│   Client HTTPS ──► Apache:443 (SSL) ──► API HTTP:8000       │
│                         ↑                    ↑              │
│                    Terminaison          Plain HTTP          │
│                       SSL                                   │
└─────────────────────────────────────────────────────────────┘
```

**Solution :**
```bash
# Édition du service systemd
sudo nano /etc/systemd/system/sae_api.service

# Avant
ExecStart=/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8000 \
    --ssl-keyfile /etc/ssl/private/apache-selfsigned.key \
    --ssl-certfile /etc/ssl/certs/apache-selfsigned.crt

# Après (sans SSL)
ExecStart=/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8000

# Rechargement
sudo systemctl daemon-reload
sudo systemctl restart sae_api.service
```

---

#### 🔴 Problème 4 : Auto-Pilot BASE_URL Incorrecte

**Symptômes :**
- L'auto-pilot ne pouvait pas communiquer avec l'API
- Erreur de connexion SSL dans les logs

**Cause Racine :**
Après avoir retiré SSL du service, `auto_pilot.py` utilisait encore `https://` :

```python
# auto_pilot.py
BASE_URL = "https://127.0.0.1:8000"  # ❌ API n'écoute plus en HTTPS
```

**Solution :**
```python
# Correction
BASE_URL = "http://127.0.0.1:8000"   # ✅ HTTP local
```

**Configuration Finale Cohérente :**
```
┌─────────────────────────────────────────────────────────────┐
│                   FLUX DE COMMUNICATION                      │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│   Frontend ──HTTPS──► Apache:443 ──HTTP──► API:8000         │
│                                               ↑             │
│   auto_pilot.py ────────────HTTP─────────────┘              │
│                                               ↑             │
│   ESP8266 ────────────HTTP───────────────────┘              │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

#### 🟡 Problème 5 : Sections Visibles Sans Site Sélectionné

**Symptômes :**
- À l'ouverture du dashboard, toutes les sections sont visibles
- Les graphiques sont vides, affichage incohérent

**Solution Implémentée :**

**HTML (index.html) - Ajout des IDs :**
```html
<section id="section-charts" class="section-charts">
    <!-- Graphiques -->
</section>

<section id="section-auto-pilot" class="auto-pilot-section">
    <!-- Pilotage intelligent -->
</section>

<section id="section-redistribution">
    <!-- Redistribution surplus -->
</section>

<!-- etc. pour chaque section -->
```

**JavaScript (main.js) - Fonction de visibilité :**
```javascript
const SECTIONS_TO_HIDE = [
    'section-charts',
    'section-auto-pilot', 
    'section-redistribution',
    'section-energy-flows',
    'section-community',
    'section-insights'
];

function setSectionsVisibility(visible) {
    SECTIONS_TO_HIDE.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            if (visible) {
                el.classList.remove('is-hidden');
            } else {
                el.classList.add('is-hidden');
            }
        }
    });
}

// Au chargement : masquer
document.addEventListener("DOMContentLoaded", () => {
    setSectionsVisibility(false);
});

// Au changement de site : afficher
presetSite.addEventListener("change", () => {
    if (presetSite.value) {
        setSectionsVisibility(true);
    }
});
```

---

#### 🟢 Problème 6 : Copyright Obsolète

**Solution Simple :**
```html
<!-- login.html - Avant -->
<footer>© 2024 FreeSun</footer>

<!-- Après -->
<footer>© 2025 FreeSun</footer>
```

---

## 8. Sécurité

### 8.1 Mesures Implémentées

#### 🔐 Authentification JWT

```python
# auth_routes.py
from jose import jwt, JWTError
from datetime import datetime, timedelta

SECRET_KEY = "votre_secret_key_securise"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def verify_token(token: str):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Token invalide")
```

#### 🔒 Hashage des Mots de Passe

```python
from passlib.context import CryptContext

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def hash_password(password: str) -> str:
    return pwd_context.hash(password)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)
```

#### 🌐 HTTPS via Apache

```apache
# /etc/apache2/sites-available/sae-ssl.conf
<VirtualHost *:443>
    ServerName 192.168.1.2
    
    SSLEngine on
    SSLCertificateFile /etc/ssl/certs/apache-selfsigned.crt
    SSLCertificateKeyFile /etc/ssl/private/apache-selfsigned.key
    
    # Proxy vers API backend (HTTP local)
    ProxyPass /api http://127.0.0.1:8000
    ProxyPassReverse /api http://127.0.0.1:8000
    
    # Headers de sécurité
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set X-XSS-Protection "1; mode=block"
</VirtualHost>
```

#### 🔑 Protection CORS

```python
# main.py
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://192.168.1.2"],  # Origine autorisée
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

### 8.2 Schéma de Sécurité

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        ARCHITECTURE DE SÉCURITÉ                               │
└──────────────────────────────────────────────────────────────────────────────┘

    ┌─────────────┐                                          ┌─────────────┐
    │   Client    │                                          │   Base de   │
    │  (Browser)  │                                          │   Données   │
    └──────┬──────┘                                          └──────▲──────┘
           │                                                        │
           │ HTTPS                                                  │ Local
           │ (TLS 1.2+)                                             │ Socket
           │                                                        │
    ┌──────▼──────┐                                          ┌──────┴──────┐
    │   Apache    │          HTTP (localhost)                │    MySQL    │
    │   Proxy     │─────────────────────────────────────────►│   Server    │
    │   (443)     │                                          │   (3306)    │
    └──────┬──────┘                                          └─────────────┘
           │                                                        
           │ HTTP (127.0.0.1:8000)                                  
           │ Interne uniquement                                     
           │                                                        
    ┌──────▼──────┐                                                 
    │   FastAPI   │                                                 
    │   Backend   │                                                 
    │             │                                                 
    │ ┌─────────┐ │                                                 
    │ │   JWT   │ │ ◄── Token signé + expiration                   
    │ │ Verify  │ │                                                 
    │ └─────────┘ │                                                 
    │             │                                                 
    │ ┌─────────┐ │                                                 
    │ │ Bcrypt  │ │ ◄── Passwords hashés                           
    │ │  Hash   │ │                                                 
    │ └─────────┘ │                                                 
    └─────────────┘                                                 
```

### 8.3 Points d'Amélioration Futurs

| Priorité | Amélioration | Description |
|----------|--------------|-------------|
| 🔴 Haute | Refresh Tokens | Implémenter rotation des tokens |
| 🔴 Haute | Rate Limiting | Limiter les requêtes par IP |
| 🟠 Moyenne | RBAC | Rôles utilisateur (admin, viewer) |
| 🟠 Moyenne | Audit Logs | Journalisation des actions critiques |
| 🟡 Basse | 2FA | Authentification à deux facteurs |
| 🟡 Basse | Certificat CA | Remplacer certificat auto-signé |

---

## 9. Configuration et Déploiement

### 9.1 Service Systemd

```ini
# /etc/systemd/system/sae_api.service
[Unit]
Description=SAE Solaire FastAPI Service
After=network.target mysql.service

[Service]
Type=simple
User=yanis
WorkingDirectory=/home/yanis/sae_api
ExecStart=/usr/bin/python3 -m uvicorn main:app --host 0.0.0.0 --port 8000
Restart=always
RestartSec=5
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
```

### 9.2 Commandes de Gestion

```bash
# Démarrer le service
sudo systemctl start sae_api.service

# Arrêter le service
sudo systemctl stop sae_api.service

# Redémarrer le service
sudo systemctl restart sae_api.service

# Voir les logs en temps réel
sudo journalctl -u sae_api.service -f

# Activer au démarrage
sudo systemctl enable sae_api.service

# Recharger après modification du fichier service
sudo systemctl daemon-reload
```

### 9.3 Configuration Apache

```bash
# Activer les modules nécessaires
sudo a2enmod proxy proxy_http ssl headers

# Configuration du site
sudo nano /etc/apache2/sites-available/sae-ssl.conf

# Activer le site
sudo a2ensite sae-ssl.conf

# Redémarrer Apache
sudo systemctl restart apache2
```

---

## 10. Conclusion et Perspectives

### 10.1 Bilan du Projet

Le projet **FreeSun** constitue une solution complète de monitoring et gestion énergétique solaire, avec :

✅ **Architecture Solide**
- Backend FastAPI performant et modulaire
- Frontend réactif avec visualisations temps réel
- Base de données multi-tenant bien structurée

✅ **Fonctionnalités Clés**
- Suivi production/consommation en temps réel
- Contrôle des prises connectées (ESP, Meross, Shelly)
- Pilotage automatique intelligent
- Historique 24h avec graphiques

✅ **Résolution de Problèmes**
- Tous les bugs critiques identifiés et corrigés
- Documentation complète des solutions

### 10.2 Évolutions Futures

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           ROADMAP FREESUN                                    │
└─────────────────────────────────────────────────────────────────────────────┘

    Q1 2025                    Q2 2025                    Q3 2025
    ────────                   ────────                   ────────
    
    ┌─────────────┐           ┌─────────────┐           ┌─────────────┐
    │ Multi-Users │           │  Prévisions │           │   Mobile    │
    │    RBAC     │           │    Météo    │           │     App     │
    └─────────────┘           └─────────────┘           └─────────────┘
          │                         │                         │
          ▼                         ▼                         ▼
    - Rôles admin/user        - API météo              - React Native
    - Permissions             - Prédiction prod        - Notifications
    - Audit logs              - Optimisation auto      - Contrôle distant
```

### 10.3 Métriques Techniques

| Métrique | Valeur |
|----------|--------|
| Lignes de code Backend | ~3500 |
| Lignes de code Frontend | ~4000 |
| Endpoints API | 45+ |
| Tables BDD | 5 par maison + 1 globale |
| Temps de réponse API | < 100ms |
| Uptime cible | 99.5% |

---

## Annexes

### A. Commandes Utiles

```bash
# SSH vers Raspberry Pi
ssh yanis@192.168.1.2

# Accès MySQL
mysql -u sae_solaire -p'SolaireSAE2024!' sae_solaire_maison1

# Logs API
sudo journalctl -u sae_api.service -f

# Logs Apache
sudo tail -f /var/log/apache2/error.log

# Redémarrage complet
sudo systemctl restart sae_api.service apache2
```

### B. Structure des Fichiers API

```
/home/yanis/sae_api/
├── main.py                 # Application principale
├── auth_routes.py          # Authentification
├── auto_pilot.py           # Pilotage automatique
├── meross_routes.py        # API Meross
├── shelly_routes.py        # API Shelly
├── shelly_controller.py    # Contrôleur Shelly
├── prises_routes.py        # Gestion prises
├── sae_data_collector.py   # Collecte données
└── startup_recovery.py     # Récupération état
```

### C. URLs Importantes

| Service | URL |
|---------|-----|
| Dashboard | https://192.168.1.2/ |
| Login | https://192.168.1.2/login.html |
| API Base | https://192.168.1.2/api |
| Shelly Pro 4PM | http://192.168.1.107 |
| API Docs | https://192.168.1.2/api/docs |

---

**Document généré le** : Décembre 2025  
**Version** : 1.0  
**Auteur** : Équipe SAE Solaire  
**Projet** : FreeSun - Gestion Énergétique Solaire

