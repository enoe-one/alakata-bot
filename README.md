# alakata-bot

the goatestque mincfraft bot

> **Status: in development.** Features, commands, and Minecraft-version compatibility may change. Use it on a server where you have permission to run bots, and test it before relying on it.

## English

Alakata is a Mineflayer-based Minecraft bot with survival, combat, patrol, player-protection, mining, and a live web control panel.

### Requirements

- Node.js **22 or newer**
- A Minecraft server the bot is allowed to join
- Network access from the machine running the bot to that server

### Installation and startup

```bash
git clone https://github.com/enoe-one/alakata-bot.git
cd alakata-bot
npm install
```

Configure the server connection before starting the bot. You can set environment variables or edit `config.js`. The main connection settings are:

| Variable | Purpose | Default |
| --- | --- | --- |
| `MC_HOST` | Minecraft server address (without the port) | `srv1.serv-mc.fr` |
| `MC_PORT` | Minecraft server port | `25537` |
| `MC_USERNAME` | Bot's in-game username | `Alakata` |
| `MC_AUTH` | Mineflayer authentication mode | `offline` |
| `MC_VERSION` | Minecraft protocol version, or `auto` | `26.1.2` |
| `AUTHME` | Set to `true` to enable AuthMe login/register | `false` |
| `AUTHME_PASSWORD` | AuthMe password; change the example/default before use | — |

Then start the bot:

```bash
npm start
```

The bot attempts to connect on startup and reconnects automatically by default. You can change the connection, authentication, and behavior settings in `config.js` or with supported environment variables. Check the server's rules and ensure the configured Minecraft version and authentication mode are appropriate.

### Web control panel

When running locally, open **http://localhost:3000**. The panel provides live bot status, nearby entities, inventory, logs, a map/3D view, settings, and controls for connection and bot actions.

The panel listens on `127.0.0.1` by default, so it is only available on the local machine. If you expose it on a network or deploy it to a host, set a strong `PANEL_PASSWORD`. The panel refuses to start on a non-local address without a password. For hosted deployments, configure `PORT` as required by the host; persistent storage can be configured with `DATA_DIR`.

### In-game commands

Commands use the `!` prefix and are accepted only from usernames in `godList` in `config.js`. Replies are sent as whispers by default. Use `!aide` in-game for the command list.

| Command | What it does |
| --- | --- |
| `!aide` | Shows the available commands. |
| `!status` | Shows health, hunger, position, target, and patrol status. |
| `!inventaire` | Lists the bot's inventory. |
| `!listes` | Displays the god, safe, and kill lists. |
| `!goto <x> <y> <z>` | Moves to the specified coordinates. |
| `!suis <player>` | Follows a visible player. |
| `!viens` | Moves to the command issuer, if visible. |
| `!mine <block> [quantity]` | Mines a nearby block type, up to the requested quantity. |
| `!patrouille <passif\|actif\|agressif> <x y z>...` | Starts a waypoint patrol. Provide one or more coordinate triplets. |
| `!stoppatrouille` | Stops the patrol. |
| `!protege <player> <start\|stop>` | Starts or stops protecting a player. |
| `!safe <player>` / `!unsafe <player>` | Adds or removes a player from the allies list. |
| `!tuer <player>` / `!pardon <player>` | Adds or removes a player from the kill list. |
| `!stop` | Stops combat, patrol, protection, and mining activities. |
| `!msg <text>` | Sends a chat message as the bot. |

Use combat-related features responsibly and only where permitted by the server owner and server rules.

### Modules

- `modules/connection.js` — creates and monitors the Mineflayer connection, handles reconnection, and initializes bot features.
- `modules/commands.js` — parses authorized in-game commands and commands sent from the web panel.
- `modules/combat.js` — target tracking, combat behavior, and kill-list hunting.
- `modules/survival.js` — food, fire/lava and fall responses, suffocation handling, and routine equipment checks.
- `modules/gear.js` — chooses and equips armor, weapons, tools, food, and totems.
- `modules/mining.js` — finds and mines requested block types using pathfinding.
- `modules/patrol.js` — follows waypoint routes in passive, active, or aggressive mode.
- `modules/protect.js` — follows a selected player and can intervene against nearby threats.
- `modules/lists.js` — manages trusted (`god`/`safe`) players and the kill list; safe and kill lists are saved to disk.
- `modules/settings.js` — validates and saves panel-editable settings.
- `modules/serverinfo.js` — checks a server's status, version, player count, and latency from the panel.
- `modules/log.js` — central logging and runtime statistics.
- `modules/util.js` — shared helper functions.
- `web/server.js` and `web/` — web control panel, live status, map/3D view, and texture endpoints.

### Persistence and configuration

By default, mutable data is stored in the `data/` directory, including lists and panel settings. Set `DATA_DIR` to use another directory (for example, a persistent volume on a hosting provider). `config.js` documents additional options for reconnect behavior, combat, survival, protection, the web panel, and textures.

---

## Français

Alakata est un bot Minecraft basé sur Mineflayer. Il propose des fonctions de survie, de combat, de patrouille, de protection de joueur, de minage et un panneau de contrôle web en temps réel.

> **État du projet : en développement.** Les fonctionnalités, commandes et versions de Minecraft compatibles peuvent évoluer. Utilisez le bot uniquement sur un serveur où vous êtes autorisé à le faire, et testez-le avant de vous y fier.

### Prérequis

- Node.js **22 ou plus récent**
- Un serveur Minecraft autorisant la connexion du bot
- Un accès réseau entre la machine qui exécute le bot et le serveur

### Installation et lancement

```bash
git clone https://github.com/enoe-one/alakata-bot.git
cd alakata-bot
npm install
```

