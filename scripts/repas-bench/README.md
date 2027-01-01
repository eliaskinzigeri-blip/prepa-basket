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

## Mesures finales au 01/01/2027 (consigne v1, 30 repas de test)

| Version | Erreur moyenne | Marge 95 % | Sans les 3 repas de plus de 2 000 kcal |
|---|---|---|---|
| Calorie Lens recadré + vaisselle | 369 kcal, 44 % | 31 à 53 % | 32 % |
| Qwen + vaisselle | 407 kcal, 48 % | 34 à 60 % | 35 % |
| Qwen seul | 424 kcal, 50 % | 37 à 60 % | 38 % |
| Calorie Lens seul | 708 kcal, 84 % | 79 à 87 % | 80 % |

Écarts non significatifs entre les trois premiers. Avec le vrai poids : Qwen 21 %, Calorie Lens 40 %.
Donc Qwen se trompe surtout sur les quantités, Calorie Lens surtout sur les aliments.
Temps : Qwen environ 1,9 s (réseau compris côté Groq), Calorie Lens 1,5 s sur le processeur du banc (pas mesuré sur iPhone).
Le poids par la surface est réglé sur les 135 repas de `reglage`. Consigne v2 : 8 repas de `reglage` mesurés
(`qwen-mini-v2.jsonl`), mais un seul en v1 (quota épuisé) : pas encore de comparaison possible.
