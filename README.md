# NeoTrade

Crée une application web de suivi de trading, responsive et pensée mobile d'abord, en français, thème sombre.

Pages :
1. Tableau de bord : résumé du portefeuille, opportunités du jour, alertes récentes.
2. Opportunités : liste de cartes avec deux onglets (Bourse long terme / Crypto). Chaque carte affiche : actif, sens, thèse en 2 lignes, prix d'entrée, stop, objectif, ratio gain/risque, horizon, statut (nouvelle, suivie, ignorée).
3. Watchlist : ajout et suppression d'actifs, avec type (action, ETF, crypto).
4. Journal : saisie des trades (entrée, sortie, taille, raison, émotion) et statistiques (taux de réussite, gain moyen, perte moyenne, drawdown).
5. Calculateur de risque : capital, % de risque par trade, prix d'entrée, stop -> taille de position.

Utilise Supabase pour l'authentification et les tables : opportunities, watchlist, trades, settings. Remplis les opportunités avec des données fictives pour l'instant. Navigation par barre d'onglets en bas sur mobile.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6bab110d-90de-420d-ac76-6b4779ea668c).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
