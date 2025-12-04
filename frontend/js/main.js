/*
	Tableau de bord énergétique local.
	Toutes les données réelles doivent transiter via MQTT (WebSocket) sur le réseau local.
	Le code embarque des données simulées pour démonstration lorsque le broker n'est pas disponible.
*/

// ============= CONFIGURATION DÉVELOPPEMENT =============
// Mettre à true pour activer le pilotage automatique des prises (surplus/déficit)
// Mettre à false pendant le développement pour éviter les changements d'état automatiques
const AUTO_PILOT_ENABLED = false;
// =======================================================

const MQTT_CONFIG = {
	// WebSocket via reverse proxy Apache HTTPS
	host: "wss://192.168.1.2/mqtt",
	options: {
		clientId: `solar-dashboard-${Math.random().toString(16).slice(2)}`,
		username: "admin",
		password: "tpRT9025",
		keepalive: 30,
		clean: true,
		reconnectPeriod: 2000,
	},
};

const TOPICS = {
	siteMetrics: "grid/sites/+/metrics",
	siteRealtime: "grid/sites/+/realtime",
	communityFlows: "grid/community/flows",
	hydrogen: "grid/storage/hydrogen",
	alerts: "grid/alerts/#",
	devicesState: "grid/devices/+/state",
	espPotentiometre: "sensors/potentiometre",
};

const dom = {
	mqttStatus: document.getElementById("mqtt-status"),
	filters: document.getElementById("filters"),
	presetSite: document.getElementById("preset-site"),
	searchInput: document.getElementById("search-input"),
	filterBuilding: document.getElementById("filter-building"),
	filterStatus: document.getElementById("filter-status"),
	selectedSummary: document.getElementById("selected-site-summary"),
	storageSummary: document.getElementById("storage-summary"),
	flowsBody: document.getElementById("community-flows"),
	hydrogen: document.getElementById("hydrogen-status"),
	alerts: document.getElementById("alert-list"),
	deviceControls: document.getElementById("device-controls"),
};

const state = {
	map: null,
	tiles: null,
	markers: new Map(),
	sites: new Map(),
	selectedSite: null,
	communityFlows: [],
	hydrogen: null,
	alerts: [],
	devices: new Map(),
	pendingCommands: [],
	mqttClient: null,
	useSimulation: true,
	plugStates: new Map(),
};

const DEBUG_LOGS = false;
const debugLog = (...args) => {
    if (DEBUG_LOGS) console.log(...args);
};

const SMART_PLUGS = [
	{
		id: "plug-p1",
		name: "Prise ESP",
		type: "esp",  // Contrôlée via ESP8266
		automation: "none",
	},
	{
		id: "plug-meross-1",
		name: "Meross #1",
		merossId: "2309263185806551081648e1e9dc997f",  // UUID Smart Plug 1
		automation: "none",
		type: "meross",
	},
	{
		id: "plug-meross-2",
		name: "Meross #2",
		merossId: "2309266010397351081648e1e9dc9c20",  // UUID Smart Plug 2
		automation: "none",
		type: "meross",
	},
	// Prises Shelly Pro 4PM (4 switches)
	{
		id: "shelly-switch-0",
		name: "Shelly #1",
		shellyId: 0,
		automation: "none",
		type: "shelly",
	},
	{
		id: "shelly-switch-1",
		name: "Shelly #2",
		shellyId: 1,
		automation: "none",
		type: "shelly",
	},
	{
		id: "shelly-switch-2",
		name: "Shelly #3",
		shellyId: 2,
		automation: "none",
		type: "shelly",
	},
	{
		id: "shelly-switch-3",
		name: "Shelly #4",
		shellyId: 3,
		automation: "none",
		type: "shelly",
	},
];

// Configuration de l'API Meross
const MEROSS_API = {
	baseUrl: "https://192.168.1.2/api/meross",
	connected: false,
	lastCheck: null,
};

// Configuration de l'API Shelly
const SHELLY_API = {
	baseUrl: "https://192.168.1.2/api/shelly",
	connected: false,
	lastCheck: null,
};

const SMART_PLUG_LOOKUP = new Map(SMART_PLUGS.map((plug) => [plug.id, plug]));

// ============================================
// FONCTIONS API MEROSS
// ============================================

/**
 * Vérifie le statut de connexion Meross
 */
async function checkMerossConnection() {
	try {
		const response = await fetch(`${MEROSS_API.baseUrl}/status`);
		if (response.ok) {
			const data = await response.json();
			MEROSS_API.connected = data.connected;
			MEROSS_API.lastCheck = Date.now();
			return data;
		}
	} catch (error) {
		console.error("Erreur vérification Meross:", error);
		MEROSS_API.connected = false;
	}
	return { connected: false };
}

/**
 * Connecte au cloud Meross
 */
async function connectMeross() {
	try {
		const response = await fetch(`${MEROSS_API.baseUrl}/connect`, { method: "POST" });
		if (response.ok) {
			const data = await response.json();
			MEROSS_API.connected = data.success;
            debugLog("Meross connexion:", data);
			return data;
		}
	} catch (error) {
		console.error("Erreur connexion Meross:", error);
	}
	return { success: false };
}

/**
 * Contrôle une prise Meross (on/off)
 * @param {string} plugId - ID de la prise (meross_130, Prise-Solgaleo, etc.)
 * @param {boolean} turnOn - true pour allumer, false pour éteindre
 */
async function controlMerossPlug(plugId, turnOn) {
	const action = turnOn ? "on" : "off";
	// LOG pour debug - tracer tous les appels
	console.warn(`🔧 MEROSS CONTROL CALLED: ${plugId} -> ${action}`, new Error().stack);
	try {
		const response = await fetch(`${MEROSS_API.baseUrl}/plugs/${encodeURIComponent(plugId)}/${action}`, {
			method: "POST",
		});
		if (response.ok) {
			const data = await response.json();
            debugLog(`Meross ${plugId} ${action}:`, data);
			return data;
		} else {
			const error = await response.json();
			console.error(`Erreur Meross ${plugId} ${action}:`, error);
			return { success: false, error: error.detail || "Erreur API" };
		}
	} catch (error) {
		console.error(`Erreur réseau Meross ${plugId}:`, error);
		return { success: false, error: error.message };
	}
}

/**
 * Récupère la consommation d'une prise Meross
 * @param {string} plugId - ID de la prise
 */
async function getMerossPower(plugId) {
	try {
		const response = await fetch(`${MEROSS_API.baseUrl}/plugs/${encodeURIComponent(plugId)}/power`);
		if (response.ok) {
			const data = await response.json();
			return data;
		}
	} catch (error) {
		console.error(`Erreur lecture conso Meross ${plugId}:`, error);
	}
	return { success: false };
}

/**
 * Récupère l'état d'une prise Meross
 * @param {string} plugId - ID de la prise
 */
async function getMerossStatus(plugId) {
	try {
		const response = await fetch(`${MEROSS_API.baseUrl}/plugs/${encodeURIComponent(plugId)}`);
		if (response.ok) {
			const data = await response.json();
			return data;
		}
	} catch (error) {
		console.error(`Erreur status Meross ${plugId}:`, error);
	}
	return { success: false };
}

/**
 * Met à jour l'affichage de consommation Meross
 */
async function updateMerossConsumption() {
	const merossPlugs = SMART_PLUGS.filter(p => p.type === "meross");
	for (const plug of merossPlugs) {
		const power = await getMerossPower(plug.merossId);
		if (power.success) {
			// Mettre à jour l'affichage si nécessaire
            debugLog(`${plug.name}: ${power.power_watts}W`);
		}
	}
}

// ============================================
// FONCTIONS API SHELLY
// ============================================

/**
 * Vérifie le statut de connexion Shelly
 */
async function checkShellyConnection() {
	try {
		const response = await fetch(`${SHELLY_API.baseUrl}/status`);
		if (response.ok) {
			const data = await response.json();
			SHELLY_API.connected = data.connected;
			SHELLY_API.lastCheck = Date.now();
			return data;
		}
	} catch (error) {
		console.error("Erreur vérification Shelly:", error);
		SHELLY_API.connected = false;
	}
	return { connected: false };
}

/**
 * Connecte au Shelly Pro 4PM
 */
async function connectShelly() {
	try {
		const response = await fetch(`${SHELLY_API.baseUrl}/connect`, { method: "POST" });
		if (response.ok) {
			const data = await response.json();
			SHELLY_API.connected = data.success;
            debugLog("Shelly connexion:", data);
			return data;
		}
	} catch (error) {
		console.error("Erreur connexion Shelly:", error);
	}
	return { success: false };
}

/**
 * Contrôle un switch Shelly (on/off)
 * @param {number} switchId - ID du switch (0-3)
 * @param {boolean} turnOn - true pour allumer, false pour éteindre
 */
async function controlShellySwitch(switchId, turnOn) {
	const action = turnOn ? "on" : "off";
	try {
		const response = await fetch(`${SHELLY_API.baseUrl}/switches/${switchId}/${action}`, {
			method: "POST",
		});
		if (response.ok) {
			const data = await response.json();
            debugLog(`Shelly switch ${switchId} ${action}:`, data);
			return data;
		} else {
			const error = await response.json();
			console.error(`Erreur Shelly switch ${switchId} ${action}:`, error);
			return { success: false, error: error.detail || "Erreur API" };
		}
	} catch (error) {
		console.error(`Erreur réseau Shelly switch ${switchId}:`, error);
		return { success: false, error: error.message };
	}
}

/**
 * Récupère la puissance d'un switch Shelly
 * @param {number} switchId - ID du switch (0-3)
 */
async function getShellyPower(switchId) {
	try {
		const response = await fetch(`${SHELLY_API.baseUrl}/switches/${switchId}/power`);
		if (response.ok) {
			const data = await response.json();
			return data;
		}
	} catch (error) {
		console.error(`Erreur lecture conso Shelly switch ${switchId}:`, error);
	}
	return { success: false };
}

/**
 * Récupère l'état de tous les switches Shelly
 */
async function getShellyStatus() {
	try {
		const response = await fetch(`${SHELLY_API.baseUrl}/switches`);
		if (response.ok) {
			const data = await response.json();
			return data;
		}
	} catch (error) {
		console.error("Erreur status Shelly:", error);
	}
	return { success: false };
}

const PRESET_SITES = [
	{
		id: "site-001",
		name: "Pharmacie Kennedy",
		buildingType: "pharmacy",
		coords: { lat: 47.62965, lng: 6.84183 },
		address: "36 Bd John F Kennedy, 90000 Belfort",
	},
	{
		id: "site-002",
		name: "Banque des Résidences",
		buildingType: "bank",
		coords: { lat: 47.62854, lng: 6.84129 },
		address: "24 Rue de Zaporojie, 90000 Belfort",
	},
	{
		id: "site-003",
		name: "Salle de sport",
		buildingType: "gym",
		coords: { lat: 47.63087, lng: 6.8436 },
		address: "6 Rue de Londres, 90000 Belfort",
	},
];

const SITE_CONTEXT_TEMPLATES = {
	"site-001": {
		surplusFlows: [
			{ target: "Banque des Résidences", share: 0.55 },
			{ target: "Salle de sport", share: 0.45 },
		],
		deficitFlows: [
			{ source: "Micro-ferme solaire Kennedy", share: 0.65 },
			{ source: "Stockage hydrogène quartier", share: 0.35 },
		],
		hydrogen: {
			baseProduction: 0.34,
			basePressure: 418,
			baseLevel: 47,
			surplusFactor: 0.45,
			surplusPressure: 16,
			surplusLevel: 6,
			deficitFactor: 0.28,
			deficitPressure: 12,
			deficitLevel: 5,
			injectionThreshold: 0.55,
			injectionLevel: 52,
		},
	},
	"site-002": {
		surplusFlows: [
			{ target: "Pharmacie Kennedy", share: 0.4 },
			{ target: "Réseau résidentiel Sud", share: 0.6 },
		],
		deficitFlows: [
			{ source: "Pharmacie Kennedy", share: 0.5 },
			{ source: "Parc solaire des Résidences", share: 0.5 },
		],
		hydrogen: {
			baseProduction: 0.26,
			basePressure: 404,
			baseLevel: 42,
			surplusFactor: 0.35,
			surplusPressure: 14,
			surplusLevel: 5,
			deficitFactor: 0.25,
			deficitPressure: 10,
			deficitLevel: 6,
			injectionThreshold: 0.6,
			injectionLevel: 48,
		},
	},
	"site-003": {
		surplusFlows: [
			{ target: "Piscine municipale", share: 0.5 },
			{ target: "Gymnase universitaire", share: 0.5 },
		],
		deficitFlows: [
			{ source: "Banque des Résidences", share: 0.45 },
			{ source: "Batterie collective Londres", share: 0.55 },
		],
		hydrogen: {
			baseProduction: 0.38,
			basePressure: 430,
			baseLevel: 51,
			surplusFactor: 0.5,
			surplusPressure: 18,
			surplusLevel: 7,
			deficitFactor: 0.3,
			deficitPressure: 13,
			deficitLevel: 6,
			injectionThreshold: 0.65,
			injectionLevel: 60,
		},
	},
};

let productionChart;
let autonomyChart;
const chartContainers = {
    production: null,
    autonomy: null,
};

// IDs des sections à masquer tant qu'aucun site n'est sélectionné
const HIDEABLE_SECTIONS = [
    'section-charts',
    'section-auto-pilot', 
    'section-redistribution',
    'section-energy-flows',
    'section-community'
];

// Masquer/afficher toutes les sections qui dépendent d'un site sélectionné
function setSectionsVisibility(visible) {
    const method = visible ? "remove" : "add";
    HIDEABLE_SECTIONS.forEach(id => {
        const section = document.getElementById(id);
        if (section) {
            section.classList[method]("is-hidden");
        }
    });
}

function setChartsVisibility(visible) {
    const method = visible ? "remove" : "add";
    Object.values(chartContainers).forEach((card) => {
        card?.classList[method]("is-hidden");
    });
}

document.addEventListener("DOMContentLoaded", () => {
	setupMap();
	setupCharts();
	renderDeviceControls();
	applySiteContext(null);
	wireFilters();
	connectMqtt();
	startSimulationFallback();
	
	// Masquer toutes les sections au démarrage (aucun site sélectionné)
	setSectionsVisibility(false);
});

function setupMap() {
	const mapContainer = document.getElementById("map");
	if (!mapContainer || typeof L === "undefined") {
		console.error("Leaflet n'est pas disponible : vérifier le chargement du script.");
		return;
	}

	state.map = L.map("map", {
		zoomControl: true,
		preferCanvas: true,
	}).setView([47.6405, 6.8605], 14);

	state.tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
		maxZoom: 19,
		attribution: "&copy; contributeurs OpenStreetMap",
	});
	state.tiles.addTo(state.map);

	state.sites.forEach((site) => updateMarker(site));
}

function setupCharts() {
	const productionCtx = document.getElementById("chart-production");
	const autonomyCtx = document.getElementById("chart-autonomy");

    if (!productionCtx || !autonomyCtx) {
        console.error("Impossible d'initialiser les graphiques : éléments canvas introuvables.");
        return;
    }

    chartContainers.production = productionCtx.closest(".card");
    chartContainers.autonomy = autonomyCtx.closest(".card");
    setChartsVisibility(false);

	const chartOptions = {
		responsive: true,
		maintainAspectRatio: false,
		plugins: {
			legend: {
				labels: { color: "#e6edf3" },
			},
			tooltip: {
				mode: "index",
				intersect: false,
			},
		},
		scales: {
			x: {
				ticks: { color: "#9aa8c2" },
				grid: { color: "rgba(255,255,255,0.05)" },
			},
			y: {
				ticks: { color: "#9aa8c2" },
				grid: { color: "rgba(255,255,255,0.05)" },
			},
		},
	};

	productionChart = new Chart(productionCtx, {
		type: "line",
		data: {
			labels: [],
			datasets: [
				{
					label: "Production (kW)",
					data: [],
					borderColor: "#19c37d",
					backgroundColor: "rgba(25, 195, 125, 0.2)",
					fill: true,
					tension: 0.35,
				},
				{
					label: "Consommation (kW)",
					data: [],
					borderColor: "#ff7f4d",
					backgroundColor: "rgba(255, 127, 77, 0.2)",
					fill: true,
					tension: 0.35,
				},
				{
					label: "Échanges (kW)",
					data: [],
					borderColor: "#5b8def",
					backgroundColor: "rgba(91, 141, 239, 0.2)",
					fill: true,
					borderDash: [4, 3],
					tension: 0.35,
				},
			],
		},
		options: chartOptions,
	});

	autonomyChart = new Chart(autonomyCtx, {
		type: "line",
		data: {
			labels: [],
			datasets: [
				{
					label: "Autoconsommation (%)",
					data: [],
					borderColor: "#ffd166",
					backgroundColor: "rgba(255, 209, 102, 0.2)",
					fill: true,
					tension: 0.35,
				},
				{
					label: "Stockage (kWh)",
					data: [],
					borderColor: "#56cfe1",
					backgroundColor: "rgba(86, 207, 225, 0.18)",
					fill: true,
					tension: 0.35,
				},
			],
		},
		options: {
			...chartOptions,
			scales: {
				...chartOptions.scales,
				y: {
					...chartOptions.scales.y,
					suggestedMax: 100,
				},
			},
		},
	});
}

