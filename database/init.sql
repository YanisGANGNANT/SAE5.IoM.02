-- ============================================================================
-- FreeSun - Schéma de Base de Données
-- Script d'initialisation complet
-- ============================================================================

-- Création de l'utilisateur MySQL
CREATE USER IF NOT EXISTS 'sae_solaire'@'localhost' IDENTIFIED BY 'SolaireSAE2024!';

-- ============================================================================
-- BASE DE DONNÉES GLOBALE
-- ============================================================================
CREATE DATABASE IF NOT EXISTS sae_solaire_global CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON sae_solaire_global.* TO 'sae_solaire'@'localhost';

USE sae_solaire_global;

-- Table des maisons/sites
CREATE TABLE IF NOT EXISTS maisons (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    adresse VARCHAR(255),
    latitude DECIMAL(10, 8),
    longitude DECIMAL(11, 8),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Insertion des maisons par défaut
INSERT INTO maisons (nom, adresse, latitude, longitude) VALUES
('Maison 1', 'IUT Belfort-Montbéliard', 47.6405, 6.8605),
('Maison 2', 'Site Secondaire', 47.6410, 6.8610),
('Maison 3', 'Site Tertiaire', 47.6415, 6.8615)
ON DUPLICATE KEY UPDATE nom = nom;

-- ============================================================================
-- BASE DE DONNÉES PAR MAISON (Template pour maison1, maison2, maison3)
-- ============================================================================

-- Créer les bases pour chaque maison
CREATE DATABASE IF NOT EXISTS sae_solaire_maison1 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS sae_solaire_maison2 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS sae_solaire_maison3 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

GRANT ALL PRIVILEGES ON sae_solaire_maison1.* TO 'sae_solaire'@'localhost';
GRANT ALL PRIVILEGES ON sae_solaire_maison2.* TO 'sae_solaire'@'localhost';
GRANT ALL PRIVILEGES ON sae_solaire_maison3.* TO 'sae_solaire'@'localhost';

-- ============================================================================
-- TABLES POUR MAISON 1 (Répéter pour maison2 et maison3)
-- ============================================================================
USE sae_solaire_maison1;

-- Table des utilisateurs
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'user', 'viewer') DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    is_active BOOLEAN DEFAULT TRUE
) ENGINE=InnoDB;

-- Table de production solaire
CREATE TABLE IF NOT EXISTS production (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL COMMENT 'Puissance en Watts',
    source VARCHAR(50) DEFAULT 'panneau_solaire'
) ENGINE=InnoDB;

-- Table de consommation par prise
CREATE TABLE IF NOT EXISTS consommation (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    prise_id INT NOT NULL,
    puissance DECIMAL(10, 2) NOT NULL COMMENT 'Puissance en Watts',
    FOREIGN KEY (prise_id) REFERENCES prises(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Table de consommation totale
CREATE TABLE IF NOT EXISTS consommation_totale (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL COMMENT 'Puissance totale en Watts'
) ENGINE=InnoDB;

-- Table des prises connectées
CREATE TABLE IF NOT EXISTS prises (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    type ENUM('esp', 'meross', 'shelly') NOT NULL,
    channel INT DEFAULT 0 COMMENT 'Canal pour Shelly multi-sorties',
    status BOOLEAN DEFAULT FALSE,
    power DECIMAL(10, 2) DEFAULT 0 COMMENT 'Puissance actuelle en Watts',
    priority INT DEFAULT 5 COMMENT 'Priorité pour le pilotage auto (1-10)',
    auto_control BOOLEAN DEFAULT TRUE COMMENT 'Peut être contrôlée automatiquement',
    device_id VARCHAR(100) COMMENT 'ID unique du device (UUID Meross, etc.)',
    ip_address VARCHAR(45) COMMENT 'Adresse IP pour Shelly',
    last_seen TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Table de configuration système
CREATE TABLE IF NOT EXISTS system_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    config_key VARCHAR(50) NOT NULL UNIQUE,
    config_value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Insertion de la configuration par défaut
INSERT INTO system_config (config_key, config_value) VALUES
('auto_pilot_enabled', 'false'),
('auto_pilot_threshold', '100'),
('refresh_rate', '5000'),
('surplus_redistribution', 'false')
ON DUPLICATE KEY UPDATE config_value = config_value;

-- Index pour performances
CREATE INDEX idx_production_timestamp ON production(timestamp);
CREATE INDEX idx_consommation_timestamp ON consommation(timestamp);
CREATE INDEX idx_consommation_totale_timestamp ON consommation_totale(timestamp);
CREATE INDEX idx_prises_type ON prises(type);

-- ============================================================================
-- RÉPÉTER POUR MAISON 2
-- ============================================================================
USE sae_solaire_maison2;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'user', 'viewer') DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    is_active BOOLEAN DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS prises (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    type ENUM('esp', 'meross', 'shelly') NOT NULL,
    channel INT DEFAULT 0,
    status BOOLEAN DEFAULT FALSE,
    power DECIMAL(10, 2) DEFAULT 0,
    priority INT DEFAULT 5,
    auto_control BOOLEAN DEFAULT TRUE,
    device_id VARCHAR(100),
    ip_address VARCHAR(45),
    last_seen TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS production (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL,
    source VARCHAR(50) DEFAULT 'panneau_solaire'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS consommation (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    prise_id INT NOT NULL,
    puissance DECIMAL(10, 2) NOT NULL,
    FOREIGN KEY (prise_id) REFERENCES prises(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS consommation_totale (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS system_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    config_key VARCHAR(50) NOT NULL UNIQUE,
    config_value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ============================================================================
-- RÉPÉTER POUR MAISON 3
-- ============================================================================
USE sae_solaire_maison3;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'user', 'viewer') DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    is_active BOOLEAN DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS prises (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    type ENUM('esp', 'meross', 'shelly') NOT NULL,
    channel INT DEFAULT 0,
    status BOOLEAN DEFAULT FALSE,
    power DECIMAL(10, 2) DEFAULT 0,
    priority INT DEFAULT 5,
    auto_control BOOLEAN DEFAULT TRUE,
    device_id VARCHAR(100),
    ip_address VARCHAR(45),
    last_seen TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS production (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL,
    source VARCHAR(50) DEFAULT 'panneau_solaire'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS consommation (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    prise_id INT NOT NULL,
    puissance DECIMAL(10, 2) NOT NULL,
    FOREIGN KEY (prise_id) REFERENCES prises(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS consommation_totale (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    puissance DECIMAL(10, 2) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS system_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    config_key VARCHAR(50) NOT NULL UNIQUE,
    config_value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

FLUSH PRIVILEGES;

-- ============================================================================
-- FIN DU SCRIPT
-- ============================================================================
