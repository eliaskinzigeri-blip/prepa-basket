# Banc d'essai du scan de repas

Compare Qwen (Groq) et Calorie Lens, avec et sans « Ma vaisselle ». Rien ici n'est utilisé par l'app.

- Photos : NutritionVerse-Real (CC BY-NC-SA 4.0), à télécharger dans `nv/`. Usage personnel de test seulement :
  jamais dans le dépôt, jamais dans l'app, jamais pour l'entraînement. Diamètre d'assiette estimé : 27,5 cm.
- Modèle : `shalev396/calorie-lens` (révision f0d34a6) dans `modele/`.
- Ordre : `cl.py`, `lot.py`, `geom.py`, `verif.py`, `qwen.ts`, `ana.py`.
- `lot.json` : 30 repas de `test` (jamais pour régler ni entraîner) et 135 de `reglage`.
- `qwen.ts` passe par la fonction temporaire `banc-repas` (clé dans le fichier `jeton`, jamais commité).
- Limites Groq gratuites pour Qwen : 8 000 jetons/min, 200 000 jetons/jour, 100 demandes/jour ; environ 4 100 jetons par scan.
- `meal-v1.ts` : première consigne, celle des mesures de `qwen-test.jsonl`.

## Mesures au 31/12 (consigne v1, Qwen incomplet : 16 petits repas sur 30)

| Version | Erreur sur ces 16 repas | Marge 95 % |
|---|---|---|
| Qwen seul | 39 % (139 kcal) | 24 à 63 % |
| Qwen + vaisselle | 51 % (180 kcal) | 31 à 80 % |
| Calorie Lens seul | 77 % (270 kcal) | 71 à 82 % |
| Calorie Lens recadré sur l'assiette + vaisselle | 34 % (120 kcal) | 25 à 44 % |

Sur les 30 repas : Calorie Lens seul 84 %, + vaisselle 44 % (photo entière), avec le vrai poids 40 %.