function wireFilters() {
	dom.filters.addEventListener("input", () => updateMarkers());
	dom.filters.addEventListener("reset", (event) => {
		event.preventDefault();
		if (dom.searchInput) {
			dom.searchInput.value = "";
		}
		dom.filterBuilding.value = "none";
		dom.filterStatus.value = "none";
		if (dom.presetSite) dom.presetSite.value = "";
		applySiteContext(null);
		updateMarkers();
		// Cacher la section ESP quand aucun site n'est sélectionné
		updateEspSectionVisibility(null);
		// Masquer toutes les sections
		setSectionsVisibility(false);
	});

	if (dom.presetSite) {
		dom.presetSite.addEventListener("change", (event) => {
			const siteId = event.target.value;
			if (!siteId) {
				state.selectedSite = null;
				if (dom.filterBuilding) {
					dom.filterBuilding.value = "none";
				}
				if (dom.filterStatus) {
					dom.filterStatus.value = "none";
				}
				renderSiteSummary(null);
				updateCharts({ history: [] });
				applySiteContext(null);
				applyEnergyAutomation(null);
				updateMarkers();
				// Cacher la section ESP quand aucun site n'est sélectionné
				updateEspSectionVisibility(null);
				// Masquer toutes les sections quand aucun site n'est sélectionné
				setSectionsVisibility(false);
				return;
			}
			
			// Afficher toutes les sections quand un site est sélectionné
			setSectionsVisibility(true);

			let site = state.sites.get(siteId);
			if (!site) {
				const preset = PRESET_SITES.find((entry) => entry.id === siteId);
				if (preset) {
					upsertSite(siteId, {
						...preset,
						production: 0,
						consumption: 0,
						exchange: 0,
						autonomy: 0,
						storage: 0,
						timestamp: Date.now(),
					});
					site = state.sites.get(siteId);
				}
			}

			if (!site) return;

			if (state.map) {
				state.map.flyTo([site.coords.lat, site.coords.lng], 16, { duration: 0.6 });
			}
			selectSite(site);
		});
	}
}

function connectMqtt() {
	try {
		const client = mqtt.connect(MQTT_CONFIG.host, MQTT_CONFIG.options);
		state.mqttClient = client;

		client.on("connect", () => {
			updateStatus("Connecté au broker MQTT", "online");
			state.useSimulation = false;

			Object.values(TOPICS).forEach((topic) => client.subscribe(topic));

			if (state.pendingCommands.length) {
				state.pendingCommands.forEach(({ topic, payload }) => publishCommand(topic, payload));
				state.pendingCommands.length = 0;
			}
		});

		client.on("reconnect", () => updateStatus("Tentative de reconnexion MQTT…", "warning"));

		client.on("close", () => updateStatus("Déconnecté du broker MQTT", "offline"));

		client.on("error", (error) => {
			console.error("MQTT error", error);
			updateStatus("Erreur MQTT : vérifier la configuration", "error");
		});

		client.on("message", (topic, buffer) => {
			try {
				const payload = JSON.parse(buffer.toString());
				dispatchMqttMessage(topic, payload);
			} catch (error) {
				console.error("Message MQTT invalide", error, topic, buffer.toString());
			}
		});
	} catch (error) {
		console.error("Impossible de se connecter au broker MQTT", error);
		updateStatus("Broker MQTT inaccessible", "error");
	}
}

function updateStatus(message, mode = "info") {
	dom.mqttStatus.textContent = message;
	dom.mqttStatus.dataset.mode = mode;
}

function dispatchMqttMessage(topic, payload) {
	if (topic.startsWith("grid/sites/")) {
		const parts = topic.split("/");
		const siteId = parts[2];
		upsertSite(siteId, payload);
	} else if (topic.startsWith("grid/community/flows")) {
		state.communityFlows = Array.isArray(payload) ? payload : [];
		renderCommunityFlows();
	} else if (topic.startsWith("grid/storage/hydrogen")) {
		state.hydrogen = payload;
		renderHydrogen();
	} else if (topic.startsWith("grid/alerts")) {
		addAlert(payload);
	} else if (topic.startsWith("grid/devices/")) {
		const parts = topic.split("/");
		const deviceId = parts[2];
		updateDeviceState(deviceId, payload);
	} else if (topic === "sensors/potentiometre") {
		// Données ESP8266 en temps réel via MQTT
		if (payload.raw !== undefined && payload.scaled !== undefined) {
			updateEspDisplay(payload);
            debugLog("ESP MQTT data:", payload);
		}
	}
}

function upsertSite(siteId, payload) {
	const existing = state.sites.get(siteId) || {
		id: siteId,
		name: payload.name || siteId,
		buildingType: payload.buildingType || "house",
		coords: payload.coords || { lat: 48.8566, lng: 2.3522 },
		history: [],
		history24h: [],
	};

	const updated = {
		...existing,
		name: payload.name || existing.name,
		buildingType: payload.buildingType || existing.buildingType,
		coords: payload.coords || existing.coords,
		address: payload.address || existing.address,
		// Conserver l'historique 24h s'il est fourni
		history24h: payload.history24h || existing.history24h || [],
		metrics: {
			production: payload.production ?? existing.metrics?.production ?? 0,
			consumption: payload.consumption ?? existing.metrics?.consumption ?? 0,
			storage: payload.storage ?? existing.metrics?.storage ?? 0,
			exchange: payload.exchange ?? existing.metrics?.exchange ?? 0,
			autonomy: payload.autonomy ?? existing.metrics?.autonomy ?? 0,
		},
	};

	if (payload.timestamp || payload.realtime) {
		const timestamp = payload.timestamp || payload.realtime;
		updated.history = [...existing.history, {
			timestamp,
			production: updated.metrics.production,
			consumption: updated.metrics.consumption,
			exchange: updated.metrics.exchange,
			autonomy: updated.metrics.autonomy,
			storage: updated.metrics.storage,
		}].slice(-60);
	}

	state.sites.set(siteId, updated);
	if (state.map) {
		updateMarker(updated);
	}

	if (!state.selectedSite || state.selectedSite.id === siteId) {
		selectSite(updated);
	}

	renderAggregates();
}

function updateMarker(site) {
	if (!state.map) {
		return;
	}

	const status = computeEnergyStatus(site);
	const markerInfo = state.markers.get(site.id);
	const icon = buildMarkerIcon(status);
	const latlng = [site.coords.lat, site.coords.lng];
	const popup = buildPopup(site, status);

	if (markerInfo?.marker) {
		markerInfo.marker.setLatLng(latlng);
		markerInfo.marker.setIcon(icon);
		markerInfo.marker.setPopupContent(popup);
		markerInfo.status = status;
	} else {
		const marker = L.marker(latlng, { icon });
		marker.bindPopup(popup);
		marker.on("click", () => {
			const latestSite = state.sites.get(site.id) || site;
			selectSite(latestSite);
		});
		marker.addTo(state.map);
		state.markers.set(site.id, { marker, status });
	}

	if (state.selectedSite?.id === site.id) {
		const marker = state.markers.get(site.id)?.marker;
		if (marker) {
			marker.openPopup();
		}
	}

	updateMarkers();
}

function buildMarkerIcon(status) {
	const colors = {
		surplus: "#19c37d",
		balanced: "#ffd166",
		deficit: "#ff7f4d",
	};
	const color = colors[status] || colors.balanced;
	return L.divIcon({
		className: "leaflet-custom-marker",
		html: `<div class="marker" style="background:${color}"></div>`,
		iconSize: [18, 18],
		iconAnchor: [9, 9],
		popupAnchor: [0, -10],
	});
}

function buildPopup(site, status) {
	const { production, consumption, autonomy, storage, exchange } = site.metrics;
	return `
		<div class="popup">
			<strong>${site.name}</strong>
			${site.address ? `<p>${site.address}</p>` : ""}
			<p>Type : ${translateBuilding(site.buildingType)}</p>
			<p>Statut : ${translateStatus(status)}</p>
			<ul>
				<li>Production : ${production.toFixed(2)} kW</li>
				<li>Consommation : ${consumption.toFixed(2)} kW</li>
				<li>Autoconsommation : ${autonomy.toFixed(0)}%</li>
				<li>Stockage : ${storage.toFixed(1)} kWh</li>
				<li>Échanges : ${exchange.toFixed(2)} kW</li>
			</ul>
		</div>
	`;
}

function translateBuilding(code) {
	switch (code) {
		case "pharmacy":
			return "Pharmacie";
		case "bank":
			return "Banque";
		case "gym":
			return "Salle de sport";
		case "apartment":
			return "Immeuble collectif";
		case "public":
			return "Bâtiment public";
		default:
			return code;
	}
}

function translateStatus(code) {
	switch (code) {
		case "surplus":
			return "Surproduction";
		case "balanced":
			return "Équilibre";
		case "deficit":
			return "Sous-production";
		default:
			return code;
	}
}

// Calcul du statut énergétique basé sur le delta production-consommation
// Les valeurs sont en kW, donc:
// - Surproduction: delta > 0.1 kW (100W)
// - Équilibre: -0.1 kW <= delta <= 0.1 kW
// - Sous-production: delta < -0.1 kW
function computeEnergyStatus(site) {
	const { production = 0, consumption = 0 } = site.metrics || {};
	const delta = production - consumption; // En kW
	
	// Seuil de 0.1 kW (100W) pour déterminer le statut
	if (delta > 0.1) return "surplus";      // Surproduction > 100W
	if (delta >= -0.1) return "balanced";   // Équilibre entre -100W et +100W
	return "deficit";                        // Sous-production < -100W
}

function clamp(value, min, max) {
	return Math.min(Math.max(value, min), max);
}

function buildFlowList(entries = [], totalPower = 0, defaults = {}, statusLabel) {
	if (!entries.length || totalPower <= 0) {
		return [];
	}

	const totalShare = entries.reduce((sum, entry) => sum + (entry.share ?? 0), 0);
	const divisor = totalShare === 0 ? entries.length : totalShare;

	return entries
		.map((entry) => {
			const share = entry.share ?? 1;
			const normalizedShare = divisor > 0 ? share / divisor : 0;
			const power = Number((totalPower * normalizedShare).toFixed(2));
			if (power <= 0.01) return null;
			return {
				source: entry.source ?? defaults.source ?? "",
				target: entry.target ?? defaults.target ?? "",
				power,
				status: entry.status ?? statusLabel,
			};
		})
		.filter(Boolean);
}

function buildSiteContext(site) {
	const template = SITE_CONTEXT_TEMPLATES[site.id];
	if (!template) {
		return { flows: [], hydrogen: null };
	}

	const metrics = site.metrics || {};
	const production = metrics.production ?? 0;
	const consumption = metrics.consumption ?? 0;
	const sharedLoad = Math.min(production, consumption);
	const surplus = Math.max(production - consumption, 0);
	const deficit = Math.max(consumption - production, 0);

	let flows = [];
	if (surplus > 0.1 && template.surplusFlows?.length) {
		flows = buildFlowList(
			template.surplusFlows,
			surplus,
			{ source: site.name },
			"Redistribution"
		);
	} else if (deficit > 0.1 && template.deficitFlows?.length) {
		flows = buildFlowList(
			template.deficitFlows,
			deficit,
			{ target: site.name },
			"Soutien"
		);
	}

	if (!flows.length && sharedLoad > 0.05) {
		flows = [
			{
				source: site.name,
				target: "Autoconsommation locale",
				power: Number(sharedLoad.toFixed(2)),
				status: "Équilibre",
			},
		];
	}

	let hydrogen = null;
	const hydrogenCfg = template.hydrogen;
	if (hydrogenCfg) {
		const productionValue = clamp(
			hydrogenCfg.baseProduction + surplus * hydrogenCfg.surplusFactor - deficit * hydrogenCfg.deficitFactor,
			0,
			2.5
		);
		const pressureValue = clamp(
			hydrogenCfg.basePressure + surplus * hydrogenCfg.surplusPressure - deficit * hydrogenCfg.deficitPressure,
			320,
			520
		);
		const levelValue = clamp(
			hydrogenCfg.baseLevel + surplus * hydrogenCfg.surplusLevel - deficit * hydrogenCfg.deficitLevel,
			0,
			100
		);

		hydrogen = {
			production: Number(productionValue.toFixed(2)),
			pressure: Math.round(pressureValue),
			tankLevel: Math.round(levelValue),
			injectionReady:
				productionValue > hydrogenCfg.injectionThreshold ||
				levelValue >= hydrogenCfg.injectionLevel,
		};
	}

	return { flows, hydrogen };
}

function updateMarkers() {
	if (!state.map) {
		return;
	}

	const searchTerm = dom.searchInput ? dom.searchInput.value.trim().toLowerCase() : "";
	const buildingFilter =
		dom.filterBuilding && !dom.filterBuilding.disabled
			? dom.filterBuilding.value
			: "all";
	const statusFilter =
		dom.filterStatus && !dom.filterStatus.disabled
			? dom.filterStatus.value
			: "all";

	state.markers.forEach(({ marker }, siteId) => {
		const site = state.sites.get(siteId);
		if (!site) return;

		const matchesSearch = !searchTerm || site.name.toLowerCase().includes(searchTerm);
		const matchesBuilding = buildingFilter === "all" || site.buildingType === buildingFilter;
		const matchesStatus =
			statusFilter === "all" || statusFilter === "none" || computeEnergyStatus(site) === statusFilter;

		const isVisible = matchesSearch && matchesBuilding && matchesStatus;
		const onMap = state.map.hasLayer(marker);

		if (isVisible && !onMap) {
			marker.addTo(state.map);
		} else if (!isVisible && onMap) {
			state.map.removeLayer(marker);
		}
	});

	const selectedId = state.selectedSite?.id;
	if (selectedId) {
		const marker = state.markers.get(selectedId)?.marker;
		if (marker && !state.map.hasLayer(marker) && marker.isPopupOpen()) {
			marker.closePopup();
		}
	}
}

function selectSite(site) {
	state.selectedSite = site;

	if (dom.filterBuilding) {
		const buildingCode = site.buildingType || "all";
		const hasOption = Array.from(dom.filterBuilding.options || []).some(
			(option) => option.value === buildingCode
		);
		if (!hasOption && buildingCode !== "all") {
			const option = document.createElement("option");
			option.value = buildingCode;
			option.textContent = translateBuilding(buildingCode);
			dom.filterBuilding.appendChild(option);
		}
		dom.filterBuilding.value = buildingCode;
	}

	if (dom.filterStatus) {
		const energyStatus = computeEnergyStatus(site);
		dom.filterStatus.value = energyStatus || "balanced";
	}

	applySiteContext(site);
	renderSiteSummary(site);
	
	// Utiliser l'historique 24h si disponible, sinon l'historique temps réel
	if (site.history24h && site.history24h.length > 0) {
		updateCharts24h(site);
	} else {
		updateCharts(site);
	}

	const marker = state.markers.get(site.id)?.marker;
	if (marker) {
		if (state.map && !state.map.hasLayer(marker)) {
			marker.addTo(state.map);
		}
		marker.openPopup();
	}

	if (state.map) {
		state.map.flyTo([site.coords.lat, site.coords.lng], Math.max(state.map.getZoom(), 15), {
			duration: 0.5,
		});
	}

	applyEnergyAutomation(site);
	updateMarkers();
	
	// Afficher/cacher la section ESP selon le site sélectionné
	updateEspSectionVisibility(site.id);
}

