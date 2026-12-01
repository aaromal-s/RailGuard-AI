# Model Card: Railway Track Defect Severity & Predictive Maintenance Models (`demo-v1.0.0`)

## 1. Intended Use & Scope
Academic decision-support models for:
1. **Track Severity Classification** (`Normal`, `Low`, `Moderate`, `High`) on 100 m track-geometry inspection segments.
2. **30-Day Longitudinal-Level Forecasting** (`longitudinal_level_abs_max_mm` at $t + 30$ days, window 23–37 days) assuming no intervening geometry-changing repair.
3. **Corridor-Level Median Time-Series Forecasting** (monthly panel median across `CORR-01` comparable segments).

Human-in-the-loop rule: all model grades and priority rankings are decision-support recommendations; severity confirmation/override and work-order execution remain with authorized Inspectors and Maintenance Planners.

## 2. Syllabus Coverage (Units I–VI)
- **Unit I — Data Exploration & Point-in-Time Features** (`ml/training/eda.py`, `ml/features/builder.py`):
  - Class distribution, missingness rates, IQR outlier counts, repeat-visit intervals, and feature correlations.
  - `ColumnTransformer` with median imputation + `StandardScaler` on numeric channels and most-frequent + `OneHotEncoder` on `measurement_basis` and `track_type`.
  - Point-in-time lagged features (`prev_longitudinal_mm`, `recent_longitudinal_change_mm`, `observation_gap_days`, `days_since_last_maintenance`) gated strictly by `available_at <= prediction_time` and `maintenance_history_coverage`.
- **Unit II — Classification Baselines & Core Models** (`ml/training/train.py`):
  - Compares `MajorityBaseline`, documented `RuleBaseline`, class-weighted `LogisticRegression`, and class-weighted `DecisionTreeClassifier` on accuracy, macro F1, High recall, confusion matrix, and OvR ROC-AUC.
- **Unit III — Ensembles, Tuning & XAI** (`ml/training/train.py`, `ml/scoring/explainer.py`):
  - `BaggingClassifier` (decision trees) tuned via `RandomizedSearchCV` on expanding forward-chaining date folds.
  - Global held-out permutation importance at the original input feature level.
  - Local SHAP explanations computed per scored inspection using a reproducible training background sample, mapping encoded columns back to user-facing measurements and labeling the output space (`probability` vs `log_odds_margin`).
- **Unit IV — Regression (30-Day Horizon)**:
  - Compares `LastMeasurementBaseline`, tuned `Ridge`, and tuned `RandomForestRegressor` across `412` eligible repeat pairs (`334` train/val, `55` test) with known maintenance coverage and zero intervening geometry repairs.
- **Unit V — Time-Series Regression**:
  - Aggregates at most one comparable `EN_13848_D1_25M_CHORD` reading per segment per month (`18` observed months, `99.31%` mean panel coverage).
  - Rolling-origin backtest comparing `TrailingMovingAverage(3)` vs `statsmodels` `ARIMA`. SARIMA is explicitly skipped when fewer than 24 consecutive seasonal months exist.
- **Unit VI — Pipelines, Evaluation & Deployment**:
  - End-to-end `scikit-learn` `Pipeline` serialization (`artifacts/<version_tag>/`) with manifest, library versions, learning curve, validation curve, and fixed-capacity ($K=6$) priority queue replay.

## 3. Observed Evaluation Summary (`demo-v1.0.0`)
Data provenance: `synthetic_academic_demo` (`457` inspections, `372` train/val, `85` held-out final test).

### Classification (Test Support = 85)
| Model | Val Macro F1 | Test Accuracy | Test Macro F1 | High Recall | High Underpredicted | OvR ROC-AUC |
|---|---:|---:|---:|---:|---:|---:|
| `MajorityBaseline` | 0.0927 | 0.2235 | 0.0913 | 0.0000 | 54 | 0.5000 |
| `RuleBaseline` | 0.9954 | 1.0000 | 1.0000 | 1.0000 | 0 | N/A |
| `LogisticRegression` | 0.7493 | 0.9176 | 0.8533 | 0.9444 | 3 | 0.5034 |
| `DecisionTree` | 0.7794 | 0.9882 | 0.9655 | 1.0000 | 0 | 0.6398 |
| **`BaggingClassifier` (Selected)** | **0.8070** | **0.9882** | **0.9655** | **1.0000** | **0** | **0.6399** |

### 30-Day Regression (55 Held-Out Test Pairs)
- `LastMeasurementBaseline`: Val MAE `2.4255 mm`, Test MAE `1.6562 mm`, Test RMSE `1.9967 mm`
- **`RidgeRegression` (Selected on Val MAE)**: Val MAE `2.1576 mm`, Test MAE `3.2423 mm`, Test RMSE `3.8272 mm`
- `RandomForestRegressor`: Val MAE `2.5836 mm`, Test MAE `5.2175 mm`, Test RMSE `9.4363 mm`

### Corridor Monthly Median Backtest (6 Rolling Origins)
- `TrailingMovingAverage(3)`: MAE `1.5311 mm`, RMSE `1.8921 mm`
- **`ARIMA(1,1,0)` (Selected)**: MAE `0.9058 mm`, RMSE `1.0045 mm`

## 4. Known Limitations
1. **Synthetic Demo Provenance**: Seeded labels are derived from a documented threshold rule with minor operational noise; real field deployments must retrain on verified field labels and independent corridor holdouts.
2. **Test-Split Degradation Regime**: When held-out test cycles include nonlinear acceleration in high-deviation segments, `RidgeRegression` (selected on validation MAE) exhibits higher test MAE (`3.2423 mm`) than `LastMeasurementBaseline` (`1.6562 mm`), documented transparently in the Model Performance view.
3. **No Intervening Repair Assumption**: Individual segment forecasts assume no unrecorded tamping/resurfacing between `observed_at` and `forecast_target_date`. Any recorded `geometry_changed=true` event flags existing forecasts as `stale_repair`.