Configurez la connexion au serveur avant de lancer le bot. Vous pouvez définir des variables d'environnement ou modifier `config.js`. Les principaux paramètres de connexion sont :

| Variable | Utilité | Valeur par défaut |
| --- | --- | --- |
| `MC_HOST` | Adresse du serveur Minecraft (sans le port) | `srv1.serv-mc.fr` |
| `MC_PORT` | Port du serveur Minecraft | `25537` |
| `MC_USERNAME` | Pseudo du bot en jeu | `Alakata` |
| `MC_AUTH` | Mode d'authentification Mineflayer | `offline` |
| `MC_VERSION` | Version du protocole Minecraft ou `auto` | `26.1.2` |
| `AUTHME` | Mettre `true` pour activer la connexion/inscription AuthMe | `false` |
| `AUTHME_PASSWORD` | Mot de passe AuthMe ; modifiez la valeur d'exemple avant utilisation | — |

Lancez ensuite le bot :

```bash
npm start
```

Le bot tente de se connecter au démarrage et la reconnexion automatique est activée par défaut. Vous pouvez modifier les paramètres de connexion, d'authentification et de comportement dans `config.js` ou via les variables d'environnement prises en charge. Vérifiez les règles du serveur, ainsi que la version Minecraft et le mode d'authentification configurés.

### Panneau de contrôle web

En local, ouvrez **http://localhost:3000**. Le panneau affiche l'état du bot, les entités proches, l'inventaire, les journaux, une carte/vue 3D, les réglages et des commandes de contrôle.

Par défaut, le panneau écoute sur `127.0.0.1` et n'est donc accessible que depuis la machine qui exécute le bot. Si vous l'exposez sur un réseau ou l'hébergez en ligne, définissez un mot de passe fort avec `PANEL_PASSWORD`. Le panneau refuse de démarrer sur une adresse non locale sans mot de passe. Pour un hébergement, configurez `PORT` selon les exigences du fournisseur ; vous pouvez définir `DATA_DIR` pour utiliser un stockage persistant.

### Commandes en jeu

Les commandes utilisent le préfixe `!` et ne sont acceptées que pour les pseudos présents dans `godList` de `config.js`. Par défaut, les réponses sont envoyées en message privé. Utilisez `!aide` en jeu pour afficher les commandes.

| Commande | Fonction |
| --- | --- |
| `!aide` | Affiche les commandes disponibles. |
| `!status` | Affiche les points de vie, la faim, la position, la cible et l'état de la patrouille. |
| `!inventaire` | Affiche l'inventaire du bot. |
| `!listes` | Affiche les listes god, safe et kill. |
| `!goto <x> <y> <z>` | Déplace le bot aux coordonnées indiquées. |
| `!suis <joueur>` | Suit un joueur visible. |
| `!viens` | Rejoint l'auteur de la commande s'il est visible. |
| `!mine <bloc> [quantité]` | Mine un type de bloc proche, jusqu'à la quantité demandée. |
| `!patrouille <passif\|actif\|agressif> <x y z>...` | Lance une patrouille avec des points de passage. Indiquez un ou plusieurs triplets de coordonnées. |
| `!stoppatrouille` | Arrête la patrouille. |
| `!protege <joueur> <start\|stop>` | Commence ou arrête la protection d'un joueur. |
| `!safe <joueur>` / `!unsafe <joueur>` | Ajoute ou retire un joueur de la liste des alliés. |
| `!tuer <joueur>` / `!pardon <joueur>` | Ajoute ou retire un joueur de la liste des cibles. |
| `!stop` | Arrête le combat, la patrouille, la protection et le minage. |
| `!msg <texte>` | Envoie un message dans le chat avec le bot. |

Utilisez les fonctions de combat de manière responsable et uniquement si le propriétaire du serveur et son règlement l'autorisent.

### Modules

- `modules/connection.js` — crée et surveille la connexion Mineflayer, gère les reconnexions et initialise les fonctionnalités du bot.
- `modules/commands.js` — interprète les commandes en jeu autorisées et celles envoyées depuis le panneau web.
- `modules/combat.js` — suit les cibles, gère le comportement de combat et surveille la liste kill.
- `modules/survival.js` — gère la nourriture, le feu/la lave, les chutes, l'étouffement et les vérifications d'équipement.
- `modules/gear.js` — choisit et équipe armures, armes, outils, nourriture et totems.
- `modules/mining.js` — cherche et mine les types de blocs demandés avec le pathfinding.
- `modules/patrol.js` — suit un parcours de points de passage en mode passif, actif ou agressif.
- `modules/protect.js` — suit un joueur choisi et peut intervenir face aux menaces proches.
- `modules/lists.js` — gère les joueurs de confiance (`god`/`safe`) et la liste kill ; les listes safe et kill sont sauvegardées.
- `modules/settings.js` — valide et sauvegarde les réglages modifiables depuis le panneau.
- `modules/serverinfo.js` — vérifie depuis le panneau l'état d'un serveur, sa version, le nombre de joueurs et sa latence.
- `modules/log.js` — centralise les journaux et les statistiques d'exécution.
- `modules/util.js` — regroupe des fonctions utilitaires partagées.
- `web/server.js` et `web/` — panneau de contrôle web, état en temps réel, carte/vue 3D et gestion des textures.

### Configuration et sauvegardes

Par défaut, les données modifiables sont stockées dans le dossier `data/`, notamment les listes et les réglages du panneau. Définissez `DATA_DIR` pour utiliser un autre emplacement (par exemple un volume persistant chez un hébergeur). `config.js` documente les autres options liées aux reconnexions, au combat, à la survie, à la protection, au panneau web et aux textures.