function renderSiteSummary(site) {
	if (!site) {
		dom.selectedSummary.textContent = "Sélectionnez un site pour afficher ses données.";
		dom.storageSummary.textContent = "";
		return;
	}

	const { production, consumption, autonomy, storage, exchange } = site.metrics;
	const delta = production - consumption;
	const status = computeEnergyStatus(site);
	const statusLabel = translateStatus(status);
	const statusColor = status === "surplus" ? "#19c37d" : status === "deficit" ? "#ff7f4d" : "#ffd166";
	const deltaSign = delta >= 0 ? "+" : "";
	
	dom.selectedSummary.innerHTML = `
		${site.address ? `<span>${site.address}</span>` : ""}
		<span>Production : <strong>${production.toFixed(2)} kW</strong></span>
		<span>Consommation : <strong>${consumption.toFixed(2)} kW</strong></span>
		<span>Bilan : <strong style="color: ${statusColor}">${deltaSign}${(delta * 1000).toFixed(0)} W</strong> · ${statusLabel}</span>
		<span>Autoconsommation : <strong>${autonomy.toFixed(0)} %</strong></span>
	`;

	dom.storageSummary.innerHTML = `
		<span>Stockage disponible : <strong>${storage.toFixed(1)} kWh</strong></span>
		<span>Probabilité de saturation : <strong>${Math.min(
			Math.max((storage / 15) * 100, 0),
			100
		).toFixed(0)}%</strong></span>
	`;
}

function updateCharts(site) {
	const history = site.history || [];
	if (!history.length) {
        setChartsVisibility(false);
		productionChart.data.labels = [];
		productionChart.data.datasets.forEach((dataset) => (dataset.data = []));
		autonomyChart.data.labels = [];
		autonomyChart.data.datasets.forEach((dataset) => (dataset.data = []));
		productionChart.update();
		autonomyChart.update();
		return;
	}

    setChartsVisibility(true);

	const labels = history.map((entry) => new Date(entry.timestamp).toLocaleTimeString("fr-FR", {
		hour: "2-digit",
		minute: "2-digit",
	}));

	productionChart.data.labels = labels;
	productionChart.data.datasets[0].data = history.map((entry) => entry.production);
	productionChart.data.datasets[1].data = history.map((entry) => entry.consumption);
	productionChart.data.datasets[2].data = history.map((entry) => entry.exchange);
	productionChart.update("none");

	autonomyChart.data.labels = labels;
	autonomyChart.data.datasets[0].data = history.map((entry) => entry.autonomy);
	autonomyChart.data.datasets[1].data = history.map((entry) => entry.storage);
	autonomyChart.update("none");
}

function renderAggregates() {
	renderCommunityFlows();
	renderHydrogen();
}

function renderCommunityFlows() {
	dom.flowsBody.innerHTML = "";
	if (!state.communityFlows?.length) {
		dom.flowsBody.innerHTML = `<tr><td colspan="4">Aucun flux en cours.</td></tr>`;
		return;
	}

	state.communityFlows.forEach((flow) => {
		const row = document.createElement("tr");
		row.innerHTML = `
			<td>${flow.source}</td>
			<td>${flow.target}</td>
			<td>${flow.power?.toFixed?.(2) ?? "-"}</td>
			<td>${flow.status || "En cours"}</td>
		`;
		dom.flowsBody.appendChild(row);
	});
}

function renderHydrogen() {
	if (!state.hydrogen) {
		dom.hydrogen.innerHTML = `
			<p>En attente des données de production hydrogène…</p>
		`;
		return;
	}

	const { production, pressure, tankLevel, injectionReady } = state.hydrogen;
	dom.hydrogen.innerHTML = `
		<div>Niveau de production : <strong>${production?.toFixed?.(2) ?? 0} kg/h</strong></div>
		<div>Pression réservoir : <strong>${pressure ?? "-"} bar</strong></div>
		<div>Taux de remplissage : <strong>${tankLevel ?? 0}%</strong></div>
		<div>Prêt à injecter : <strong>${injectionReady ? "Oui" : "Non"}</strong></div>
	`;
}

function addAlert({ level = "info", message = "", ts = Date.now() }) {
	if (!message) return;
	state.alerts.unshift({ level, message, ts });
	state.alerts = state.alerts.slice(0, 6);

	dom.alerts.innerHTML = state.alerts
		.map((alert) => {
			const time = new Date(alert.ts).toLocaleTimeString("fr-FR", {
				hour: "2-digit",
				minute: "2-digit",
			});
			const levelLabel =
				alert.level === "warning" ? "Alerte" : alert.level === "critical" ? "Critique" : "Info";
			return `<li><strong>${levelLabel}</strong> · ${time}<br />${alert.message}</li>`;
		})
		.join("");
}

function ensureSitePlugStates(siteId) {
	if (!siteId) return {};
	if (!state.plugStates.has(siteId)) {
		const defaults = {};
		SMART_PLUGS.forEach((plug) => {
			// Ne PAS initialiser avec un état par défaut - laisser "unknown" jusqu'à sync BDD
			// Cela évite de couper les prises au chargement de la page
			defaults[plug.id] = { state: "unknown", lastUpdate: "pending" };
		});
		state.plugStates.set(siteId, defaults);
	}
	return state.plugStates.get(siteId);
}

function updatePlugState(siteId, plugId, nextState, mode = "manual") {
	if (!siteId || !plugId) return false;
	const siteStates = ensureSitePlugStates(siteId);
	const entry = siteStates?.[plugId];
	if (!entry) return false;

	const normalized = nextState === "on" ? "on" : "off";
	const stateChanged = entry.state !== normalized;
	entry.state = normalized;
	entry.lastUpdate = mode;

	if (stateChanged) {
		const plug = SMART_PLUG_LOOKUP.get(plugId);
		if (plug) {
			// Vérifier si c'est une prise ESP8266
			if (plug.type === "esp") {
				// Appel API ESP asynchrone
				controlEspPower(normalized === "on")
					.then(success => {
						if (success) {
                            debugLog(`✅ ESP ${plug.name} ${normalized}`);
							// Mettre à jour l'affichage
							const statusEl = dom.deviceControls?.querySelector(`[data-device="${plugId}"]`);
							if (statusEl) {
								statusEl.textContent = `${normalized === "on" ? "Actif" : "Veille"} · ${mode === "automation" ? "Pilotage auto" : "Manuel"}`;
							}
						} else {
							console.error(`❌ Échec ESP ${plug.name}`);
							// Rétablir l'ancien état en cas d'échec
							entry.state = normalized === "on" ? "off" : "on";
							// Afficher une notification d'erreur
							addAlert({
								level: "warning",
								message: `Échec contrôle ${plug.name}`,
								ts: Date.now(),
							});
						}
					})
					.catch(err => {
						console.error(`❌ Erreur réseau ESP ${plug.name}:`, err);
						entry.state = normalized === "on" ? "off" : "on";
					});
			} else if (plug.type === "meross" && plug.merossId) {
				// Appel API Meross asynchrone
				controlMerossPlug(plug.merossId, normalized === "on")
					.then(result => {
						if (result.success) {
                            debugLog(`✅ Meross ${plug.name} ${normalized}`);
							// Mettre à jour l'affichage
							const statusEl = dom.deviceControls?.querySelector(`[data-device="${plugId}"]`);
							if (statusEl) {
								statusEl.textContent = `${normalized === "on" ? "Actif" : "Veille"} · ${mode === "automation" ? "Pilotage auto" : "Manuel"}`;
							}
						} else {
							console.error(`❌ Échec Meross ${plug.name}:`, result.error);
							// Rétablir l'ancien état en cas d'échec
							entry.state = normalized === "on" ? "off" : "on";
							// Afficher une notification d'erreur
							addAlert({
								level: "warning",
								message: `Échec contrôle ${plug.name}: ${result.error || "Erreur inconnue"}`,
								ts: Date.now(),
							});
						}
					})
					.catch(err => {
						console.error(`❌ Erreur réseau Meross ${plug.name}:`, err);
						entry.state = normalized === "on" ? "off" : "on";
					});
			} else if (plug.type === "shelly" && plug.shellyId !== undefined) {
				// Appel API Shelly asynchrone
				controlShellySwitch(plug.shellyId, normalized === "on")
					.then(result => {
						if (result.success) {
                            debugLog(`✅ Shelly ${plug.name} ${normalized}`);
							const statusEl = dom.deviceControls?.querySelector(`[data-device="${plugId}"]`);
							if (statusEl) {
								statusEl.textContent = `${normalized === "on" ? "Actif" : "Veille"} · ${mode === "automation" ? "Pilotage auto" : "Manuel"}`;
							}
						} else {
							console.error(`❌ Échec Shelly ${plug.name}:`, result.error);
							entry.state = normalized === "on" ? "off" : "on";
							addAlert({
								level: "warning",
								message: `Échec contrôle ${plug.name}: ${result.error || "Erreur inconnue"}`,
								ts: Date.now(),
							});
						}
					})
					.catch(err => {
						console.error(`❌ Erreur réseau Shelly ${plug.name}:`, err);
						entry.state = normalized === "on" ? "off" : "on";
					});
			} else if (plug.topic) {
				// Prise virtuelle via MQTT
				publishCommand(plug.topic, {
					siteId,
					command: normalized === "on" ? "turn_on" : "turn_off",
					source: mode,
				});
			}
		}
	}

	return stateChanged;
}

function renderDeviceControls(site = state.selectedSite) {
	if (!dom.deviceControls) return; // Section supprimée
	dom.deviceControls.innerHTML = "";
	if (!site) {
		dom.deviceControls.innerHTML =
			'<p class="device-placeholder">Sélectionnez un site pour piloter les prises connectées.</p>';
		return;
	}

	const siteStates = ensureSitePlugStates(site.id);
	SMART_PLUGS.forEach((plug) => {
		const plugState = siteStates[plug.id];
		// Gérer l'état "unknown" (pas encore synchronisé depuis BDD)
		const isUnknown = plugState.state === "unknown";
		const isOn = plugState.state === "on";
		const modeLabel =
			plugState.lastUpdate === "automation"
				? "Pilotage auto"
				: plugState.lastUpdate === "pending"
				? "Chargement..."
				: plugState.lastUpdate === "sync"
				? "Sync"
				: "Manuel";

		// Icône différente selon le type de prise
		const isMeross = plug.type === "meross";
		const isEsp = plug.type === "esp";
		const isShelly = plug.type === "shelly";
		const plugIcon = isMeross ? "🔌" : isEsp ? "📡" : isShelly ? "⚡" : "💡";
		const plugTypeLabel = isMeross ? " (Meross)" : isEsp ? " (ESP)" : isShelly ? " (Shelly)" : " (Virtuelle)";

		const card = document.createElement("article");
		card.className = `card device-card${isMeross ? " meross-plug" : ""}${isEsp ? " esp-plug" : ""}${isShelly ? " shelly-plug" : ""}`;
		card.innerHTML = `
			<div>
				<strong>${plugIcon} ${plug.name}${plugTypeLabel}</strong>
				<div class="device-status" data-device="${plug.id}">
					${isUnknown ? "Chargement..." : (isOn ? "Actif" : "Veille")} · ${modeLabel}
				</div>
			</div>
			<button
				type="button"
				class="toggle${isMeross ? " meross-toggle" : ""}${isShelly ? " shelly-toggle" : ""}"
				role="switch"
				aria-checked="${isOn}"
				data-plug-toggle="${plug.id}"
				data-site="${site.id}"
				data-state="${isUnknown ? "unknown" : (isOn ? "on" : "off")}"
				title="${isOn ? "Couper" : "Activer"} ${plug.name}"
				${isUnknown ? "disabled" : ""}
			>
				<span></span>
			</button>
		`;
		dom.deviceControls.appendChild(card);
	});
}

function applyEnergyAutomation(site) {
	if (!site) {
		renderDeviceControls();
		return;
	}

	// Skip auto-pilot si désactivé (mode développement)
	if (!AUTO_PILOT_ENABLED) {
		renderDeviceControls(site);
		return;
	}

	const siteStates = ensureSitePlugStates(site.id);
	const status = computeEnergyStatus(site);

	if (status === "surplus") {
		// En surproduction, activer les prises boost (Meross #1)
		const boostPlugs = SMART_PLUGS.filter((plug) => plug.automation === "boost");
		boostPlugs.forEach((plug) => {
			updatePlugState(site.id, plug.id, "on", "automation");
		});
	} else if (status === "deficit") {
		// En sous-production, désactiver les prises shed
		const shedTargets = SMART_PLUGS.filter((plug) => plug.automation === "shed");
		const plugToDisable = shedTargets.find((plug) => siteStates[plug.id].state === "on");
		if (plugToDisable) {
			updatePlugState(site.id, plugToDisable.id, "off", "automation");
		}
		// Éteindre aussi les prises boost
		const boostPlugs = SMART_PLUGS.filter((plug) => plug.automation === "boost");
		boostPlugs.forEach((plug) => {
			updatePlugState(site.id, plug.id, "off", "automation");
		});
	}

	renderDeviceControls(site);
}

function applySiteContext(site) {
	if (!site) {
		state.communityFlows = [];
		state.hydrogen = null;
		renderAggregates();
		return;
	}

	const context = buildSiteContext(site);
	state.communityFlows = context.flows;
	state.hydrogen = context.hydrogen;
	renderAggregates();
}

if (dom.deviceControls) {
	dom.deviceControls.addEventListener("click", (event) => {
		const toggle = event.target.closest("[data-plug-toggle]");
		if (!toggle) return;

		const plugId = toggle.dataset.plugToggle;
		const siteId = toggle.dataset.site;
		if (!plugId || !siteId) return;

		// Ne pas permettre de cliquer si l'état n'est pas encore connu
		if (toggle.dataset.state === "unknown") {
        	debugLog(`⏳ ${plugId}: état non encore synchronisé, action ignorée`);
			return;
		}

		const nextState = toggle.dataset.state === "on" ? "off" : "on";
		updatePlugState(siteId, plugId, nextState, "manual");

		const site = state.sites.get(siteId) || state.selectedSite;
		if (site && site.id === siteId) {
			renderDeviceControls(site);
		} else {
			renderDeviceControls();
		}
	});
}

function updateDeviceState(deviceId, payload) {
	if (payload?.siteId && SMART_PLUG_LOOKUP.has(deviceId)) {
		const desired = payload.state === "on" ? "on" : "off";
		const siteId = payload.siteId;
		updatePlugState(siteId, deviceId, desired, "mqtt");
		if (state.selectedSite?.id === siteId) {
			renderDeviceControls(state.selectedSite);
		}
		return;
	}

	const statusEl = dom.deviceControls?.querySelector(`[data-device="${deviceId}"]`);
	if (!statusEl) return;

	let statusLabel = "En attente";
	if (typeof payload === "string") {
		statusLabel = payload;
	} else if (payload?.state) {
		statusLabel = payload.state === "on" ? "Actif" : "Veille";
	}

	statusEl.textContent = `${statusLabel}${payload?.power ? ` • ${payload.power.toFixed?.(1)} kW` : ""}`;

	if (payload?.state) {
		const toggle = dom.deviceControls?.querySelector(`[data-plug-toggle="${deviceId}"]`);
		if (toggle) {
			const isOn = payload.state === "on";
			toggle.dataset.state = isOn ? "on" : "off";
			toggle.setAttribute("aria-checked", String(isOn));
		}
	}
}

function publishCommand(topic, payload) {
	const serialized = JSON.stringify(payload);
	if (state.mqttClient && state.mqttClient.connected) {
		state.mqttClient.publish(topic, serialized, { qos: 1 });
	} else {
		state.pendingCommands.push({ topic, payload });
	}
}

function startSimulationFallback() {
	const simulate = () => {
		if (!state.useSimulation) return;

		PRESET_SITES.forEach((site) => {
			const baseProd = Math.random() * 6 + 2;
			const consumption = Math.random() * 5 + 1.5;
			const exchange = baseProd - consumption;
			const autonomy = Math.max(
				0,
				Math.min(100, (Math.min(baseProd, consumption) / consumption) * 100)
			);
			const storage = Math.max(0, Math.min(20, Math.random() * 18));

			upsertSite(site.id, {
				...site,
				production: Number(baseProd.toFixed(2)),
				consumption: Number(consumption.toFixed(2)),
				exchange: Number(exchange.toFixed(2)),
				autonomy: Number(autonomy.toFixed(0)),
				storage: Number(storage.toFixed(1)),
				timestamp: Date.now(),
			});
		});

		// Ne mettre à jour le contexte que si un site est explicitement sélectionné via le dropdown
		if (state.selectedSite && dom.presetSite && dom.presetSite.value) {
			applySiteContext(state.selectedSite);
		} else {
			state.communityFlows = [];
			state.hydrogen = null;
			renderAggregates();
		}

		addAlert({
			level: "info",
			message: "Simulation : ajuster la configuration MQTT pour recevoir les données réelles.",
		});
	};

	setTimeout(() => {
		if (state.useSimulation) {
			simulate();
			setInterval(simulate, 8000);
		}
	}, 2000);
}


