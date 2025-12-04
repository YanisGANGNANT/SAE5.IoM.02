#!/bin/bash
# ============================================================================
# FreeSun - Script d'installation
# Raspberry Pi OS / Debian
# ============================================================================

set -e

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║           FreeSun - Installation automatique                   ║"
echo "╚════════════════════════════════════════════════════════════════╝"

# Variables
API_DIR="/home/yanis/sae_api"
WEB_DIR="/var/www/html"
MYSQL_USER="sae_solaire"
MYSQL_PASS="SolaireSAE2024!"

# Couleurs
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

print_status() {
    echo -e "${GREEN}[✓]${NC} $1"
}

print_error() {
    echo -e "${RED}[✗]${NC} $1"
}

# ============================================================================
# 1. Mise à jour système
# ============================================================================
echo ""
echo "1. Mise à jour du système..."
sudo apt update && sudo apt upgrade -y
print_status "Système mis à jour"

# ============================================================================
# 2. Installation des paquets
# ============================================================================
echo ""
echo "2. Installation des paquets..."
sudo apt install -y \
    python3 python3-pip python3-venv \
    apache2 libapache2-mod-proxy-html \
    mariadb-server \
    mosquitto mosquitto-clients \
    git curl
print_status "Paquets installés"

# ============================================================================
# 3. Configuration Apache
# ============================================================================
echo ""
echo "3. Configuration Apache..."
sudo a2enmod proxy proxy_http ssl headers rewrite
sudo cp config/apache/000-default.conf /etc/apache2/sites-available/
sudo cp config/apache/default-ssl.conf /etc/apache2/sites-available/
sudo a2ensite default-ssl
sudo systemctl restart apache2
print_status "Apache configuré"

# ============================================================================
# 4. Configuration MySQL
# ============================================================================
echo ""
echo "4. Configuration MySQL..."
sudo systemctl start mariadb
sudo systemctl enable mariadb

# Initialiser la base de données
sudo mysql < database/init.sql
print_status "Base de données initialisée"

# ============================================================================
# 5. Configuration Mosquitto
# ============================================================================
echo ""
echo "5. Configuration Mosquitto..."
sudo cp config/mosquitto/mosquitto.conf /etc/mosquitto/mosquitto.conf

# Créer l'utilisateur MQTT
sudo mosquitto_passwd -c /etc/mosquitto/passwd admin << EOF
tpRT9025
tpRT9025
EOF

sudo systemctl restart mosquitto
sudo systemctl enable mosquitto
print_status "Mosquitto configuré"

# ============================================================================
# 6. Installation API Python
# ============================================================================
echo ""
echo "6. Installation de l'API Python..."
mkdir -p $API_DIR
cp -r api/* $API_DIR/

cd $API_DIR
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
deactivate

print_status "API Python installée"

# ============================================================================
# 7. Installation du service systemd
# ============================================================================
echo ""
echo "7. Configuration du service systemd..."
sudo cp config/systemd/sae_api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable sae_api.service
sudo systemctl start sae_api.service
print_status "Service systemd configuré"

# ============================================================================
# 8. Déploiement Frontend
# ============================================================================
echo ""
echo "8. Déploiement du frontend..."
sudo rm -rf $WEB_DIR/*
sudo cp frontend/index.html $WEB_DIR/
sudo cp frontend/login.html $WEB_DIR/
sudo cp frontend/js/main.js $WEB_DIR/
sudo cp frontend/css/style.css $WEB_DIR/
sudo cp frontend/assets/* $WEB_DIR/
sudo chown -R www-data:www-data $WEB_DIR
print_status "Frontend déployé"

# ============================================================================
# 9. Vérification finale
# ============================================================================
echo ""
echo "════════════════════════════════════════════════════════════════"
echo "                    Vérification des services"
echo "════════════════════════════════════════════════════════════════"

check_service() {
    if systemctl is-active --quiet $1; then
        print_status "$1 est actif"
    else
        print_error "$1 n'est pas actif"
    fi
}

check_service apache2
check_service mariadb
check_service mosquitto
check_service sae_api

echo ""
echo "════════════════════════════════════════════════════════════════"
echo -e "${GREEN}Installation terminée !${NC}"
echo ""
echo "Accès au dashboard : https://$(hostname -I | awk '{print $1}')"
echo "API Documentation  : https://$(hostname -I | awk '{print $1}')/api/docs"
echo "════════════════════════════════════════════════════════════════"
