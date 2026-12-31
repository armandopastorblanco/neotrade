# Roadmap

- [x] Connexion (e-mail, Google, Lovable) et réinitialisation du mot de passe
- [x] Tableau de bord, Opportunités, Watchlist, Journal, Calculateur, Réglages
- [x] Nom NeoTrade, logo et icône
- [x] Police Outfit
- [x] Sélecteur de langue français / anglais / espagnol, y compris les exemples d'opportunités
- [x] Tests des calculs et vérification dans le navigateur
- [x] Inscriptions fermées : un seul compte pour le moment
- [x] Mobile : logo dans l'en-tête et menu burger (pages, réglages, langue)
- [x] Fond anthracite en gris moyen, sans teinte bleutée
- [x] Logo fourni intégré et doré du logo sur les boutons d’action

## Moteur d'opportunités bourse

- [x] Univers de 60 actions, seuils et type de signal en base
- [x] Univers modifiable depuis la Watchlist
- [x] Scan du mardi au samedi à 7h (Paris), par lots de 8 par minute, prêt après publication
- [x] Clé Twelve Data enregistrée et testée sur les US
- [x] Les 6 règles de signal : filtre d'indice, tendance, repli, cassure, stop/objectif, résultats proches
- [x] Devise et bouton « Calculer ma taille » sur les opportunités
- [x] Seuils du scan dans les Réglages
- [x] Remplacer le logo par la nouvelle version fournie

## Analyse fondamentale notée

- [x] Table des rapports, grille de seuils et poids en base
- [x] Lecture Finnhub, note de 1 à 5 par critère, critère non noté si donnée absente ou hors secteur
- [x] Commentaires et synthèse rédigés par l'IA, sans toucher aux notes, réutilisés 90 jours
- [x] Bouton « + » (Opportunités, Watchlist) avec recherche de titre, bouton sur chaque carte
- [x] Fiche : note globale, lignes par critère, date des données, ajout à la watchlist
- [x] Seuils et poids modifiables dans les Réglages
- [x] Clé Finnhub enregistrée et testée sur Apple
- [x] Grille de notation du propriétaire : 5 critères, demi-étoile, « Données insuffisantes » sous 3 critères

## Activation restante

- [ ] Publication : active le scan de 7h à 7h05, du mardi au samedi, les e-mails et les notifications du téléphone à l'heure choisie. La notification reste à essayer sur le téléphone du propriétaire.
- [ ] Crypto : l'interrupteur est enregistré, mais aucun scan crypto n'existe ; attend des règles du propriétaire.
- [ ] Couverture européenne : la formule Twelve Data actuelle refuse les cours européens, donc pas de signal en Europe ; attend la licence du propriétaire. L'analyse fondamentale, elle, passe par ESEF et Yahoo.

## Centre de contrôle des recommandations

- [x] Réglages par personne avec version, historique de chaque modification, version notée sur chaque opportunité
- [x] Règles : marchés, types d'actifs, secteurs, capitalisation, types de signaux, note minimale
- [x] Scan et analyse lisant les réglages de chaque personne
- [x] Page en sections repliables, trois profils, réinitialisation
- [x] Aperçu sur 30 jours avant l'enregistrement
- [x] Alertes : plafond par jour, heure d'envoi, application, e-mail
- [x] Notification du téléphone (NeoTrade installée sur l'écran d'accueil)
- [x] Limites de positions et d'exposition par secteur dans les alertes et le calculateur

## Rapports annuels européens (ESEF)

- [x] LEI des actions européennes, trouvé dans l'API de filings.xbrl.org
- [x] Lecture des 4 derniers rapports annuels et calcul des critères, « non noté » si un poste est absent ou ambigu
- [x] Yahoo quand aucun rapport n'existe (toutes les actions allemandes)
- [x] Fiche : source, année, lien vers le rapport, avertissement au-delà de 15 mois, conservée 90 jours
- [x] Transmettre l'e-mail de connexion du propriétaire comme contact à filings.xbrl.org, et à lui seul
- [ ] Première lecture des 20 sociétés : le site coupe souvent la connexion ; le scan la reprend chaque jour après publication

## Portefeuille Revolut (Google Sheet, lecture seule)

- [x] Synthèse du Journal : gain réalisé, gain latent et ratio gains / pertes réalisés, tests et vérification.

- [x] Journal : ventes et positions du Sheet en lecture seule, statistiques cohérentes et vérification avec le compte du propriétaire.

- [x] Lecture du Sheet, types de mouvements, contrôles, doublons, rapport d'import
- [x] Calculs : positions, plus-values, espèces, valeur en EUR, point hebdomadaire
- [x] Écran « À associer » pour les tickers en EUR
- [x] Page Portefeuille : en-tête, courbe, positions, répartitions, Historique, Dividendes, Analyse IA
- [x] Liens : capital, limites, badge « Déjà en portefeuille »
- [x] Synchronisation du lundi à 7h et bouton

- [x] Associer les 10 positions européennes ouvertes ; un titre dont le cours ne correspond pas aux échanges est refusé (cas Renault)
- [ ] Associer les tickers européens déjà clôturés, dans l’onglet Import : utile seulement pour la courbe passée ; attend les choix du propriétaire.
- [ ] Publier la nouvelle version pour activer la synchronisation du lundi entre 7h et 7h05 (Paris).

## Historique des analyses et carte de recommandation