// =====================================================
// API BACKEND INTEGRATION
// =====================================================
const API_BASE = "https://192.168.1.2/api";

// Mapping entre sites frontend et maisons backend
const SITE_TO_MAISON = {
    "site-001": 1,  // Pharmacie Kennedy -> Maison_1
    "site-002": 2,  // Banque des Résidences -> Maison_2
    "site-003": 3,  // Salle de sport -> Maison_3
};

// =====================================================
// ESP8266 INTEGRATION
// =====================================================
let espChart = null;
const espState = {
    lastRaw: 0,
    lastScaled: 0,
    lastUpdate: null,
    history: [],
    connected: false,
    powerStatus: "unknown"  // État ON/OFF de la prise virtuelle ESP (unknown = loading)
};

// Initialiser le graphique ESP
function setupEspChart() {
    const espCtx = document.getElementById("chart-esp");
    if (!espCtx) return;
    
    espChart = new Chart(espCtx, {
        type: "line",
        data: {
            labels: [],
            datasets: [
                {
                    label: "Production simulée (W)",
                    data: [],
                    borderColor: "#ffd166",
                    backgroundColor: "rgba(255, 209, 102, 0.2)",
                    fill: true,
                    tension: 0.35,
                },
                {
                    label: "Valeur brute",
                    data: [],
                    borderColor: "#19c37d",
                    backgroundColor: "rgba(25, 195, 125, 0.1)",
                    fill: false,
                    tension: 0.35,
                    yAxisID: "y1",
                    hidden: true,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: { color: "#e6edf3" },
                },
                tooltip: {
                    mode: "index",
                    intersect: false,
                },
            },
            scales: {
                x: {
                    ticks: { color: "#9aa8c2" },
                    grid: { color: "rgba(255,255,255,0.05)" },
                },
                y: {
                    type: "linear",
                    position: "left",
                    title: {
                        display: true,
                        text: "Production (W)",
                        color: "#ffd166",
                    },
                    ticks: { color: "#9aa8c2" },
                    grid: { color: "rgba(255,255,255,0.05)" },
                },
                y1: {
                    type: "linear",
                    position: "right",
                    title: {
                        display: true,
                        text: "Valeur brute",
                        color: "#19c37d",
                    },
                    ticks: { color: "#9aa8c2" },
                    grid: { display: false },
                },
            },
        },
    });
}

// Mettre à jour l'affichage ESP
function updateEspDisplay(data) {
    const rawEl = document.getElementById("esp-raw");
    const scaledEl = document.getElementById("esp-scaled");
    const progressEl = document.getElementById("esp-progress");
    const statusEl = document.getElementById("esp-status");
    const lastUpdateEl = document.getElementById("esp-last-update");
    
    if (!rawEl || !scaledEl) return;
    
    espState.lastRaw = data.raw || 0;
    espState.lastScaled = data.scaled || 0;
    espState.lastUpdate = new Date();
    espState.connected = true;
    
    // Mettre à jour les valeurs
    rawEl.textContent = espState.lastRaw;
    scaledEl.textContent = espState.lastScaled.toFixed(0);
    
    if (progressEl) {
        progressEl.value = espState.lastRaw;
    }
    
    if (statusEl) {
        statusEl.textContent = "🟢 Connecté";
        statusEl.className = "esp-status online";
    }
    
    if (lastUpdateEl) {
        lastUpdateEl.textContent = `Mise à jour: ${espState.lastUpdate.toLocaleTimeString("fr-FR")}`;
    }
    
    // Ajouter à l'historique
    espState.history.push({
        timestamp: espState.lastUpdate,
        raw: espState.lastRaw,
        scaled: espState.lastScaled,
    });
    
    // Limiter l'historique à 60 entrées
    if (espState.history.length > 60) {
        espState.history = espState.history.slice(-60);
    }
    
    // Mettre à jour le graphique
    updateEspChart();
}

// Mettre à jour le graphique ESP
function updateEspChart() {
    if (!espChart || !espState.history.length) return;
    
    const labels = espState.history.map((entry) =>
        entry.timestamp.toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        })
    );
    
    espChart.data.labels = labels;
    espChart.data.datasets[0].data = espState.history.map((entry) => entry.scaled);
    espChart.data.datasets[1].data = espState.history.map((entry) => entry.raw);
    espChart.update("none");
}

// Récupérer les données ESP depuis l'API
async function fetchEspData() {
    try {
        const response = await fetch(`${API_BASE}/esp/potentiometre`);
        if (!response.ok) throw new Error("ESP API non disponible");
        
        const data = await response.json();
        
        if (data.raw !== undefined && data.scaled !== undefined) {
            updateEspDisplay(data);
            debugLog("ESP data:", data);
        }
        
    } catch (err) {
        console.warn("Erreur données ESP:", err);
        const statusEl = document.getElementById("esp-status");
        if (statusEl) {
            statusEl.textContent = "🔴 Déconnecté";
            statusEl.className = "esp-status offline";
        }
        espState.connected = false;
    }
}

// Récupérer l'historique ESP au démarrage
async function fetchEspHistory() {
    try {
        const response = await fetch(`${API_BASE}/esp/potentiometre/history`);
        if (!response.ok) throw new Error("ESP history non disponible");
        
        const data = await response.json();
        
        if (data.history && data.history.length > 0) {
            espState.history = data.history.map((entry) => ({
                timestamp: new Date(entry.timestamp),
                raw: entry.raw,
                scaled: entry.scaled,
            }));
            
            // Afficher la dernière valeur
            const lastEntry = data.history[data.history.length - 1];
            updateEspDisplay({
                raw: lastEntry.raw,
                scaled: lastEntry.scaled,
            });
            
            updateEspChart();
            debugLog("ESP history loaded:", data.history.length, "entries");
        }
        
    } catch (err) {
        console.warn("Erreur chargement historique ESP:", err);
    }
}

// ============================================
// CONTRÔLE ESP (PRISE VIRTUELLE ON/OFF)
// ============================================

/**
 * Contrôle l'état ON/OFF de la prise virtuelle ESP
 * @param {boolean} turnOn - true pour ON, false pour OFF
 */
async function controlEspPower(turnOn) {
    const action = turnOn ? "on" : "off";
    try {
        const response = await fetch(`${API_BASE}/esp/${action}`, {
            method: "POST",
        });
        
        if (response.ok) {
            const data = await response.json();
            if (data.success) {
                // L'API retourne power_state, pas state
                const newState = data.power_state || data.state || action;
                espState.powerStatus = newState;
                updateEspPowerDisplay();
                // Synchroniser aussi le bouton dans la liste des prises
                syncEspPlugButton(newState);
                debugLog(`✅ ESP prise virtuelle: ${newState.toUpperCase()}`);
                return true;
            }
        }
        console.error(`❌ Échec contrôle ESP ${action}`);
        return false;
    } catch (error) {
        console.error(`❌ Erreur réseau ESP ${action}:`, error);
        return false;
    }
}

/**
 * Met à jour l'affichage du bouton de contrôle ESP
 */
function updateEspPowerDisplay() {
    const toggleBtn = document.getElementById("esp-power-toggle");
    const statusLabel = document.getElementById("esp-power-status");
    
    const isLoading = espState.powerStatus === "unknown";
    const isOn = espState.powerStatus === "on";
    
    if (toggleBtn) {
        toggleBtn.setAttribute("aria-checked", isOn);
        toggleBtn.dataset.state = espState.powerStatus;
        toggleBtn.disabled = isLoading;
        toggleBtn.title = isLoading ? "Chargement..." : (isOn ? "Éteindre la prise virtuelle" : "Allumer la prise virtuelle");
        // Mettre à jour les classes CSS du bouton
        toggleBtn.classList.remove("on", "off", "loading");
        toggleBtn.classList.add(isLoading ? "loading" : (isOn ? "on" : "off"));
        // Mettre à jour le texte du bouton
        const textSpan = toggleBtn.querySelector(".esp-power-text");
        if (textSpan) {
            textSpan.textContent = isLoading ? "..." : (isOn ? "ON" : "OFF");
        }
    }
    
    if (statusLabel) {
        statusLabel.textContent = isLoading ? "⏳ Chargement..." : (isOn ? "🟢 Prise ON" : "🔴 Prise OFF");
        statusLabel.className = `esp-power-label ${isLoading ? "loading" : (isOn ? "on" : "off")}`;
    }
}

/**
 * Récupère l'état actuel de la prise ESP
 */
async function fetchEspPowerStatus() {
    try {
        const response = await fetch(`${API_BASE}/esp/status`);
        if (response.ok) {
            const data = await response.json();
            // L'API retourne power_state, pas power_status
            const newStatus = data.power_state || data.power_status || "on";
            
            // Mettre à jour l'état local
            espState.powerStatus = newStatus;
            updateEspPowerDisplay();
            
            // Synchroniser avec le bouton dans la liste des prises
            syncEspPlugButton(newStatus);
            debugLog(`✅ ESP état initial chargé: ${newStatus}`);
        }
    } catch (err) {
        console.warn("Erreur récupération état ESP:", err);
    }
}

/**
 * Synchronise l'état du bouton ESP (Prise P1) dans la liste des prises
 */
function syncEspPlugButton(status) {
    const isOn = status === "on";
    
    // Mettre à jour l'état interne des prises
    if (state.selectedSite) {
        const siteStates = ensureSitePlugStates(state.selectedSite.id);
        if (siteStates && siteStates["plug-p1"]) {
            const currentState = siteStates["plug-p1"].state;
            if (currentState !== status) {
                siteStates["plug-p1"].state = status;
                siteStates["plug-p1"].lastUpdate = "sync";
                debugLog(`🔄 Prise P1 (ESP) synchronisée: ${currentState} → ${status}`);
            }
        }
    }
    
    // Mettre à jour le bouton toggle dans la liste des prises
    const toggle = dom.deviceControls?.querySelector('[data-plug-toggle="plug-p1"]');
    if (toggle) {
        const wasOn = toggle.dataset.state === "on";
        if (wasOn !== isOn) {
            toggle.dataset.state = status;
            toggle.setAttribute("aria-checked", String(isOn));
            toggle.title = isOn ? "Couper Prise P1" : "Activer Prise P1";
            debugLog(`🔄 Bouton Prise P1 mis à jour: ${wasOn ? "on" : "off"} → ${status}`);
        }
        if (toggle.disabled && status !== "unknown") {
            toggle.disabled = false;
            toggle.removeAttribute("disabled");
        }
    }
    
    // Mettre à jour le label de statut
    const statusEl = dom.deviceControls?.querySelector('[data-device="plug-p1"]');
    if (statusEl) {
        const mode = state.selectedSite ? ensureSitePlugStates(state.selectedSite.id)?.["plug-p1"]?.lastUpdate : "sync";
        const modeLabel = mode === "automation" ? "Pilotage auto" : mode === "sync" ? "Sync" : "Manuel";
        statusEl.textContent = `${isOn ? "Actif" : "Veille"} · ${modeLabel}`;
    }
}

/**
 * Synchronise l'état de toutes les prises depuis la BDD (pour multi-clients)
 * NOTE: On ne pilote PAS les prises ici, on synchronise seulement l'affichage
 */
async function syncAllPlugsStatus() {
    try {
        // Récupérer les statuts depuis la BDD via l'API
        const response = await fetch(`${API_BASE}/prises/1/status`);
        if (response.ok) {
            const data = await response.json();
            if (data.success && data.prises) {
                for (const prise of data.prises) {
                    // Synchroniser la prise ESP
                    if (prise.nom === "prise_esp") {
                        if (espState.powerStatus !== prise.status) {
                            espState.powerStatus = prise.status;
                            updateEspPowerDisplay();
                            syncEspPlugButton(prise.status);
                            debugLog(`🔄 ESP synchronisé depuis BDD: ${prise.status}`);
                        }
                    }
                    // Synchroniser les prises Meross par UUID
                    else if (prise.meross_uuid) {
                        const plug = SMART_PLUGS.find(p => p.merossId === prise.meross_uuid);
                        if (plug) {
                            syncPlugButton(plug.id, prise.status);
                        }
                    }
                    // Synchroniser les prises Shelly par nom
                    else if (prise.nom && prise.nom.startsWith("shelly_switch_")) {
                        const switchId = parseInt(prise.nom.replace("shelly_switch_", ""));
                        const plug = SMART_PLUGS.find(p => p.type === "shelly" && p.shellyId === switchId);
                        if (plug) {
                            syncPlugButton(plug.id, prise.status);
                        }
                    }
                }
            }
        }
        
        // Synchroniser aussi les prises Shelly depuis l'API Shelly (état réel)
        try {
            const shellyResponse = await fetch(`${SHELLY_API.baseUrl}/switches`);
            if (shellyResponse.ok) {
                const shellyData = await shellyResponse.json();
                if (shellyData.success && shellyData.switches) {
                    for (const sw of shellyData.switches) {
                        const plug = SMART_PLUGS.find(p => p.type === "shelly" && p.shellyId === sw.id);
                        if (plug) {
                            const status = sw.output ? "on" : "off";
                            syncPlugButton(plug.id, status);
                        }
                    }
                }
            }
        } catch (err) {
            // Ignorer si Shelly non disponible
        }
        
        // NOTE: On ne vérifie plus la puissance Meross pour déterminer on/off
        // car une prise peut être ON avec 0W (rien de branché)
        
    } catch (err) {
        console.warn("Erreur synchronisation prises:", err);
    }
}

/**
 * Synchronise l'état d'un bouton prise dans la liste (générique pour toutes les prises)
 */
function syncPlugButton(plugId, status) {
    const isOn = status === "on";
    
    // Mettre à jour l'état interne (seulement l'affichage, PAS de commande physique)
    if (state.selectedSite) {
        const siteStates = ensureSitePlugStates(state.selectedSite.id);
        if (siteStates && siteStates[plugId]) {
            const currentState = siteStates[plugId].state;
            // Ne mettre à jour que si l'état était "unknown" ou différent
            if (currentState === "unknown" || currentState !== status) {
                siteStates[plugId].state = status;
                siteStates[plugId].lastUpdate = "sync";
                if (currentState !== "unknown") {
                    debugLog(`🔄 ${plugId} synchronisé: ${currentState} → ${status}`);
                }
            }
        }
    }
    
    // Mettre à jour le bouton toggle (affichage uniquement)
    const toggle = dom.deviceControls?.querySelector(`[data-plug-toggle="${plugId}"]`);
    if (toggle) {
        toggle.dataset.state = status;
        toggle.setAttribute("aria-checked", String(isOn));
        if (toggle.disabled && status !== "unknown") {
            toggle.disabled = false;
            toggle.removeAttribute("disabled");
        }
    }
    
    // Mettre à jour le label de statut
    const statusEl = dom.deviceControls?.querySelector(`[data-device="${plugId}"]`);
    if (statusEl) {
        statusEl.textContent = `${isOn ? "Actif" : "Veille"} · Sync`;
    }
}

// Alias pour compatibilité
const syncMerossPlugButton = syncPlugButton;

