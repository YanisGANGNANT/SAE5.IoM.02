# 🌞 FreeSun - Gestion Énergétique Solaire

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Python 3.9+](https://img.shields.io/badge/python-3.9+-blue.svg)](https://www.python.org/downloads/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.100+-green.svg)](https://fastapi.tiangolo.com/)

> Système de monitoring et gestion intelligente de l'énergie solaire pour maisons connectées.

## 📋 Table des matières

- [Fonctionnalités](#-fonctionnalités)
- [Architecture](#-architecture)
- [Prérequis](#-prérequis)
- [Installation](#-installation)
- [Configuration](#-configuration)
- [Utilisation](#-utilisation)
- [API Documentation](#-api-documentation)
- [Hardware Supporté](#-hardware-supporté)
- [Structure du Projet](#-structure-du-projet)
- [Contribuer](#-contribuer)
- [Licence](#-licence)

## ✨ Fonctionnalités

### Monitoring Temps Réel
- 📊 **Graphiques interactifs** - Production et consommation sur 24h
- 🗺️ **Carte interactive** - Visualisation géographique des sites
- ⚡ **Bilan énergétique** - Surplus/Déficit en temps réel

### Contrôle Intelligent
- 🔌 **Gestion des prises** - Contrôle ON/OFF à distance
- 🤖 **Pilotage automatique** - Optimisation basée sur la production solaire
- 🔄 **Redistribution surplus** - Partage d'énergie entre utilisateurs

### Sécurité
- 🔐 **Authentification JWT** - Connexion sécurisée
- 🔒 **HTTPS** - Communications chiffrées
- 👥 **Multi-utilisateurs** - Gestion des accès

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           ARCHITECTURE FREESUN                               │
└─────────────────────────────────────────────────────────────────────────────┘

    ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
    │   Frontend   │     │   Backend    │     │   Database   │
    │   (HTML/JS)  │────▶│  (FastAPI)   │────▶│   (MySQL)    │
    └──────────────┘     └──────────────┘     └──────────────┘
           │                    │                    
           │                    │                    
           ▼                    ▼                    
    ┌──────────────┐     ┌──────────────┐           
    │    Apache    │     │   Mosquitto  │           
    │  (Reverse    │     │    (MQTT)    │           
    │   Proxy)     │     └──────────────┘           
    └──────────────┘            │                   
                                │                   
           ┌────────────────────┼────────────────────┐
           │                    │                    │
           ▼                    ▼                    ▼
    ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
    │  ESP8266     │     │   Meross     │     │   Shelly     │
    │  (Capteur)   │     │  (Prises)    │     │  Pro 4PM     │
    └──────────────┘     └──────────────┘     └──────────────┘
```

## 📦 Prérequis

### Matériel
- **Raspberry Pi 4** (4GB+ RAM recommandé)
- **Carte SD** 32GB+ (Class 10)
- Connexion réseau (Ethernet ou WiFi)

### Logiciels
- Raspberry Pi OS (Bullseye ou plus récent)
- Python 3.9+
- MariaDB/MySQL 10.5+
- Apache 2.4+
- Mosquitto 2.0+

## 🚀 Installation

### Installation Automatique

```bash
# Cloner le repository
git clone https://github.com/TetoSolis/SAE_Solaire.git
cd SAE_Solaire

# Rendre le script exécutable
chmod +x install.sh

# Lancer l'installation
sudo ./install.sh
```

### Installation Manuelle

<details>
<summary>Cliquer pour voir les étapes détaillées</summary>

#### 1. Installer les dépendances

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y python3 python3-pip python3-venv \
    apache2 mariadb-server mosquitto mosquitto-clients git
```

#### 2. Configurer MySQL

```bash
sudo mysql < database/init.sql
```

#### 3. Déployer l'API

```bash
mkdir -p /home/yanis/sae_api
cp -r api/* /home/yanis/sae_api/
cd /home/yanis/sae_api
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

#### 4. Configurer le service

```bash
sudo cp config/systemd/sae_api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now sae_api.service
```

#### 5. Configurer Apache

```bash
sudo a2enmod proxy proxy_http ssl headers rewrite
sudo cp config/apache/*.conf /etc/apache2/sites-available/
sudo a2ensite default-ssl
sudo systemctl restart apache2
```

#### 6. Déployer le frontend

```bash
sudo cp frontend/index.html frontend/login.html /var/www/html/
sudo cp frontend/js/main.js /var/www/html/
sudo cp frontend/css/style.css /var/www/html/
sudo cp frontend/assets/* /var/www/html/
```

</details>

## ⚙️ Configuration

### Fichiers de configuration

| Fichier | Description |
|---------|-------------|
| `api/meross_config.json` | Identifiants Meross Cloud |
| `api/shelly_config.json` | Adresse IP du Shelly |
| `config/mosquitto/mosquitto.conf` | Configuration broker MQTT |
| `config/apache/default-ssl.conf` | Configuration Apache SSL |

### Variables d'environnement

```bash
# Créer un fichier .env dans /home/yanis/sae_api/
MYSQL_HOST=localhost
MYSQL_USER=sae_solaire
MYSQL_PASSWORD=VotreMotDePasse
MQTT_HOST=localhost
MQTT_PORT=1884
JWT_SECRET=your_secret_key_here
```

## 📱 Utilisation

### Accès au Dashboard

```
https://IP_RASPBERRY/           # Dashboard principal
https://IP_RASPBERRY/login.html # Page de connexion
https://IP_RASPBERRY/api/docs   # Documentation API (Swagger)
```

### Commandes utiles

```bash
# Status des services
sudo systemctl status sae_api apache2 mosquitto mariadb

# Logs de l'API
sudo journalctl -u sae_api.service -f

# Redémarrer l'API
sudo systemctl restart sae_api.service
```

## 📚 API Documentation

L'API REST est accessible sur `/api` et documentée via Swagger UI.

### Endpoints principaux

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `POST` | `/api/auth/login` | Authentification |
| `GET` | `/api/maisons` | Liste des sites |
| `GET` | `/api/maisons/{id}/production` | Données de production |
| `GET` | `/api/maisons/{id}/prises` | Liste des prises |
| `POST` | `/api/shelly/toggle/{channel}` | Toggle prise Shelly |
| `POST` | `/api/meross/toggle/{device_id}` | Toggle prise Meross |

## 🔧 Hardware Supporté

### Prises Connectées

| Appareil | Type | Protocole | Fonctionnalités |
|----------|------|-----------|-----------------|
| **Shelly Pro 4PM** | Multi-sorties | HTTP/MQTT | 4 canaux, mesure puissance |
| **Meross MSS315** | Prise simple | Cloud API | ON/OFF, mesure puissance |
| **ESP8266** | DIY | MQTT | Capteur production |

### Configuration ESP8266

Le code Arduino/ESP8266 est disponible dans `esp8266/esp8266.cpp`.

```cpp
// Configuration WiFi
const char* ssid = "VOTRE_SSID";
const char* password = "VOTRE_PASSWORD";

// Configuration MQTT
const char* mqtt_server = "192.168.1.2";
const uint16_t mqtt_port = 1883;
```

## 📁 Structure du Projet

```
SAE_Solaire/
├── api/                        # Backend FastAPI
│   ├── main.py                 # Application principale
│   ├── auth_routes.py          # Authentification
│   ├── auto_pilot.py           # Pilotage automatique
│   ├── meross_routes.py        # API Meross
│   ├── meross_controller.py    # Contrôleur Meross
│   ├── shelly_routes.py        # API Shelly
│   ├── shelly_controller.py    # Contrôleur Shelly
│   ├── prises_routes.py        # Gestion prises
│   ├── sae_data_collector.py   # Collecte données
│   ├── startup_recovery.py     # Récupération état
│   └── requirements.txt        # Dépendances Python
│
├── frontend/                   # Interface web
│   ├── index.html              # Dashboard
│   ├── login.html              # Page connexion
│   ├── js/main.js              # Logique JavaScript
│   ├── css/style.css           # Styles
│   └── assets/                 # Logo, favicon
│
├── config/                     # Fichiers de configuration
│   ├── apache/                 # Configuration Apache
│   ├── systemd/                # Service systemd
│   └── mosquitto/              # Configuration MQTT
│
├── database/                   # Scripts SQL
│   └── init.sql                # Initialisation BDD
│
├── esp8266/                    # Code microcontrôleur
│   └── esp8266.cpp             # Capteur production
│
├── docs/                       # Documentation
│   └── RAPPORT_TECHNIQUE.md    # Rapport technique
│
├── install.sh                  # Script d'installation
├── README.md                   # Ce fichier
├── LICENSE                     # Licence MIT
└── .gitignore                  # Fichiers ignorés
```

## 🤝 Contribuer

Les contributions sont les bienvenues ! 

1. Fork le projet
2. Créer une branche (`git checkout -b feature/AmazingFeature`)
3. Commit les changements (`git commit -m 'Add AmazingFeature'`)
4. Push sur la branche (`git push origin feature/AmazingFeature`)
5. Ouvrir une Pull Request

## 📝 Licence

Ce projet est sous licence MIT. Voir le fichier [LICENSE](LICENSE) pour plus de détails.

---

## 👥 Équipe

Projet réalisé dans le cadre de la **SAE 5 - IOM** à l'IUT de Belfort-Montbéliard.

---

<p align="center">
  <strong>FreeSun</strong> - Gérez votre énergie solaire intelligemment 🌞
</p>
