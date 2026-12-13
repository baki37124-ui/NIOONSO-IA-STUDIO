# NIONSO IA Studio — Himara Group

Plateforme d'intelligence artificielle universelle : tout créer, tout produire, tout réunir.

## Lancer en local

1. `npm install` (ou `bun install`)
2. Copier `.env.example` en `.env.local` et renseigner `GEMINI_API_KEY`
3. `npm run dev`

## Générer l'APK Android (GitHub Actions)

1. Hébergez le serveur (`npm start`) sur une adresse HTTPS publique.
2. Dans le dépôt GitHub : **Settings → Secrets and variables → Actions → Variables → New repository variable**
   - Nom : `SERVER_URL`
   - Valeur : l'adresse HTTPS de votre serveur (ex. `https://nionso.mondomaine.com`)
3. Onglet **Actions → Construire l'APK Android → Run workflow**.
4. À la fin, ouvrez l'exécution et téléchargez l'artefact **NIONSO-IA-Studio-apk**.

L'APK est une version de test (debug) qui ouvre l'application hébergée à `SERVER_URL`.

## Sécurité

Ne publiez jamais de clés ou numéros de paiement : ils restent dans les variables d'environnement du serveur (voir `.env.example`).