// Charger les données depuis l API backend
// Nouvelle version de fetchApiData avec les bons champs
async function fetchApiData() {
    try {
        // Récupérer la liste des maisons avec leur état
        const response = await fetch(`${API_BASE}/maisons`);
        if (!response.ok) throw new Error("Erreur API maisons");
        const data = await response.json();
        const maisons = data.maisons || [];
        
        debugLog("Données API reçues:", maisons);
        
        // Mettre à jour les sites avec les données réelles
        for (const [siteId, maisonId] of Object.entries(SITE_TO_MAISON)) {
            const preset = PRESET_SITES.find(s => s.id === siteId);
            if (!preset) continue;
            
            // Trouver la maison correspondante
            const maison = maisons.find(m => m.id === maisonId);
            
            if (maison) {
                // Convertir Wh en kW
                const production = (maison.production_wh || 0) / 1000;
                const consumption = (maison.consommation_wh || 0) / 1000;
                const exchange = production - consumption;
                const autonomy = consumption > 0 
                    ? Math.min(100, Math.max(0, (Math.min(production, consumption) / consumption) * 100))
                    : 0;
                
                // Charger l'historique 24h pour ce site
                const history24h = await fetch24hHistory(maisonId);
                
                upsertSite(siteId, {
                    ...preset,
                    production: Number(production.toFixed(2)),
                    consumption: Number(consumption.toFixed(2)),
                    exchange: Number(exchange.toFixed(2)),
                    autonomy: Number(autonomy.toFixed(0)),
                    storage: exchange > 0 ? Number((exchange * 0.8).toFixed(1)) : 0,
                    timestamp: Date.now(),
                    history24h: history24h,
                });
                
                debugLog(`Site ${siteId} mis à jour depuis maison ${maisonId}: prod=${production}kW, conso=${consumption}kW`);
            } else {
                // Fallback: utiliser les endpoints détaillés
                try {
                    const prodRes = await fetch(`${API_BASE}/maisons/${maisonId}/production`);
                    if (prodRes.ok) {
                        const prodData = await prodRes.json();
                        const lastProd = prodData.production?.[0];
                        
                        if (lastProd) {
                            const production = (lastProd.dc_input_power_w || 0) / 1000;
                            const consumption = (lastProd.consumption_power_w || 0) / 1000;
                            const exchange = production - consumption;
                            const autonomy = consumption > 0 
                                ? Math.min(100, Math.max(0, (Math.min(production, consumption) / consumption) * 100))
                                : 0;
                            
                            // Charger l'historique 24h pour ce site
                            const history24h = await fetch24hHistory(maisonId);
                            
                            upsertSite(siteId, {
                                ...preset,
                                production: Number(production.toFixed(2)),
                                consumption: Number(consumption.toFixed(2)),
                                exchange: Number(exchange.toFixed(2)),
                                autonomy: Number(autonomy.toFixed(0)),
                                storage: exchange > 0 ? Number((exchange * 0.8).toFixed(1)) : 0,
                                timestamp: Date.now(),
                                history24h: history24h,
                            });
                            
                            debugLog(`Site ${siteId} (fallback): prod=${production}kW, conso=${consumption}kW`);
                        }
                    }
                } catch (err) {
                    console.warn(`Erreur données maison ${maisonId}:`, err);
                }
            }
        }
        
        // Désactiver la simulation si API fonctionne
        state.useSimulation = false;
        
        // Rafraîchir l affichage avec le site sélectionné mis à jour
        // Ne mettre à jour les graphiques QUE si un site est explicitement sélectionné via le dropdown
        if (state.selectedSite && dom.presetSite && dom.presetSite.value) {
            // Récupérer le site mis à jour depuis state.sites
            const updatedSite = state.sites.get(state.selectedSite.id);
            if (updatedSite) {
                applySiteContext(updatedSite);
                // Forcer la mise à jour des graphiques avec l'historique 24h
                if (updatedSite.history24h && updatedSite.history24h.length > 0) {
                    updateCharts24h(updatedSite);
                    debugLog("Graphiques 24h forcés pour", updatedSite.id, "avec", updatedSite.history24h.length, "entrées");
                }
            }
        }
        
        addAlert({
            level: "success",
            message: "Données API chargées avec succès",
        });
        
    } catch (err) {
        console.error("Erreur chargement API:", err);
        state.useSimulation = true;
        addAlert({
            level: "warning",
            message: "API non disponible, mode simulation actif",
        });
    }
}

// Récupérer l'historique 24h pour une maison (utilise le nouvel endpoint combiné)
async function fetch24hHistory(maisonId) {
    try {
        const response = await fetch(`${API_BASE}/maisons/${maisonId}/history24h`);
        if (!response.ok) {
            console.warn(`Erreur API history24h maison ${maisonId}`);
            return [];
        }
        
        const data = await response.json();
        if (!data.success || !data.history) {
            return [];
        }
        
        // Convertir au format attendu par les graphiques
        const sorted = data.history.map(h => ({
            heure: new Date(h.heure),
            production: h.production || 0,
            consumption: h.consommation || 0,
            bilan: h.bilan || 0,
        }));
        
        debugLog(`Historique 24h maison ${maisonId}:`, sorted.length, "entrées");
        return sorted;
        
    } catch (err) {
        console.warn(`Erreur historique maison ${maisonId}:`, err);
        return [];
    }
}

// Mettre à jour les graphiques avec l'historique 24h
function updateCharts24h(site) {
    if (!site || !site.history24h || !site.history24h.length) {
        setChartsVisibility(false);
        return;
    }

    setChartsVisibility(true);
    
    const history = site.history24h;
    
    // Labels: heures au format HH:00
    const labels = history.map(entry => {
        const h = entry.heure;
        return h.toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit"
        });
    });
    
    // Données en kW
    const productionData = history.map(e => (e.production / 1000).toFixed(2));
    const consumptionData = history.map(e => (e.consumption / 1000).toFixed(2));
    const exchangeData = history.map(e => ((e.production - e.consumption) / 1000).toFixed(2));
    
    // Autonomie: min(prod, conso) / conso * 100
    const autonomyData = history.map(e => {
        if (e.consumption <= 0) return 0;
        return Math.min(100, Math.max(0, (Math.min(e.production, e.consumption) / e.consumption) * 100)).toFixed(0);
    });
    
    // Stockage simulé basé sur le surplus
    const storageData = history.map(e => {
        const surplus = e.production - e.consumption;
        return surplus > 0 ? (surplus / 1000 * 0.8).toFixed(1) : 0;
    });
    
    // Mettre à jour le graphique Production/Consommation
    if (productionChart) {
        productionChart.data.labels = labels;
        productionChart.data.datasets[0].data = productionData;
        productionChart.data.datasets[1].data = consumptionData;
        productionChart.data.datasets[2].data = exchangeData;
        productionChart.update("none");
    }
    
    // Mettre à jour le graphique Autonomie/Stockage
    if (autonomyChart) {
        autonomyChart.data.labels = labels;
        autonomyChart.data.datasets[0].data = autonomyData;
        autonomyChart.data.datasets[1].data = storageData;
        autonomyChart.update("none");
    }
    
    debugLog("Graphiques 24h mis à jour pour", site.id);
}

// Calcul du statut énergétique basé sur le delta production-consommation
// Surproduction: delta > 100W, Équilibre: -100W <= delta <= 100W, Sous-production: delta < -100W
function computeEnergyStatusFromDelta(production, consumption) {
    const delta = production - consumption;
    const deltaW = delta * 1000; // Convertir en W si en kW
    
    if (deltaW > 100) return "surplus";
    if (deltaW >= -100) return "balanced";
    return "deficit";
}

async function fetchSimulationData(hour) {
    try {
        const response = await fetch(`${API_BASE}/simulation/${hour}`);
        if (!response.ok) throw new Error("Erreur API simulation");
        const data = await response.json();
        
        debugLog(`Simulation heure ${hour}:`, data);
        return data;
        
    } catch (err) {
        console.warn("Erreur simulation:", err);
        return null;
    }
}

// Site pour lequel afficher la section ESP (Maison 1 = site-001)
const ESP_SITE_ID = "site-001";

// Afficher/cacher la section ESP selon le site sélectionné
function updateEspSectionVisibility(siteId) {
    const espSection = document.getElementById("esp-section");
    if (!espSection) return;
    
    if (siteId === ESP_SITE_ID) {
        espSection.style.display = "block";
        debugLog("Section ESP affichée pour", siteId);
    } else {
        espSection.style.display = "none";
        debugLog("Section ESP cachée (site:", siteId, ")");
    }
}

// Charger les données au démarrage après l initialisation
setTimeout(() => {
    fetchApiData();
    // Rafraîchir toutes les 30 secondes
    setInterval(fetchApiData, 30000);
    
    // Initialiser l'ESP8266
    setupEspChart();
    fetchEspHistory();
    fetchEspPowerStatus();  // Charger l'état ON/OFF
    // Rafraîchir données ESP toutes les 30 secondes
    setInterval(fetchEspData, 30000);
    
    // Synchronisation des états des prises au démarrage et toutes les 5 secondes (multi-clients)
    syncAllPlugsStatus();
    setInterval(syncAllPlugsStatus, 30000);
    
    // Initialiser les graphiques de redistribution
    setupRedistributionCharts();
    fetchRedistributionStatus();
    setInterval(fetchRedistributionStatus, 10000);
    
    // Gestionnaire de clic pour le bouton de contrôle ESP
    document.addEventListener("click", (event) => {
        const toggle = event.target.closest("#esp-power-toggle");
        if (toggle) {
            const isCurrentlyOn = toggle.dataset.state === "on";
            controlEspPower(!isCurrentlyOn);
        }
    });
    
    // Gestionnaire de clic pour le bouton de redistribution global
    document.addEventListener("click", (event) => {
        const toggle = event.target.closest("#redistribution-toggle");
        if (toggle) {
            toggleRedistribution(); // Toggle global
        }
    });
    
    // Gestionnaires pour les checkboxes de cibles
    document.addEventListener("change", (event) => {
        if (event.target.id === "redistribution-pharmacy") {
            toggleRedistribution("pharmacy");
        } else if (event.target.id === "redistribution-bank") {
            toggleRedistribution("bank");
        }
    });
}, 1000);

// =====================================================
// REDISTRIBUTION DU SURPLUS
// =====================================================

let redistributionGymChart = null;
let redistributionRecipientsChart = null;
// Nouveaux graphiques de flux énergétiques par bâtiment
let flowGymnaseChart = null;
let flowPharmacieChart = null;
let flowBanqueChart = null;

let redistributionState = {
    enabled: false,
    toPharmacyEnabled: true,
    toBankEnabled: true,
    surplusGym: 0,
    toPharmacy: 0,
    toBank: 0,
    surplusConserved: 0,
    totalRedistributed: 0,
    gymnaseData: { production: 0, consommation: 0, bilan: 0, sent: 0 },
    pharmacieData: { production: 0, consommation: 0, bilan: 0, deficit: 0, received: 0, needCovered: 0 },
    banqueData: { production: 0, consommation: 0, bilan: 0, deficit: 0, received: 0, needCovered: 0 }
};

/**
 * Initialise les graphiques de redistribution
 */
function setupRedistributionCharts() {
    const gymCtx = document.getElementById("chart-redistribution-gym");
    const recipientsCtx = document.getElementById("chart-redistribution-recipients");
    
    if (gymCtx) {
        redistributionGymChart = new Chart(gymCtx, {
            type: "doughnut",
            data: {
                labels: ["Vers Pharmacie", "Vers Banque", "Conservé"],
                datasets: [{
                    data: [0, 0, 0],
                    backgroundColor: ["#ef4444", "#3b82f6", "#22c55e"],
                    borderWidth: 2,
                    borderColor: "#1a1a2e"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom",
                        labels: { color: "#e5e7eb", font: { size: 11 } }
                    },
                    title: {
                        display: true,
                        text: "Distribution du surplus",
                        color: "#e5e7eb"
                    }
                }
            }
        });
    }
    
    if (recipientsCtx) {
        redistributionRecipientsChart = new Chart(recipientsCtx, {
            type: "bar",
            data: {
                labels: ["Pharmacie", "Banque"],
                datasets: [
                    {
                        label: "Production propre",
                        data: [0, 0],
                        backgroundColor: "#22c55e"
                    },
                    {
                        label: "Reçu du Gymnase",
                        data: [0, 0],
                        backgroundColor: "#f59e0b"
                    },
                    {
                        label: "Consommation",
                        data: [0, 0],
                        backgroundColor: "#ef4444"
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        stacked: false,
                        ticks: { color: "#9ca3af" },
                        grid: { color: "#374151" }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: { color: "#9ca3af" },
                        grid: { color: "#374151" },
                        title: { display: true, text: "Wh", color: "#9ca3af" }
                    }
                },
                plugins: {
                    legend: {
                        position: "bottom",
                        labels: { color: "#e5e7eb", font: { size: 11 } }
                    }
                }
            }
        });
    }
    
    // Initialiser les graphiques de flux énergétiques par bâtiment
    setupFlowCharts();
}

/**
 * Configuration commune pour les graphiques de flux
 */
function createFlowChartConfig(title, labels, colors) {
    return {
        type: "bar",
        data: {
            labels: labels,
            datasets: [{
                data: [0, 0, 0, 0],
                backgroundColor: colors,
                borderRadius: 6,
                barThickness: 35,
                maxBarThickness: 45
            }]
        },
        options: {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: {
                    left: 15,
                    right: 25,
                    top: 15,
                    bottom: 15
                }
            },
            plugins: {
                legend: { display: false },
                title: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `${ctx.raw.toFixed(0)} W`
                    }
                },
                datalabels: {
                    display: false
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    ticks: { 
                        color: "#9ca3af",
                        font: { size: 11 },
                        maxTicksLimit: 5
                    },
                    grid: { color: "#374151" }
                },
                y: {
                    ticks: { 
                        color: "#e5e7eb",
                        font: { size: 13, weight: 500 },
                        padding: 15
                    },
                    grid: { display: false },
                    afterFit: (scale) => {
                        scale.width = 120;
                    }
                }
            }
        }
    };
}

/**
 * Initialise les graphiques de flux par bâtiment
 */
function setupFlowCharts() {
    // Graphique Gymnase
    const gymFlowCtx = document.getElementById("chart-flow-gymnase");
    if (gymFlowCtx) {
        flowGymnaseChart = new Chart(gymFlowCtx, createFlowChartConfig(
            "Flux énergétiques",
            ["Production", "Consommation", "Envoyé", "Conservé"],
            ["#22c55e", "#ef4444", "#f59e0b", "#a78bfa"]
        ));
    }
    
    // Graphique Pharmacie
    const pharmaFlowCtx = document.getElementById("chart-flow-pharmacie");
    if (pharmaFlowCtx) {
        flowPharmacieChart = new Chart(pharmaFlowCtx, createFlowChartConfig(
            "Flux énergétiques",
            ["Production", "Consommation", "Reçu", "Déficit restant"],
            ["#22c55e", "#ef4444", "#60a5fa", "#f97316"]
        ));
    }
    
    // Graphique Banque
    const bankFlowCtx = document.getElementById("chart-flow-banque");
    if (bankFlowCtx) {
        flowBanqueChart = new Chart(bankFlowCtx, createFlowChartConfig(
            "Flux énergétiques",
            ["Production", "Consommation", "Reçu", "Bilan final"],
            ["#22c55e", "#ef4444", "#60a5fa", "#a78bfa"]
        ));
    }
}

/**
 * Récupère le statut de redistribution depuis l'API
 */
async function fetchRedistributionStatus() {
    try {
        const response = await fetch(`${API_BASE}/redistribution/status`);
        if (!response.ok) throw new Error("Erreur API redistribution");
        
        const data = await response.json();
        if (data.success) {
            redistributionState.enabled = data.enabled;
            redistributionState.toPharmacyEnabled = data.to_pharmacy_enabled ?? true;
            redistributionState.toBankEnabled = data.to_bank_enabled ?? true;
            redistributionState.surplusGym = data.surplus_gym_wh || 0;
            redistributionState.toPharmacy = data.to_pharmacy_wh || 0;
            redistributionState.toBank = data.to_bank_wh || 0;
            redistributionState.surplusConserved = data.surplus_conserved_wh || 0;
            redistributionState.totalRedistributed = data.total_redistributed_wh || 0;
            
            if (data.maisons) {
                redistributionState.gymnaseData = {
                    ...data.maisons.gymnase,
                    sent: data.maisons.gymnase?.sent || 0
                };
                redistributionState.pharmacieData = {
                    ...data.maisons.pharmacie,
                    deficit: data.maisons.pharmacie?.deficit || 0,
                    needCovered: data.maisons.pharmacie?.need_covered || 0
                };
                redistributionState.banqueData = {
                    ...data.maisons.banque,
                    deficit: data.maisons.banque?.deficit || 0,
                    needCovered: data.maisons.banque?.need_covered || 0
                };
            }
            
            updateRedistributionUI();
            updateRedistributionStats();
            updateRedistributionCharts();
            updateFlowCharts();  // Mise à jour des nouveaux graphiques
            updateFlowSummary(); // Mise à jour des valeurs textuelles
        }
    } catch (err) {
        console.warn("Erreur récupération redistribution:", err);
    }
}

/**
 * Active/désactive la redistribution (global ou granulaire)
 * @param {string|null} target - null pour global, "pharmacy" ou "bank" pour granulaire
 */
