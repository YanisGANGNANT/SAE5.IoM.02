/*M!999999\- enable the sandbox mode */ 
-- MariaDB dump 10.19  Distrib 10.11.14-MariaDB, for debian-linux-gnu (aarch64)
--
-- Host: localhost    Database: sae_solaire_global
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
-- Temporary table structure for view `etat_actuel`
--

DROP TABLE IF EXISTS `etat_actuel`;
/*!50001 DROP VIEW IF EXISTS `etat_actuel`*/;
SET @saved_cs_client     = @@character_set_client;
SET character_set_client = utf8mb4;
/*!50001 CREATE VIEW `etat_actuel` AS SELECT
 1 AS `id`,
  1 AS `nom`,
  1 AS `est_connectee`,
  1 AS `consommation_wh`,
  1 AS `production_wh`,
  1 AS `bilan_wh`,
  1 AS `heure` */;
SET character_set_client = @saved_cs_client;

--
-- Table structure for table `etat_reseau`
--

DROP TABLE IF EXISTS `etat_reseau`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `etat_reseau` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `maison_id` int(11) NOT NULL,
  `production_actuelle` decimal(10,2) DEFAULT 0.00,
  `consommation_actuelle` decimal(10,2) DEFAULT 0.00,
  `surplus` decimal(10,2) DEFAULT 0.00,
  `deficit` decimal(10,2) DEFAULT 0.00,
  `etat` enum('SURPRODUCTION','EQUILIBRE','SOUS-PRODUCTION') DEFAULT 'EQUILIBRE',
  `timestamp` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_maison` (`maison_id`),
  CONSTRAINT `etat_reseau_ibfk_1` FOREIGN KEY (`maison_id`) REFERENCES `maisons` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `logs_production`
--

DROP TABLE IF EXISTS `logs_production`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `logs_production` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `maison_id` int(11) NOT NULL,
  `message` varchar(500) DEFAULT NULL,
  `level` enum('INFO','WARNING','ERROR') DEFAULT 'INFO',
  `timestamp` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `maison_id` (`maison_id`),
  CONSTRAINT `logs_production_ibfk_1` FOREIGN KEY (`maison_id`) REFERENCES `maisons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `logs_reseau`
--

DROP TABLE IF EXISTS `logs_reseau`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `logs_reseau` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `maison_id` int(11) NOT NULL,
  `heure` datetime NOT NULL COMMENT 'Horodatage arrondi à l heure',
  `est_connectee` tinyint(1) DEFAULT 1,
  `consommation_wh` decimal(10,2) DEFAULT 0.00 COMMENT 'Consommation en Wh',
  `production_wh` decimal(10,2) DEFAULT 0.00 COMMENT 'Production en Wh',
  `bilan_wh` decimal(10,2) GENERATED ALWAYS AS (`production_wh` - `consommation_wh`) STORED COMMENT 'Positif=surplus, Négatif=déficit',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_maison_heure` (`maison_id`,`heure`),
  KEY `idx_heure` (`heure`),
  KEY `idx_maison` (`maison_id`),
  CONSTRAINT `logs_reseau_ibfk_1` FOREIGN KEY (`maison_id`) REFERENCES `maisons` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=342 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `maisons`
--

DROP TABLE IF EXISTS `maisons`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `maisons` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nom` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `db_name` varchar(100) NOT NULL COMMENT 'Nom de la DB associée',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `latitude` decimal(10,8) DEFAULT 43.60470000,
  `longitude` decimal(11,8) DEFAULT 1.44420000,
  PRIMARY KEY (`id`),
  UNIQUE KEY `nom` (`nom`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Final view structure for view `etat_actuel`
--

/*!50001 DROP VIEW IF EXISTS `etat_actuel`*/;
/*!50001 SET @saved_cs_client          = @@character_set_client */;
/*!50001 SET @saved_cs_results         = @@character_set_results */;
/*!50001 SET @saved_col_connection     = @@collation_connection */;
/*!50001 SET character_set_client      = utf8mb3 */;
/*!50001 SET character_set_results     = utf8mb3 */;
/*!50001 SET collation_connection      = utf8mb3_general_ci */;
/*!50001 CREATE ALGORITHM=UNDEFINED */
/*!50013 DEFINER=`root`@`localhost` SQL SECURITY DEFINER */
/*!50001 VIEW `etat_actuel` AS select `m`.`id` AS `id`,`m`.`nom` AS `nom`,`l`.`est_connectee` AS `est_connectee`,`l`.`consommation_wh` AS `consommation_wh`,`l`.`production_wh` AS `production_wh`,`l`.`bilan_wh` AS `bilan_wh`,`l`.`heure` AS `heure` from (`maisons` `m` left join `logs_reseau` `l` on(`m`.`id` = `l`.`maison_id`)) where `l`.`heure` = (select max(`logs_reseau`.`heure`) from `logs_reseau` where `logs_reseau`.`maison_id` = `m`.`id`) */;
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

-- Dump completed on 2025-12-04 11:14:00
