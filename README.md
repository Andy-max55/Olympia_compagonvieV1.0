# OLYMPIA — Compagnon de Vie & Assistant Vocal IA

![CI](https://github.com/Andy-max55/Olympia_compagonvieV1.0/actions/workflows/ci.yml/badge.svg)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)
![License](https://img.shields.io/badge/License-MIT-green)

**Problème métier résolu :** Les utilisateurs quotidiens jonglent entre rappels, tâches et recherche d'informations sur des outils fragmentés. **OLYMPIA** centralise l'assistance personnelle dans une interface web réactive couplée à un backend Python modulaire intégrant le traitement audio et l'IA.

---

## Architecture Technique

```mermaid
flowchart LR
    Front["Frontend React (frontend-react)"] -->|HTTP / Audio| API["Backend Python (FastAPI)"]
    API -->|Endpoints Audio| Audio["Module Audio (audio.py)"]
    API -->|Logique Métier| Core["Services & IA"]
```

## Stack Technique

- **Backend :** Python 3.11, FastAPI, Uvicorn, endpoints audio dédiés
- **Frontend :** React + Vite (`frontend-react`)
- **Qualité & CI/CD :** GitHub Actions (`ruff`, `pytest`, `vite build`)

## Installation & Lancement (3 commandes)

```bash
# 1. Cloner et configurer l'environnement
git clone https://github.com/Andy-max55/Olympia_compagonvieV1.0.git && cd Olympia_compagonvieV1.0 && cp backend/.env.example backend/.env

# 2. Lancer le backend Python
python -m venv venv && venv/Scripts/activate && pip install -r requirements.txt && uvicorn backend.app.main:app --reload

# 3. Lancer le frontend React
cd frontend-react && npm ci && npm run dev
```

## Choix techniques, Sécurité & Limites

- **Sécurité (OWASP) :** Isolation des clés API dans `.env` (exclu via `.gitignore`), séparation claire entre les routes publiques et les endpoints de traitement audio.
- **Gestion des erreurs :** Gestion des exceptions au niveau des endpoints FastAPI pour éviter l'exposition de stack traces en production.
- **Limites connues :** La suite de tests unitaires `pytest` est en cours d'enrichissement pour couvrir les nouveaux endpoints audio.

## Captures d'écran & Démo

- **Démo live :** *À venir*
- **Aperçu :** `<!-- Ajouter ici un GIF ou screenshot de l'interface -->`