async function toggleRedistribution(target = null) {
    try {
        const url = target 
            ? `${API_BASE}/redistribution/toggle?target=${target}`
            : `${API_BASE}/redistribution/toggle`;
        
        const response = await fetch(url, { method: "POST" });
        if (!response.ok) throw new Error("Erreur toggle redistribution");
        
        const data = await response.json();
        if (data.success) {
            redistributionState.enabled = data.enabled;
            redistributionState.toPharmacyEnabled = data.to_pharmacy_enabled ?? true;
            redistributionState.toBankEnabled = data.to_bank_enabled ?? true;
            updateRedistributionUI();
            // Rafraîchir les données complètes
            await fetchRedistributionStatus();
            debugLog(`Redistribution ${target || 'global'}: enabled=${data.enabled}, pharmacy=${data.to_pharmacy_enabled}, bank=${data.to_bank_enabled}`);
        }
    } catch (err) {
        console.error("Erreur toggle redistribution:", err);
    }
}

/**
 * Met à jour l'interface de redistribution
 */
function updateRedistributionUI() {
    const toggleBtn = document.getElementById("redistribution-toggle");
    const statusLabel = document.getElementById("redistribution-status");
    const pharmacyCheckbox = document.getElementById("redistribution-pharmacy");
    const bankCheckbox = document.getElementById("redistribution-bank");
    
    if (toggleBtn) {
        toggleBtn.dataset.enabled = redistributionState.enabled;
        toggleBtn.textContent = redistributionState.enabled ? "Désactiver" : "Activer";
        toggleBtn.classList.toggle("enabled", redistributionState.enabled);
    }
    
    // Mettre à jour les checkboxes
    if (pharmacyCheckbox) {
        pharmacyCheckbox.checked = redistributionState.toPharmacyEnabled;
    }
    if (bankCheckbox) {
        bankCheckbox.checked = redistributionState.toBankEnabled;
    }
    
    if (statusLabel) {
        if (redistributionState.enabled) {
            const surplus = redistributionState.surplusGym;
            const toPharmacy = redistributionState.toPharmacy;
            const toBank = redistributionState.toBank;
            const pharmacyDeficit = redistributionState.pharmacieData.deficit || 0;
            const bankDeficit = redistributionState.banqueData.deficit || 0;
            
            if (surplus > 0) {
                let distribution = "";
                const totalRedistributed = toPharmacy + toBank;
                
                if (totalRedistributed === 0) {
                    // Aucune redistribution (personne n'en a besoin ou tout désactivé)
                    if (!redistributionState.toPharmacyEnabled && !redistributionState.toBankEnabled) {
                        distribution = "Aucune cible active";
                    } else {
                        distribution = "Aucun bâtiment en déficit";
                    }
                } else if (toPharmacy > 0 && toBank > 0) {
                    // Les deux reçoivent
                    const pctPharma = ((toPharmacy / totalRedistributed) * 100).toFixed(0);
                    const pctBank = ((toBank / totalRedistributed) * 100).toFixed(0);
                    distribution = `${pctPharma}% Pharmacie, ${pctBank}% Banque (selon besoins)`;
                } else if (toPharmacy > 0) {
                    // Seule la pharmacie reçoit
                    distribution = bankDeficit === 0 ? "100% Pharmacie (Banque en surplus)" : "100% Pharmacie";
                } else if (toBank > 0) {
                    // Seule la banque reçoit
                    distribution = pharmacyDeficit === 0 ? "100% Banque (Pharmacie en surplus)" : "100% Banque";
                }
                
                statusLabel.textContent = `✅ Active · Surplus: ${surplus.toFixed(0)} W → ${distribution}`;
            } else {
                statusLabel.textContent = `✅ Active · Pas de surplus actuellement`;
            }
        } else {
            statusLabel.textContent = "❌ Désactivée · Le gymnase conserve son surplus";
        }
    }
}

/**
 * Met à jour les statistiques affichées
 */
function updateRedistributionStats() {
    const gym = redistributionState.gymnaseData;
    const pharma = redistributionState.pharmacieData;
    const bank = redistributionState.banqueData;
    
    // Gymnase
    const gymProd = document.getElementById("gym-prod");
    const gymConso = document.getElementById("gym-conso");
    const gymSurplus = document.getElementById("gym-surplus");
    if (gymProd) gymProd.textContent = (gym.production || 0).toFixed(0);
    if (gymConso) gymConso.textContent = (gym.consommation || 0).toFixed(0);
    if (gymSurplus) gymSurplus.textContent = Math.max(0, gym.bilan || 0).toFixed(0);
    
    // Pharmacie
    const pharmaConso = document.getElementById("pharma-conso");
    const pharmaReceived = document.getElementById("pharma-received");
    if (pharmaConso) pharmaConso.textContent = (pharma.consommation || 0).toFixed(0);
    if (pharmaReceived) pharmaReceived.textContent = (pharma.received || 0).toFixed(0);
    
    // Banque
    const bankProd = document.getElementById("bank-prod");
    const bankConso = document.getElementById("bank-conso");
    const bankReceived = document.getElementById("bank-received");
    if (bankProd) bankProd.textContent = (bank.production || 0).toFixed(0);
    if (bankConso) bankConso.textContent = (bank.consommation || 0).toFixed(0);
    if (bankReceived) bankReceived.textContent = (bank.received || 0).toFixed(0);
}

/**
 * Met à jour les graphiques de redistribution
 */
function updateRedistributionCharts() {
    const gym = redistributionState.gymnaseData;
    const pharmacy = redistributionState.pharmacieData;
    const bank = redistributionState.banqueData;
    
    // Graphique Gymnase (surplus distribué)
    if (redistributionGymChart) {
        const surplus = Math.max(gym.bilan || 0, 0);
        const toPharmacy = redistributionState.toPharmacy || 0;
        const toBank = redistributionState.toBank || 0;
        const conserved = Math.max(surplus - toPharmacy - toBank, 0);
        
        redistributionGymChart.data.datasets[0].data = [toPharmacy, toBank, conserved];
        redistributionGymChart.options.plugins.title.text = 
            surplus > 0 ? `Surplus: ${surplus.toFixed(0)} Wh` : "Pas de surplus";
        redistributionGymChart.update("none");
    }
    
    // Graphique Pharmacie & Banque
    if (redistributionRecipientsChart) {
        const pharmacyReceived = pharmacy.received || 0;
        const bankReceived = bank.received || 0;
        
        redistributionRecipientsChart.data.datasets[0].data = [
            Math.max(pharmacy.production || 0, 0),
            Math.max(bank.production || 0, 0)
        ];
        redistributionRecipientsChart.data.datasets[1].data = [
            pharmacyReceived,
            bankReceived
        ];
        redistributionRecipientsChart.data.datasets[2].data = [
            pharmacy.consommation || 0,
            bank.consommation || 0
        ];
        redistributionRecipientsChart.update("none");
    }
}

// Vérifier la santé de l API
async function checkApiHealth() {
    try {
        const response = await fetch(`${API_BASE}/health`);
        const data = await response.json();
        debugLog("API Health:", data);
        return data;
    } catch (err) {
        console.error("API non accessible:", err);
        return null;
    }
}

/**
 * Met à jour les graphiques de flux énergétiques par bâtiment
 */
function updateFlowCharts() {
    const gym = redistributionState.gymnaseData;
    const pharma = redistributionState.pharmacieData;
    const bank = redistributionState.banqueData;
    
    // Graphique Gymnase
    if (flowGymnaseChart) {
        const prod = gym.production || 0;
        const conso = gym.consommation || 0;
        const sent = gym.sent || 0;
        const conserved = Math.max(0, (gym.bilan || 0) - sent);
        
        flowGymnaseChart.data.datasets[0].data = [prod, conso, sent, conserved];
        flowGymnaseChart.update("none");
    }
    
    // Graphique Pharmacie
    if (flowPharmacieChart) {
        const prod = pharma.production || 0;
        const conso = pharma.consommation || 0;
        const received = pharma.received || 0;
        const deficitRestant = Math.max(0, (pharma.deficit || 0) - received);
        
        flowPharmacieChart.data.datasets[0].data = [prod, conso, received, deficitRestant];
        flowPharmacieChart.update("none");
    }
    
    // Graphique Banque
    if (flowBanqueChart) {
        const prod = bank.production || 0;
        const conso = bank.consommation || 0;
        const received = bank.received || 0;
        const bilanFinal = prod + received - conso;
        
        flowBanqueChart.data.datasets[0].data = [prod, conso, received, Math.abs(bilanFinal)];
        // Changer la couleur du bilan selon positif/négatif
        flowBanqueChart.data.datasets[0].backgroundColor[3] = bilanFinal >= 0 ? "#22c55e" : "#ef4444";
        flowBanqueChart.data.labels[3] = bilanFinal >= 0 ? "Surplus final" : "Déficit final";
        flowBanqueChart.update("none");
    }
}

/**
 * Met à jour les valeurs textuelles des flux énergétiques
 */
function updateFlowSummary() {
    const gym = redistributionState.gymnaseData;
    const pharma = redistributionState.pharmacieData;
    const bank = redistributionState.banqueData;
    
    // Gymnase
    const flowGymProd = document.getElementById("flow-gym-prod");
    const flowGymConso = document.getElementById("flow-gym-conso");
    const flowGymSent = document.getElementById("flow-gym-sent");
    const flowGymBalance = document.getElementById("flow-gym-balance");
    
    if (flowGymProd) flowGymProd.textContent = `${(gym.production || 0).toFixed(0)} W`;
    if (flowGymConso) flowGymConso.textContent = `${(gym.consommation || 0).toFixed(0)} W`;
    if (flowGymSent) flowGymSent.textContent = `${(gym.sent || 0).toFixed(0)} W`;
    if (flowGymBalance) {
        const balance = (gym.bilan || 0) - (gym.sent || 0);
        flowGymBalance.textContent = `${balance >= 0 ? "+" : ""}${balance.toFixed(0)} W`;
        flowGymBalance.style.color = balance >= 0 ? "#22c55e" : "#ef4444";
    }
    
    // Pharmacie
    const flowPharmaProd = document.getElementById("flow-pharma-prod");
    const flowPharmaConso = document.getElementById("flow-pharma-conso");
    const flowPharmaReceived = document.getElementById("flow-pharma-received");
    const flowPharmaCoverage = document.getElementById("flow-pharma-coverage");
    
    if (flowPharmaProd) flowPharmaProd.textContent = `${(pharma.production || 0).toFixed(0)} W`;
    if (flowPharmaConso) flowPharmaConso.textContent = `${(pharma.consommation || 0).toFixed(0)} W`;
    if (flowPharmaReceived) flowPharmaReceived.textContent = `${(pharma.received || 0).toFixed(0)} W`;
    if (flowPharmaCoverage) {
        const coverage = pharma.needCovered || 0;
        flowPharmaCoverage.textContent = `${coverage.toFixed(1)}%`;
        flowPharmaCoverage.style.color = coverage >= 100 ? "#22c55e" : coverage >= 50 ? "#f59e0b" : "#ef4444";
    }
    
    // Banque
    const flowBankProd = document.getElementById("flow-bank-prod");
    const flowBankConso = document.getElementById("flow-bank-conso");
    const flowBankReceived = document.getElementById("flow-bank-received");
    const flowBankCoverage = document.getElementById("flow-bank-coverage");
    
    if (flowBankProd) flowBankProd.textContent = `${(bank.production || 0).toFixed(0)} W`;
    if (flowBankConso) flowBankConso.textContent = `${(bank.consommation || 0).toFixed(0)} W`;
    if (flowBankReceived) flowBankReceived.textContent = `${(bank.received || 0).toFixed(0)} W`;
    if (flowBankCoverage) {
        const coverage = bank.needCovered || 0;
        flowBankCoverage.textContent = `${coverage.toFixed(1)}%`;
        flowBankCoverage.style.color = coverage >= 100 ? "#22c55e" : coverage >= 50 ? "#f59e0b" : "#ef4444";
    }
}

// =====================================================
// MONITORING DES PRISES CONNECTÉES
// =====================================================

// État des prises avec historique
const plugsMonitoringState = {
    esp: { power: 0, history: [], lastUpdate: null },
    meross1: { power: 0, state: 'unknown', history: [], lastUpdate: null },
    meross2: { power: 0, state: 'unknown', history: [], lastUpdate: null },
    shelly0: { power: 0, state: 'off', energy: 0, history: [], lastUpdate: null },
    shelly1: { power: 0, state: 'off', energy: 0, history: [], lastUpdate: null },
    shelly2: { power: 0, state: 'off', energy: 0, history: [], lastUpdate: null },
    shelly3: { power: 0, state: 'off', energy: 0, history: [], lastUpdate: null }
};

// Charts pour chaque prise
const plugCharts = {};

/**
 * Génère les cartes HTML pour chaque prise
 */
// Variable globale pour le bâtiment sélectionné pour le monitoring des prises
let selectedBuildingForPlugs = 'pharmacie';

// Configuration des prises par bâtiment
const PLUGS_CONFIG = {
    pharmacie: [
        { id: 'esp', name: 'Prise ESP8266', type: 'esp', icon: '📡', description: 'Simulation potentiomètre', virtual: false },
        { id: 'meross1', name: 'Meross #1', type: 'meross', icon: '🔌', description: 'Smart Plug MSS315', virtual: false },
        { id: 'meross2', name: 'Meross #2', type: 'meross', icon: '🔌', description: 'Smart Plug MSS315', virtual: false },
        { id: 'shelly0', name: 'Shelly Switch 0', type: 'shelly', icon: '⚡', description: 'Pro 4PM - Canal 1', virtual: false },
        { id: 'shelly1', name: 'Shelly Switch 1', type: 'shelly', icon: '⚡', description: 'Pro 4PM - Canal 2', virtual: false },
        { id: 'shelly2', name: 'Shelly Switch 2', type: 'shelly', icon: '⚡', description: 'Pro 4PM - Canal 3', virtual: false },
        { id: 'shelly3', name: 'Shelly Switch 3', type: 'shelly', icon: '⚡', description: 'Pro 4PM - Canal 4', virtual: false }
    ],
    banque: [
        { id: 'banque-v1', name: 'Prise Virtuelle 1', type: 'virtual', icon: '💡', description: 'Éclairage bureau', virtual: true },
        { id: 'banque-v2', name: 'Prise Virtuelle 2', type: 'virtual', icon: '🖥️', description: 'Serveur informatique', virtual: true },
        { id: 'banque-v3', name: 'Prise Virtuelle 3', type: 'virtual', icon: '❄️', description: 'Climatisation', virtual: true },
        { id: 'banque-v4', name: 'Prise Virtuelle 4', type: 'virtual', icon: '🔒', description: 'Système sécurité', virtual: true },
        { id: 'banque-v5', name: 'Prise Virtuelle 5', type: 'virtual', icon: '☕', description: 'Machine à café', virtual: true }
    ],
    gymnase: [
        { id: 'gym-v1', name: 'Prise Virtuelle 1', type: 'virtual', icon: '💡', description: 'Éclairage terrain', virtual: true },
        { id: 'gym-v2', name: 'Prise Virtuelle 2', type: 'virtual', icon: '🎵', description: 'Système audio', virtual: true },
        { id: 'gym-v3', name: 'Prise Virtuelle 3', type: 'virtual', icon: '❄️', description: 'Ventilation', virtual: true },
        { id: 'gym-v4', name: 'Prise Virtuelle 4', type: 'virtual', icon: '🚿', description: 'Chauffe-eau vestiaires', virtual: true },
        { id: 'gym-v5', name: 'Prise Virtuelle 5', type: 'virtual', icon: '📺', description: 'Tableau d\'affichage', virtual: true }
    ]
};

// État des prises virtuelles (simulation)
const virtualPlugsState = {};

// Bâtiment sélectionné pour le pilotage intelligent
let selectedPilotBuilding = 'pharmacie';

/**
 * Génère la grille de prises à piloter
 */
