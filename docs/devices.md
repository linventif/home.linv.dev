# Appareils connectés

Un admin enregistre l'appareil dans **Réglages → Appareils** (nom, type, actions possibles avec données JSON
facultatives) : le hub génère une clé `dev_…` affichée une seule fois, avec des exemples curl et ESP32.
L'appareil appelle ensuite régulièrement (10 à 30 s) :

```text
POST /api/device/report              Authorization: Bearer dev_…   {"state": {"poolTemp": 24.5}}
  → {"ok": true, "state_received": true, "commands": [{"id": "…", "action": "pump_on", "payload": {"forceState": "ON"}}]}
POST /api/device/commands/{id}/ack   {"ok": true, "result": "pompe allumée"}
```

Les objets JSON plats sont aussi acceptés, par exemple
`{"device":"shower-pump","event":"high_water","pump_on":true,"uptime_s":120}`. Envoie
`Content-Type: application/json` ; le contenu JSON reste traité si cet en-tête manque. Un corps vide
est un simple battement de cœur (`state_received: false`) ; un JSON malformé est refusé avec HTTP 400.
Le contenu des rapports se consulte dans **Maison connectée → Rapports reçus** ou **Réglages → Appareils**.
Les appels HTTP, y compris les rapports réussis, apparaissent dans **Réglages → Avancé → Requêtes**.

Sans nouvelles depuis 3 minutes, l'appareil apparaît hors ligne ; une action non récupérée en 10 minutes
expire. L'historique d'état est gardé 30 jours.

Dans **Réglages → Appareils → Modifier → Alertes automatiques**, une règle associe un événement reçu
(`event`) à un titre et un message. Le modèle **Risque débordement douche** écoute `high_water` :
`{"event":"high_water","pump_on":true}` ou `{"state":{"event":"high_water"}}`.
Le hub crée une alerte rouge en haut de l'accueil, conserve l'incident dans Maison connectée et envoie
un push prioritaire à tous les comptes actifs abonnés aux alertes IoT, y compris sans accès aux commandes
domotiques. La nouvelle préférence **Alertes des appareils connectés** est activée par défaut.
Les rapports répétés mettent à jour le même incident sans renvoyer le push. **Marquer comme réglée**
ne commande pas la pompe ; un nouveau déclenchement après résolution crée une nouvelle alerte.
`pump_on` ou `pump_off` seuls ne prouvent pas que le risque d'eau haute est réglé.
