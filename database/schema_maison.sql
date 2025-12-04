/*M!999999\- enable the sandbox mode */ 
-- MariaDB dump 10.19  Distrib 10.11.14-MariaDB, for debian-linux-gnu (aarch64)
--
-- Host: localhost    Database: sae_solaire_maison1
-- ------------------------------------------------------
-- Server version	10.11.14-MariaDB-0+deb12u2

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `consommation`
--

DROP TABLE IF EXISTS `consommation`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `consommation` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `prise_id` int(11) NOT NULL,
  `heure` datetime NOT NULL COMMENT 'Horodatage arrondi à l heure',
  `puissance_w` decimal(10,2) DEFAULT 0.00 COMMENT 'Puissance en W',
  `energie_wh` decimal(10,2) DEFAULT 0.00 COMMENT 'Énergie consommée en Wh',
  `etat` tinyint(1) DEFAULT 1 COMMENT 'Prise allumée ou non',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_prise_heure` (`prise_id`,`heure`),
  KEY `idx_heure` (`heure`),
  KEY `idx_prise` (`prise_id`),
  CONSTRAINT `consommation_ibfk_1` FOREIGN KEY (`prise_id`) REFERENCES `prises` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=165 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Temporary table structure for view `consommation_totale`
--

DROP TABLE IF EXISTS `consommation_totale`;
/*!50001 DROP VIEW IF EXISTS `consommation_totale`*/;
SET @saved_cs_client     = @@character_set_client;
SET character_set_client = utf8mb4;
/*!50001 CREATE VIEW `consommation_totale` AS SELECT
 1 AS `heure`,
  1 AS `total_puissance_w`,
  1 AS `total_energie_wh`,
  1 AS `nb_prises_actives` */;
SET character_set_client = @saved_cs_client;

--
-- Table structure for table `prises`
--

DROP TABLE IF EXISTS `prises`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `prises` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nom` varchar(50) NOT NULL COMMENT 'prise1, prise2, etc.',
  `description` varchar(255) DEFAULT NULL,
  `type_appareil` varchar(100) DEFAULT NULL COMMENT 'Type appareil branché',
  `mqtt_topic` varchar(255) DEFAULT NULL COMMENT 'Topic MQTT pour contrôle',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `ip_address` varchar(15) DEFAULT NULL,
  `status` enum('on','off') DEFAULT 'off',
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `meross_uuid` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `nom` (`nom`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `production`
--

DROP TABLE IF EXISTS `production`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `production` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `heure` datetime NOT NULL COMMENT 'Horodatage arrondi à l heure',
  `device_sn` varchar(50) DEFAULT NULL COMMENT 'Numéro de série onduleur',
  `device_id` int(11) DEFAULT NULL COMMENT 'ID appareil',
  `device_state` tinyint(4) DEFAULT 1 COMMENT 'État: 1=actif',
  `collection_time` int(11) DEFAULT NULL COMMENT 'Timestamp Unix de la collecte',
  `system_time` varchar(50) DEFAULT NULL COMMENT 'Heure système onduleur',
  `dc_input_power_w` decimal(10,2) DEFAULT NULL COMMENT 'Puissance DC entrée (W)',
  `grid_power_w` decimal(10,2) DEFAULT NULL COMMENT 'Puissance réseau (W) - négatif=injection',
  `consumption_power_w` decimal(10,2) DEFAULT NULL COMMENT 'Puissance consommation totale (W)',
  `inverter_status` varchar(50) DEFAULT NULL COMMENT 'Statut onduleur',
  `raw_json` text DEFAULT NULL COMMENT 'JSON brut pour debug',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_heure` (`heure`),
  KEY `idx_heure` (`heure`)
) ENGINE=InnoDB AUTO_INCREMENT=165 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `system_config`
--

DROP TABLE IF EXISTS `system_config`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `system_config` (
  `config_key` varchar(50) NOT NULL,
  `config_value` varchar(255) DEFAULT NULL,
  `last_update` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `username` varchar(50) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `display_name` varchar(100) DEFAULT NULL,
  `maison_id` int(11) DEFAULT NULL,
  `is_admin` tinyint(1) DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `last_login` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Final view structure for view `consommation_totale`
--

/*!50001 DROP VIEW IF EXISTS `consommation_totale`*/;
/*!50001 SET @saved_cs_client          = @@character_set_client */;
/*!50001 SET @saved_cs_results         = @@character_set_results */;
/*!50001 SET @saved_col_connection     = @@collation_connection */;
/*!50001 SET character_set_client      = utf8mb3 */;
/*!50001 SET character_set_results     = utf8mb3 */;
/*!50001 SET collation_connection      = utf8mb3_general_ci */;
/*!50001 CREATE ALGORITHM=UNDEFINED */
/*!50013 DEFINER=`root`@`localhost` SQL SECURITY DEFINER */
/*!50001 VIEW `consommation_totale` AS select `consommation`.`heure` AS `heure`,sum(`consommation`.`puissance_w`) AS `total_puissance_w`,sum(`consommation`.`energie_wh`) AS `total_energie_wh`,count(0) AS `nb_prises_actives` from `consommation` where `consommation`.`etat` = 1 group by `consommation`.`heure` */;
/*!50001 SET character_set_client      = @saved_cs_client */;
/*!50001 SET character_set_results     = @saved_cs_results */;
/*!50001 SET collation_connection      = @saved_col_connection */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2025-12-04 11:14:04