function generatePilotPlugsGrid() {
    const container = document.getElementById("pilot-plugs-grid");
    if (!container) return;
    
    const plugsConfig = PLUGS_CONFIG[selectedPilotBuilding] || PLUGS_CONFIG.pharmacie;
    
    container.innerHTML = plugsConfig.map(plug => {
        // Initialiser l'état virtuel si nécessaire
        if (plug.virtual && !virtualPlugsState[plug.id]) {
            virtualPlugsState[plug.id] = {
                power: Math.floor(Math.random() * 300) + 50,
                state: Math.random() > 0.4 ? 'on' : 'off',
                energy: Math.floor(Math.random() * 1000)
            };
        }
        
        const isVirtual = plug.virtual;
        const state = isVirtual ? virtualPlugsState[plug.id] : { state: 'off', power: 0 };
        const isOn = state?.state === 'on';
        
        return `
            <div class="pilot-plug-card ${isVirtual ? 'virtual' : ''} ${isOn ? 'on' : ''}" data-plug-id="${plug.id}">
                <div class="pilot-plug-header">
                    <span class="pilot-plug-name">${plug.name}</span>
                    <span class="pilot-plug-icon">${plug.icon}</span>
                </div>
                <div class="pilot-plug-desc">${plug.description}</div>
                <div class="pilot-plug-power ${isOn ? '' : 'off'}" id="pilot-power-${plug.id}">
                    ${isOn ? Math.round(state.power) + ' W' : '0 W'}
                </div>
                <button class="pilot-plug-toggle ${isOn ? 'on' : 'off'}" 
                        id="pilot-toggle-${plug.id}"
                        onclick="togglePilotPlug('${plug.id}', ${isVirtual})"
                        ${autopilotState.mode === 'auto' ? 'disabled' : ''}>
                    ${isOn ? '🟢 ON' : '⚫ OFF'}
                </button>
            </div>
        `;
    }).join('');
    
    // Mettre à jour le compteur de prises gérées
    const managedCount = document.getElementById('auto-pilot-managed-count');
    if (managedCount) {
        managedCount.textContent = plugsConfig.length;
    }
    
    // Si ce n'est pas la Pharmacie, mettre à jour les données virtuelles
    if (selectedPilotBuilding !== 'pharmacie') {
        updatePilotVirtualPlugs();
    } else {
        // Charger les données réelles pour Pharmacie
        fetchRealPlugsForPilot();
    }
}

/**
 * Change le bâtiment sélectionné pour le pilotage
 */
function selectPilotBuilding(building) {
    selectedPilotBuilding = building;
    
    // Mettre à jour les boutons
    document.querySelectorAll('.pilot-building-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.building === building);
    });
    
    // Régénérer la grille
    generatePilotPlugsGrid();
    
    debugLog(`Bâtiment pilotage sélectionné: ${building}`);
}

/**
 * Met à jour les prises virtuelles dans le pilotage
 */
function updatePilotVirtualPlugs() {
    const plugsConfig = PLUGS_CONFIG[selectedPilotBuilding];
    if (!plugsConfig) return;
    
    plugsConfig.forEach(plug => {
        if (!plug.virtual) return;
        
        const state = virtualPlugsState[plug.id];
        if (!state) return;
        
        // Simuler variation de puissance
        if (state.state === 'on') {
            const variation = (Math.random() - 0.5) * 30;
            state.power = Math.max(20, Math.min(600, state.power + variation));
        } else {
            state.power = 0;
        }
        
        // Mettre à jour l'affichage
        const powerEl = document.getElementById(`pilot-power-${plug.id}`);
        const toggleEl = document.getElementById(`pilot-toggle-${plug.id}`);
        const cardEl = document.querySelector(`[data-plug-id="${plug.id}"].pilot-plug-card`);
        
        if (powerEl) {
            powerEl.textContent = state.state === 'on' ? `${Math.round(state.power)} W` : '0 W';
            powerEl.classList.toggle('off', state.state !== 'on');
        }
        if (toggleEl) {
            toggleEl.className = `pilot-plug-toggle ${state.state}`;
            toggleEl.textContent = state.state === 'on' ? '🟢 ON' : '⚫ OFF';
        }
        if (cardEl) {
            cardEl.classList.toggle('on', state.state === 'on');
        }
    });
}

/**
 * Récupère les données réelles des prises pour le pilotage (Pharmacie)
 */
async function fetchRealPlugsForPilot() {
    if (selectedPilotBuilding !== 'pharmacie') return;
    
    try {
        const plugsConfig = PLUGS_CONFIG.pharmacie;
        
        // Récupérer les données Shelly une seule fois
        let shellyData = null;
        try {
            const shellyRes = await fetch(`${API_BASE}/shelly/power`);
            if (shellyRes.ok) {
                shellyData = await shellyRes.json();
            }
        } catch (e) {
            console.warn("Erreur récup Shelly:", e);
        }
        
        for (const plug of plugsConfig) {
            let power = 0;
            let state = 'off';
            
            try {
                if (plug.type === 'meross') {
                    const uuid = plug.id === 'meross1' ? '2309263185806551081648e1e9dc997f' : '2309266010397351081648e1e9dc9c20';
                    const res = await fetch(`${API_BASE}/meross/plugs/${uuid}/power`);
                    if (res.ok) {
                        const data = await res.json();
                        power = data.power_watts || 0;
                        state = power > 1 ? 'on' : 'off';
                    }
                } else if (plug.type === 'shelly' && shellyData) {
                    const idx = parseInt(plug.id.replace('shelly', ''));
                    const switchData = shellyData.switches?.find(s => s.switch_id === idx);
                    if (switchData) {
                        power = switchData.power_watts || 0;
                        state = power > 0.5 ? 'on' : 'off';
                    }
                } else if (plug.type === 'esp') {
                    const res = await fetch(`${API_BASE}/esp/potentiometre`);
                    if (res.ok) {
                        const data = await res.json();
                        power = data.data?.scaled || 0;
                        state = power > 1 ? 'on' : 'off';
                    }
                }
            } catch (e) {
                console.warn(`Erreur récup prise ${plug.id}:`, e);
            }
            
            // Mettre à jour l'affichage
            const powerEl = document.getElementById(`pilot-power-${plug.id}`);
            const toggleEl = document.getElementById(`pilot-toggle-${plug.id}`);
            const cardEl = document.querySelector(`[data-plug-id="${plug.id}"].pilot-plug-card`);
            
            if (powerEl) {
                powerEl.textContent = `${Math.round(power)} W`;
                powerEl.classList.toggle('off', state !== 'on');
            }
            if (toggleEl) {
                toggleEl.className = `pilot-plug-toggle ${state}`;
                toggleEl.textContent = state === 'on' ? '🟢 ON' : '⚫ OFF';
            }
            if (cardEl) {
                cardEl.classList.toggle('on', state === 'on');
            }
        }
    } catch (error) {
        console.error("Erreur fetch prises réelles:", error);
    }
}

/**
 * Allume/éteint une prise (virtuelle ou réelle)
 */
async function togglePilotPlug(plugId, isVirtual) {
    if (autopilotState.mode === 'auto') {
        alert("Désactivez le mode AUTO pour contrôler manuellement les prises.");
        return;
    }
    
    const toggleBtn = document.getElementById(`pilot-toggle-${plugId}`);
    if (toggleBtn) toggleBtn.disabled = true;
    
    try {
        if (isVirtual) {
            // Prise virtuelle - simulation locale
            const state = virtualPlugsState[plugId];
            if (state) {
                state.state = state.state === 'on' ? 'off' : 'on';
                if (state.state === 'on') {
                    state.power = Math.floor(Math.random() * 300) + 50;
                }
                updatePilotVirtualPlugs();
                addAutopilotLogEntry(`${plugId}: ${state.state.toUpperCase()} (virtuel)`);
            }
        } else {
            // Prise réelle - API
            const plug = PLUGS_CONFIG.pharmacie.find(p => p.id === plugId);
            if (!plug) return;
            
            // Déterminer l'état actuel et le nouvel état
            const toggleEl = document.getElementById(`pilot-toggle-${plugId}`);
            const currentState = toggleEl?.classList.contains('on') ? 'on' : 'off';
            const newState = currentState === 'on' ? 'off' : 'on';
            
            // ⚡ Mise à jour IMMÉDIATE de l'UI (optimistic update)
            const cardEl = document.querySelector(`[data-plug-id="${plugId}"].pilot-plug-card`);
            if (toggleEl) {
                toggleEl.className = `pilot-plug-toggle ${newState}`;
                toggleEl.textContent = newState === 'on' ? '🟢 ON' : '⚫ OFF';
            }
            if (cardEl) {
                cardEl.classList.toggle('on', newState === 'on');
            }
            addAutopilotLogEntry(`${plug.name}: ${newState.toUpperCase()}`);
            
            // Appel API en arrière-plan (fire and forget avec gestion d'erreur)
            let apiPromise;
            if (plug.type === 'meross') {
                const uuid = plugId === 'meross1' ? '2309263185806551081648e1e9dc997f' : '2309266010397351081648e1e9dc9c20';
                apiPromise = fetch(`${API_BASE}/meross/plugs/${uuid}/${newState}`, { method: 'POST' });
            } else if (plug.type === 'shelly') {
                const idx = parseInt(plugId.replace('shelly', ''));
                apiPromise = fetch(`${API_BASE}/shelly/switches/${idx}/${newState}`, { method: 'POST' });
            } else if (plug.type === 'esp') {
                apiPromise = fetch(`${API_BASE}/esp/${newState}`, { method: 'POST' });
            }
            
            // Gérer la réponse API de façon asynchrone (sans bloquer l'UI)
            if (apiPromise) {
                apiPromise.then(res => {
                    if (!res.ok) {
                        // Rollback si échec
                        console.error(`Échec API ${plug.name}`);
                        if (toggleEl) {
                            toggleEl.className = `pilot-plug-toggle ${currentState}`;
                            toggleEl.textContent = currentState === 'on' ? '🟢 ON' : '⚫ OFF';
                        }
                        if (cardEl) {
                            cardEl.classList.toggle('on', currentState === 'on');
                        }
                        addAutopilotLogEntry(`Échec: ${plug.name}`, 'error');
                    }
                }).catch(err => {
                    console.error(`Erreur réseau ${plug.name}:`, err);
                    // Rollback
                    if (toggleEl) {
                        toggleEl.className = `pilot-plug-toggle ${currentState}`;
                        toggleEl.textContent = currentState === 'on' ? '🟢 ON' : '⚫ OFF';
                    }
                    if (cardEl) {
                        cardEl.classList.toggle('on', currentState === 'on');
                    }
                    addAutopilotLogEntry(`Erreur réseau: ${plug.name}`, 'error');
                });
            }
        }
    } catch (error) {
        console.error("Erreur toggle prise:", error);
        addAutopilotLogEntry(`Erreur: ${error.message}`, 'error');
    } finally {
        if (toggleBtn) toggleBtn.disabled = autopilotState.mode === 'auto';
    }
}

// Exposer les fonctions globalement
window.selectPilotBuilding = selectPilotBuilding;
window.togglePilotPlug = togglePilotPlug;

function generatePlugMonitoringCards() {
    const container = document.getElementById("plugs-monitoring-container");
    if (!container) return;
    
    const plugsConfig = PLUGS_CONFIG[selectedBuildingForPlugs] || PLUGS_CONFIG.pharmacie;
    
    container.innerHTML = plugsConfig.map(plug => `
        <article class="card plug-monitor-card ${plug.type}" data-plug-id="${plug.id}">
            <header>
                <h3>${plug.icon} ${plug.name} <small style="color:#9ca3af;font-weight:400">(${plug.description})</small></h3>
                <span class="plug-status-badge off" id="plug-status-${plug.id}">OFF</span>
            </header>
            <div class="plug-monitor-content">
                <div class="plug-chart-container">
                    <canvas id="chart-plug-${plug.id}"></canvas>
                </div>
                <div class="plug-stats">
                    <div class="plug-stat">
                        <span class="plug-stat-label">Puissance</span>
                        <span class="plug-stat-value power" id="plug-power-${plug.id}">0 W</span>
                    </div>
                    <div class="plug-stat">
                        <span class="plug-stat-label">État</span>
                        <span class="plug-stat-value" id="plug-state-${plug.id}">--</span>
                    </div>
                    <div class="plug-stat">
                        <span class="plug-stat-label">Énergie</span>
                        <span class="plug-stat-value energy" id="plug-energy-${plug.id}">0 Wh</span>
                    </div>
                    <div class="plug-stat">
                        <span class="plug-stat-label">Mise à jour</span>
                        <span class="plug-stat-value" id="plug-update-${plug.id}">--</span>
                    </div>
                </div>
            </div>
        </article>
    `).join('');
    
    // Initialiser les charts pour chaque prise
    plugsConfig.forEach(plug => {
        initPlugChart(plug.id, plug.type);
        
        // Initialiser l'état des prises virtuelles si nécessaire
        if (plug.virtual && !virtualPlugsState[plug.id]) {
            virtualPlugsState[plug.id] = {
                power: Math.floor(Math.random() * 500) + 50,
                state: Math.random() > 0.3 ? 'on' : 'off',
                energy: Math.floor(Math.random() * 1000),
                history: []
            };
        }
    });
    
    // Mettre à jour immédiatement les prises virtuelles
    if (selectedBuildingForPlugs !== 'pharmacie') {
        updateVirtualPlugsData();
    }
}

/**
 * Change le bâtiment sélectionné pour le monitoring des prises
 */
function selectBuildingForPlugs(building) {
    selectedBuildingForPlugs = building;
    
    // Nettoyer les charts existants
    Object.keys(plugCharts).forEach(key => {
        if (plugCharts[key]) {
            plugCharts[key].destroy();
            delete plugCharts[key];
        }
    });
    
    // Régénérer les cartes
    generatePlugMonitoringCards();
    
    // Mettre à jour les boutons de sélection
    document.querySelectorAll('.building-selector-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.building === building);
    });
    
    // Mettre à jour l'info du type de prises
    updatePlugsTypeInfo();
    
    debugLog(`Bâtiment sélectionné pour prises: ${building}`);
}

/**
 * Met à jour les données des prises virtuelles (simulation)
 */
function updateVirtualPlugsData() {
    const plugsConfig = PLUGS_CONFIG[selectedBuildingForPlugs];
    if (!plugsConfig) return;
    
    plugsConfig.forEach(plug => {
        if (!plug.virtual) return;
        
        // Initialiser si nécessaire
        if (!virtualPlugsState[plug.id]) {
            virtualPlugsState[plug.id] = {
                power: Math.floor(Math.random() * 500) + 50,
                state: Math.random() > 0.3 ? 'on' : 'off',
                energy: Math.floor(Math.random() * 1000),
                history: []
            };
        }
        
        const state = virtualPlugsState[plug.id];
        
        // Simuler une variation de puissance
        if (state.state === 'on') {
            const variation = (Math.random() - 0.5) * 50;
            state.power = Math.max(10, Math.min(800, state.power + variation));
            state.energy += state.power / 3600; // Wh par seconde
        } else {
            state.power = 0;
        }
        
        // Mettre à jour l'affichage
        updatePlugData(plug.id, {
            power: state.power,
            state: state.state,
            energy: state.energy
        });
    });
}

/**
 * Initialise un chart pour une prise
 */
function initPlugChart(plugId, plugType) {
    const ctx = document.getElementById(`chart-plug-${plugId}`);
    if (!ctx) return;
    
    // Couleurs selon le type de prise
    const colors = {
        esp: '#f59e0b',
        meross: '#22c55e',
        shelly: '#3b82f6',
        virtual: '#a855f7'  // Violet pour les prises virtuelles
    };
    const color = colors[plugType] || '#6b7280';
    
    plugCharts[plugId] = new Chart(ctx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: 'Puissance (W)',
                data: [],
                borderColor: color,
                backgroundColor: color + '20',
                fill: true,
                tension: 0.3,
                pointRadius: 2,
                pointHoverRadius: 5,
                borderWidth: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: {
                    left: 10,
                    right: 15,
                    top: 15,
                    bottom: 10
                }
            },
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    display: true,
                    ticks: { 
                        color: '#9ca3af', 
                        font: { size: 10 },
                        maxTicksLimit: 6
                    },
                    grid: { display: false }
                },
                y: {
                    beginAtZero: true,
                    ticks: { 
                        color: '#9ca3af', 
                        font: { size: 11 },
                        padding: 8
                    },
                    grid: { color: '#374151' }
                }
            },
            animation: { duration: 0 }
        }
    });
}

/**
 * Met à jour les données d'une prise
 */
function updatePlugData(plugId, data) {
    const state = plugsMonitoringState[plugId];
    if (!state) return;
    
    state.power = data.power || 0;
    state.state = data.state || 'unknown';
    state.energy = data.energy || 0;
    state.lastUpdate = new Date();
    
    // Ajouter à l'historique (garder 60 dernières valeurs)
    state.history.push({
        time: state.lastUpdate,
        power: state.power
    });
    if (state.history.length > 60) {
        state.history.shift();
    }
    
    // Mettre à jour l'affichage
    updatePlugDisplay(plugId);
}

/**
 * Met à jour l'affichage d'une prise
 */