- [x] Analyses conservées, onglet Historique, « Actualiser »
- [x] Watchlist : note, date, flèche, « Analyser », tri et filtre
- [x] Carte sous l'analyse : signal, aucun signal, cours indisponibles, copie du jour
- [x] Titres hors univers, « Ajouter au scan quotidien », « M'alerter si un signal apparaît »
- [ ] Publier : les alertes demandées et les titres hors univers sont suivis par le scan du matin après publication

## Graphiques techniques

- [x] Onglet « Niveaux » : clôtures, volume, MM50, MM200, niveaux du signal et de la position, périodes, attribution
- [x] Onglet « Analyse technique » : widget TradingView, symbole modifiable dans l'univers, bouton « Ouvrir dans TradingView »
- [x] Bouton « Graphique » : opportunités, Portefeuille, Watchlist, fiche ; plein écran sur mobile
- [x] Stop suiveur : plus haute clôture depuis l'achat - 3 x ATR 14, multiple réglable dans Réglages, section Ventes
- [x] Stop manuel sur une position du Portefeuille, prioritaire quand il est plus haut
- [x] Objectif d'une position : saisi à la main dans le Portefeuille, repris de l'opportunité suivie par défaut, sinon « Définir un objectif » et aucune ligne

## Tickets d'ordre

- [x] Ticket : règle de quantité, montant, risque, avertissements, copie
- [x] Bouton « Préparer l'ordre » : opportunités d'achat et lignes du Portefeuille
- [x] Page « Ordres » et nombre de tickets en attente sur le Tableau de bord
- [x] Confirmation par la synchronisation, exécution partielle, choix du mouvement, question après 14 jours
- [x] Stop, objectif, opportunité suivie et Journal mis à jour à la confirmation

## Cartes de vente

- [x] Six signaux sur les titres détenus : stop touché, objectif atteint, tendance cassée, valorisation tendue, position trop lourde, fondamentaux dégradés
- [x] Activation et seuils dans Réglages, section Ventes
- [x] Une seule carte par titre, classée « Protection » ou « Prise de bénéfices »
- [x] Vérification chaque matin avec le scan et à chaque synchronisation du portefeuille
- [x] « Préparer l'ordre » sur la carte, fermée quand la vente est confirmée
- [ ] Publier : la vérification du matin, les alertes de vente et la confirmation du lundi démarrent après publication
- [ ] Notes manquantes : 13 des 16 positions n'ont pas d'analyse fondamentale, donc pas de signal « valorisation » ni « fondamentaux » ; attend que le propriétaire les analyse

## Analyse technique IA du Portefeuille

- [x] Bouton par position et panneau Synthèse / Indicateurs / Historique
- [x] Calculs purs : RSI 14, moyennes, performances, niveaux, volatilité, volume et verdict
- [x] Lecture des mêmes cours que le scan, sans écrire de nouveaux cours
- [x] Rédaction IA en français, anglais ou espagnol, sans modifier les chiffres
- [x] Seuils RSI et extension dans Réglages → Ventes, historique privé et relance
- [x] Actions vers les ordres et préremplissage du stop conseillé

## Portefeuille ouvert à d'autres utilisateurs

- [x] Source de chaque mouvement (csv, sheet, manuel) et lien du Sheet par utilisateur, lien existant migré
- [x] Formats : export Revolut inchangé, modèle NeoTrade, association de colonnes et de types mémorisée
- [x] Aperçu avant import : lignes, erreurs, positions, mouvements manuels remplacés, questions en cas de doute
- [x] Dépôt d'un fichier CSV, connexion et remplacement du Google Sheet
- [x] Modèle CSV, modèle Google Sheet (adresse en réglage administrateur), guide en 3 étapes
- [x] Saisie manuelle : ajout, modification, suppression, contrôles
- [x] « Saisir l'exécution » sur un ticket passé chez Revolut
- [x] Historique des mouvements avec la source et son filtre
- [x] « Supprimer mon portefeuille »
- [x] Synchronisation du lundi pour chaque utilisateur avec un Sheet
- [x] Tests : modèle NeoTrade, association de colonnes, anti-doublon
- [x] Inscriptions ouvertes à tous, une fois l'import multi-utilisateur vérifié
- [ ] Publier : la synchronisation du lundi par utilisateur et les inscriptions ne s'appliquent au site qu'après publication
- [ ] Adresse du modèle Google Sheet dans Réglages → Administration ; attend que le propriétaire crée son modèle

## Présélection quotidienne et cours à jour

- [x] Vérifier et enregistrer l’accès Massive : cours groupés, historique ancien, références et divisions.
- [x] Historique partagé, reprise des 300 séances US, références et divisions ; présélection US/Europe indépendante.
- [x] Liste européenne administrable avec vérification préalable, règle pure et budgets de lectures, intégration au scan.
- [x] Watchlist, badge et réglages de présélection dans les trois langues.
- [x] Actualisation indépendante des cours, synchronisations et dates/échecs visibles, clôtures de vente inchangées.
- [x] Tests des règles, plafonds et reprise ; essai réel de 16 cours, Sheet et cartes de vente inchangés.
- [ ] Première exécution complète et validation de la durée : attend le prochain enregistrement des workflows, puis leur lancement. Pas de remplissage des 300 séances effectué pendant cette modification.
- [ ] Publication : reprise horaire (24 fois/jour), présélection des dernières séances du mardi au samedi entre 3h et 3h05 Paris, avant le scan de 7h. Les 400 entreprises restent en attente de vérification.
- EODHD Bulk non utilisé : aucune clé EODHD présente ; la source européenne reste celle du scan.
