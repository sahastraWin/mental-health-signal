<div align="center">

# Mental Health Signal

**See how a student's daily habits relate to a predicted mental health score.**

![Python](https://img.shields.io/badge/Python-3.12-1a2142?style=for-the-badge&logo=python&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-1.9-f7931e?style=for-the-badge&logo=scikitlearn&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![R2](https://img.shields.io/badge/Test_R²-0.88-3b49b0?style=for-the-badge)
![MAE](https://img.shields.io/badge/MAE-0.35_points-159a9c?style=for-the-badge)

<img src="docs/screenshot.png" alt="Mental Health Signal showing a 24-hour dial, a predicted score of 5.9 and the factors that drive it" width="900">

</div>

## Overview

Mental Health Signal predicts a student's mental health score, out of 10, from 12 details such as screen time, sleep, study, exercise and stress. It is an end-to-end regression project: data analysis, a scikit-learn pipeline, a validated API and an interactive web page.

The page draws the day as a 24-hour dial and updates the score as you move each slider. It also shows:

- **Where the score sits** among the 4,998 students in the dataset
- **What drives the model**, and how the score shifts when a single habit changes
- **When to be careful**, with a warning if an input is outside the range the model learned from

## Results

Trained on 70% of 4,998 student records and tested on the remaining 30%.

| Model | CV R² | Test R² | Train R² | MAE | RMSE |
|---|:---:|:---:|:---:|:---:|:---:|
| Linear Regression (baseline) | 0.718 | 0.740 | 0.724 | 0.536 | 0.676 |
| **Random Forest (deployed)** | **0.852** | **0.878** | **0.981** | **0.347** | **0.464** |
| Random Forest, tuned | 0.841 | 0.865 | 0.955 | 0.369 | 0.487 |

On unseen students, the deployed model explains about 88% of the variation and is off by 0.35 points on average. The model was chosen by 5-fold cross-validation on the training data only, so the test set had no say in it. The default forest won: the tuned version, with its depth limited to 15, scored slightly lower.

Screen time carries about **68%** of the model's feature importance, followed by sleep at **11%**.

## How it works

```mermaid
flowchart LR
    A[Daily habits] --> B[Pydantic<br/>validation]
    B --> C[Group<br/>countries]
    C --> D[Column<br/>Transformer]
    D --> E[Random Forest<br/>100 trees]
    E --> F[Score<br/>out of 10]
```

### Key decisions

| Decision | Why |
|---|---|
| **111 countries grouped into the top ones plus "Other"** | One-hot encoding them all would add over 100 mostly empty columns. |
| **Stress encoded in order** | Low, Medium, High and Very High have a natural ranking worth keeping. |
| **`log1p` on study hours** | It was the most skewed numeric feature, which matters for the linear baseline. |
| **Negative exercise hours clipped to 0** | It fixes impossible values without losing the rest of the row. |
| **Preprocessing and model saved together** | The API passes in raw values, so training and serving can't drift apart. |

## Quick start

Requires Python 3.12. Run these from the project folder.

```bash
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 2200
```

Then open `index.html` in your browser. The page expects the API on port 2200. To use another address, change `API_BASE` at the top of `script.js`.

## API

`POST /predict`. Interactive docs are at <http://127.0.0.1:2200/docs>.

```json
{
  "age": 21,
  "gender": "Female",
  "country": "India",
  "academic_level": "Undergraduate",
  "most_used_platform": "Instagram",
  "purpose_of_use": "Entertainment",
  "avg_daily_usage_hours": 5,
  "daily_unlocks": 171,
  "study_hours": 2.8,
  "physical_activity_hours": 1.7,
  "sleep_hours_per_night": 6.6,
  "stress_level": "High"
}
```

```json
{ "predicted_mental_health_score": 6.16 }
```

Invalid input, such as a negative age or an unknown platform, is rejected with a `422` response before it reaches the model.

## Project structure

```text
mental-health-signal/
├── ML_Project.ipynb              # EDA, cleaning, modelling, evaluation
├── main.py                       # FastAPI service
├── Mental_Health_Model.pkl       # Full preprocessing + model pipeline
├── index.html, style.css, script.js
└── Student Social Media And Mental Health Impact.csv
```

## Limitations

- The model finds **patterns, not causes**. It can't show that less screen time improves mental health.
- The students are 18 to 24 years old, so predictions outside that range are rough guesses.
- The forest fits its training data much more closely than new data (R² 0.98 against 0.88), a sign of some overfitting.

> This is a learning project, not a clinical tool, and it can't diagnose anyone. If things feel heavy, talk to someone you trust or a counselling service.

## Author

Built by **Sahastrajeet Hardaha**.