function updatePlugDisplay(plugId) {
    const state = plugsMonitoringState[plugId];
    if (!state) return;
    
    // Badge de statut
    const statusBadge = document.getElementById(`plug-status-${plugId}`);
    if (statusBadge) {
        if (state.state === 'offline') {
            statusBadge.textContent = 'OFFLINE';
            statusBadge.className = 'plug-status-badge offline';
        } else {
            const isOn = state.state === 'on' || state.power > 0;
            statusBadge.textContent = isOn ? 'ON' : 'OFF';
            statusBadge.className = `plug-status-badge ${isOn ? 'on' : 'off'}`;
        }
    }
    
    // Valeurs
    const powerEl = document.getElementById(`plug-power-${plugId}`);
    const stateEl = document.getElementById(`plug-state-${plugId}`);
    const energyEl = document.getElementById(`plug-energy-${plugId}`);
    const updateEl = document.getElementById(`plug-update-${plugId}`);
    
    if (powerEl) {
        powerEl.textContent = state.state === 'offline' ? 'N/A' : `${state.power.toFixed(1)} W`;
    }
    if (stateEl) {
        if (state.state === 'offline') {
            stateEl.textContent = 'Déconnecté';
            stateEl.className = 'plug-stat-value state-offline';
        } else {
            stateEl.textContent = state.state === 'on' ? 'Actif' : state.state === 'off' ? 'Arrêté' : '--';
            stateEl.className = `plug-stat-value ${state.state === 'on' ? 'state-on' : 'state-off'}`;
        }
    }
    if (energyEl) {
        if (state.state === 'offline' || (plugId.startsWith('meross') && state.energy === 0)) {
            energyEl.textContent = 'N/A';
        } else {
            energyEl.textContent = `${state.energy.toFixed(1)} Wh`;
        }
    }
    if (updateEl && state.lastUpdate) {
        updateEl.textContent = state.lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    
    // Mettre à jour le chart
    const chart = plugCharts[plugId];
    if (chart && state.history.length > 0) {
        chart.data.labels = state.history.map((_, i) => i);
        chart.data.datasets[0].data = state.history.map(h => h.power);
        chart.update('none');
    }
}

/**
 * Récupère les données de toutes les prises depuis l'API
 */
async function fetchAllPlugsData() {
    // Si on n'est pas sur la Pharmacie, utiliser les prises virtuelles uniquement
    if (selectedBuildingForPlugs !== 'pharmacie') {
        updateVirtualPlugsData();
        return;
    }
    
    // Pour la Pharmacie uniquement : récupérer les vraies données des prises
    try {
        // 1. ESP8266 - Récupérer les vraies données du potentiomètre
        try {
            const espRes = await fetch(`${API_BASE}/esp/potentiometre`);
            if (espRes.ok) {
                const espData = await espRes.json();
                if (espData.status === 'ok' && espData.data) {
                    const power = espData.data.scaled || 0;
                    let totalEnergy = 0;
                    if (espData.data.history && espData.data.history.length > 0) {
                        totalEnergy = espData.data.history.reduce((acc, h) => acc + (h.scaled || 0), 0) / 3600;
                    }
                    updatePlugData('esp', {
                        power: power,
                        state: espState.powerStatus || (power > 0 ? 'on' : 'off'),
                        energy: totalEnergy
                    });
                }
            }
        } catch (espErr) {
            console.warn("Erreur ESP:", espErr);
        }
        
        // 2. Shelly Pro 4PM - Données réelles avec puissance et énergie
        try {
            const shellyRes = await fetch(`${API_BASE}/shelly/switches`);
            if (shellyRes.ok) {
                const shellyData = await shellyRes.json();
                if (shellyData.success && shellyData.switches) {
                    shellyData.switches.forEach((sw) => {
                        const plugId = `shelly${sw.switch_id}`;
                        updatePlugData(plugId, {
                            power: sw.power_watts || 0,
                            state: sw.state || (sw.output ? 'on' : 'off'),
                            energy: sw.energy?.total || 0
                        });
                    });
                }
            }
        } catch (shellyErr) {
            console.warn("Erreur Shelly:", shellyErr);
        }
        
        // 3. Meross - Récupérer les données de puissance réelles de chaque prise
        const merossUuids = {
            '2309263185806551081648e1e9dc997f': 'meross1',
            '2309266010397351081648e1e9dc9c20': 'meross2'
        };
        
        for (const [uuid, plugId] of Object.entries(merossUuids)) {
            try {
                const merossRes = await fetch(`${API_BASE}/meross/plugs/${uuid}/power`);
                if (merossRes.ok) {
                    const data = await merossRes.json();
                    if (data.success) {
                        updatePlugData(plugId, {
                            power: data.power_watts || 0,
                            state: data.power_watts > 0 ? 'on' : 'off',
                            energy: 0,
                            voltage: data.voltage_volts || 0,
                            current: data.current_amps || 0
                        });
                    }
                } else {
                    // Meross indisponible, afficher comme déconnecté
                    updatePlugData(plugId, {
                        power: 0,
                        state: 'offline',
                        energy: 0
                    });
                }
            } catch (merossErr) {
                // Meross déconnecté ou erreur
                updatePlugData(plugId, {
                    power: 0,
                    state: 'offline',
                    energy: 0
                });
            }
        }
    } catch (err) {
        console.warn("Erreur récupération données prises:", err);
    }
}

/**
 * Initialise le monitoring des prises
 */
function initPlugsMonitoring() {
    // Ajouter le sélecteur de bâtiment au conteneur parent
    addBuildingSelectorForPlugs();
    
    generatePlugMonitoringCards();
    
    // Récupérer les données initiales
    fetchAllPlugsData();
    
    // Rafraîchir toutes les 30 secondes
    setInterval(fetchAllPlugsData, 30000);
}

/**
 * Ajoute un sélecteur de bâtiment au-dessus des cartes de prises
 */
function addBuildingSelectorForPlugs() {
    const container = document.getElementById("plugs-monitoring-container");
    if (!container) return;
    
    // Vérifier si le sélecteur existe déjà
    if (document.getElementById('plugs-building-selector')) return;
    
    const selector = document.createElement('div');
    selector.id = 'plugs-building-selector';
    selector.className = 'building-selector';
    selector.innerHTML = `
        <span class="selector-label">Bâtiment :</span>
        <button class="building-selector-btn active" data-building="pharmacie" onclick="selectBuildingForPlugs('pharmacie')">
            💊 Pharmacie
        </button>
        <button class="building-selector-btn" data-building="banque" onclick="selectBuildingForPlugs('banque')">
            🏦 Banque
        </button>
        <button class="building-selector-btn" data-building="gymnase" onclick="selectBuildingForPlugs('gymnase')">
            🏋️ Gymnase
        </button>
        <span class="selector-info" id="plugs-type-info">
            📡 Prises réelles (ESP, Meross, Shelly)
        </span>
    `;
    
    container.parentNode.insertBefore(selector, container);
}

// Mettre à jour l'info de type de prises quand on change de bâtiment
function updatePlugsTypeInfo() {
    const infoEl = document.getElementById('plugs-type-info');
    if (infoEl) {
        if (selectedBuildingForPlugs === 'pharmacie') {
            infoEl.textContent = '📡 Prises réelles (ESP, Meross, Shelly)';
            infoEl.style.color = '#22c55e';
        } else {
            infoEl.textContent = '🔮 Prises virtuelles (simulation)';
            infoEl.style.color = '#a855f7';
        }
    }
}

// Appeler l'initialisation après le chargement de la page
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPlugsMonitoring);
} else {
    setTimeout(initPlugsMonitoring, 1000);
}

// Exposer les fonctions pour debug
window.saeApi = {
    fetchApiData,
    fetchSimulationData,
    checkApiHealth,
    fetchEspData,
    fetchEspHistory,
    fetch24hHistory,
    updateCharts24h,
    espState,
    API_BASE,
    SITE_TO_MAISON
};

debugLog("SAE Solaire API Integration loaded - API:", API_BASE);
debugLog("ESP8266 Integration enabled - Potentiomètre support active");
debugLog("Graphiques 24h activés - Données horaires depuis l'API");

// ============================================
// PILOTAGE AUTOMATIQUE DES PRISES
// ============================================

/**
 * État du pilotage automatique
 */
const autopilotState = {
    mode: 'manual',
    enabled: false,
    lastUpdate: null,
    production: 0,
    consumption: 0,
    balance: 0,
    activePlugs: 0,
    managedPlugs: 6,
    actionsCount: 0,
    actionLog: []
};

/**
 * Récupère le statut du pilotage automatique depuis l'API
 */
async function fetchAutopilotStatus() {
    try {
        const response = await fetch(`${API_BASE}/auto-pilot/status`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        
        // Mettre à jour l'état local
        autopilotState.mode = data.mode;
        autopilotState.enabled = data.mode === 'auto';
        autopilotState.lastUpdate = new Date().toISOString();
        
        if (data.energy_status) {
            autopilotState.production = data.energy_status.total_production || 0;
            autopilotState.consumption = data.energy_status.total_consumption || 0;
            autopilotState.balance = data.energy_status.balance || 0;
        }
        
        // Compter les prises actives
        const plugStates = data.plug_states || {};
        autopilotState.activePlugs = Object.values(plugStates).filter(p => p.is_on).length;
        autopilotState.managedPlugs = (data.managed_plugs || []).length || 6;
        
        // Actions récentes
        autopilotState.actionLog = data.recent_actions || [];
        autopilotState.actionsCount = autopilotState.actionLog.length;
        
        // Mettre à jour l'interface
        updateAutopilotUI();
        
        debugLog("Autopilot status fetched:", data);
        return data;
    } catch (error) {
        console.error("Erreur fetch autopilot status:", error);
        return null;
    }
}

/**
 * Change le mode du pilotage automatique
 */
async function toggleAutopilotMode(newMode) {
    try {
        const enabled = newMode === 'auto';
        const response = await fetch(`${API_BASE}/auto-pilot/toggle?enabled=${enabled}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        autopilotState.mode = data.mode;
        autopilotState.enabled = data.mode === 'auto';
        
        // Mettre à jour l'interface
        updateAutopilotUI();
        
        // Ajouter à l'historique
        addAutopilotLogEntry(`Mode changé: ${newMode.toUpperCase()}`);
        
        debugLog("Autopilot mode changed:", data);
        
        // Rafraîchir le statut après changement de mode
        setTimeout(() => fetchAutopilotStatus(), 1000);
        
        return data;
    } catch (error) {
        console.error("Erreur changement mode autopilot:", error);
        addAutopilotLogEntry(`Erreur: ${error.message}`, 'error');
        return null;
    }
}

/**
 * Met à jour l'interface utilisateur du pilotage automatique
 */
function updateAutopilotUI() {
    // Mettre à jour le switch de mode
    const modeSwitch = document.getElementById('auto-pilot-switch');
    const statusContainer = document.getElementById('auto-pilot-status');
    const isAuto = autopilotState.mode === 'auto';
    
    if (modeSwitch) {
        modeSwitch.setAttribute('aria-checked', isAuto.toString());
        modeSwitch.classList.toggle('active', isAuto);
    }
    
    if (statusContainer) {
        const statusDot = statusContainer.querySelector('.status-dot');
        const statusText = statusContainer.querySelector('.status-text');
        
        if (statusDot) {
            statusDot.classList.toggle('active', autopilotState.mode === 'auto');
        }
        if (statusText) {
            statusText.textContent = autopilotState.mode === 'auto' ? 'Mode automatique actif' : 'Mode manuel';
        }
    }
    
    // Désactiver/activer les boutons de contrôle des prises selon le mode
    document.querySelectorAll('.pilot-plug-toggle').forEach(btn => {
        btn.disabled = isAuto;
        if (isAuto) {
            btn.title = "Mode AUTO actif - contrôle manuel désactivé";
        } else {
            btn.title = "";
        }
    });
    
    // Mettre à jour les statistiques
    const lastCheckEl = document.getElementById('auto-pilot-last-check');
    const managedCountEl = document.getElementById('auto-pilot-managed-count');
    const actionsCountEl = document.getElementById('auto-pilot-actions-count');
    
    if (lastCheckEl && autopilotState.lastUpdate) {
        const time = new Date(autopilotState.lastUpdate).toLocaleTimeString('fr-FR');
        lastCheckEl.textContent = time;
    }
    
    if (managedCountEl) {
        managedCountEl.textContent = autopilotState.managedPlugs;
    }
    
    if (actionsCountEl) {
        actionsCountEl.textContent = autopilotState.actionsCount;
    }
    
    // Mettre à jour l'historique des actions
    updateAutopilotLog();
}

/**
 * Met à jour l'historique des actions du pilotage
 */
function updateAutopilotLog() {
    const logContainer = document.getElementById('auto-pilot-log');
    if (!logContainer) return;
    
    logContainer.innerHTML = '';
    
    if (autopilotState.actionLog.length === 0) {
        logContainer.innerHTML = `
            <div class="log-entry">
                <span class="log-time">--:--</span>
                <span>${autopilotState.mode === 'auto' ? 'Mode automatique actif - En attente d\'actions...' : 'En attente d\'activation du mode automatique...'}</span>
            </div>
        `;
        return;
    }
    
    // Afficher les 10 dernières actions
    const recentActions = autopilotState.actionLog.slice(-10).reverse();
    
    recentActions.forEach(action => {
        const entry = document.createElement('div');
        entry.className = `log-entry ${action.type || ''}`;
        
        let time = '--:--';
        if (action.timestamp) {
            time = new Date(action.timestamp).toLocaleTimeString('fr-FR');
        }
        
        const message = action.message || (typeof action === 'string' ? action : JSON.stringify(action));
        entry.innerHTML = `<span class="log-time">${time}</span><span>${message}</span>`;
        
        logContainer.appendChild(entry);
    });
}

/**
 * Ajoute une entrée au log local
 */
function addAutopilotLogEntry(message, type = 'info') {
    autopilotState.actionLog.push({
        timestamp: new Date().toISOString(),
        message: message,
        type: type
    });
    
    // Garder seulement les 50 dernières entrées
    if (autopilotState.actionLog.length > 50) {
        autopilotState.actionLog = autopilotState.actionLog.slice(-50);
    }
    
    autopilotState.actionsCount = autopilotState.actionLog.length;
    updateAutopilotLog();
    
    // Mettre à jour le compteur d'actions
    const actionsCountEl = document.getElementById('auto-pilot-actions-count');
    if (actionsCountEl) {
        actionsCountEl.textContent = autopilotState.actionsCount;
    }
}

/**
 * Initialise le pilotage automatique
 */
function initAutopilot() {
    // Event listener pour le switch de mode (clic)
    const modeSwitch = document.getElementById('auto-pilot-switch');
    if (modeSwitch) {
        modeSwitch.addEventListener('click', () => {
            const isCurrentlyAuto = modeSwitch.getAttribute('aria-checked') === 'true';
            const newMode = isCurrentlyAuto ? 'manual' : 'auto';
            toggleAutopilotMode(newMode);
        });
        
        // Support clavier (Enter et Espace)
        modeSwitch.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const isCurrentlyAuto = modeSwitch.getAttribute('aria-checked') === 'true';
                const newMode = isCurrentlyAuto ? 'manual' : 'auto';
                toggleAutopilotMode(newMode);
            }
        });
    }
    
    // Générer la grille de pilotage des prises
    generatePilotPlugsGrid();
    
    // Mettre à jour les prises virtuelles périodiquement
    setInterval(() => {
        if (selectedPilotBuilding !== 'pharmacie') {
            updatePilotVirtualPlugs();
        } else {
            fetchRealPlugsForPilot();
        }
    }, 30000);
    
    // Récupérer le statut initial
    fetchAutopilotStatus();
    
    // Mettre à jour périodiquement (toutes les 30 secondes)
    setInterval(() => {
        fetchAutopilotStatus();
    }, 30000);
    
    debugLog("Autopilot initialized with pilot plugs grid");
}

// Initialiser le pilotage automatique au chargement
document.addEventListener('DOMContentLoaded', () => {
    // Attendre un peu que le reste soit chargé
    setTimeout(initAutopilot, 2000);
});

// Exporter les fonctions pour le debugging
window.autopilot = {
    fetchStatus: fetchAutopilotStatus,
    toggleMode: toggleAutopilotMode,
    state: autopilotState
};

// Exposer les fonctions de sélection de bâtiment globalement
window.selectBuildingForPlugs = selectBuildingForPlugs;

debugLog("Pilotage automatique module loaded");
