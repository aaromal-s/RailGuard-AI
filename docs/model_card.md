# Model Card: RailGuard AI Severity, Forecasting & Vision Models (`demo-v1.0.0` & `vision-v1.0.0`)

## 1. Intended Use & Scope
Decision-support models for:
1. **Track Severity Classification (`demo-v1.0.0`)**: `Normal`, `Low`, `Moderate`, `High` across 100 m track-geometry inspection segments.
2. **30-Day Longitudinal-Level Forecasting (`demo-v1.0.0`)**: `longitudinal_level_abs_max_mm` at $t + 30$ days (window 23–37 days) assuming no intervening geometry-changing repair.
3. **Corridor-Level Median Time-Series Forecasting (`demo-v1.0.0`)**: monthly panel median across `CORR-01` comparable segments.
4. **Rail Surface & Fastening Visual Defect Classification (`vision-v1.0.0`)**: Multi-class patch defect classifier trained on YOLOv8 railway track imagery across 10 defect categories (`Broken Rail / Weld Fracture` through `Head Check / Longitudinal Groove`).

Human-in-the-loop rule: all model grades, TSR speed advisories, CTRI scores, and priority rankings are decision-support recommendations; severity verification/override and work-order execution remain with authorized Inspectors and Maintenance Planners.

## 2. Syllabus Coverage (Units I–VI)
- **Unit I — Data Exploration & Point-in-Time Features** (`ml/training/eda.py`, `ml/features/builder.py`):
  - Class distribution, missingness rates, IQR outlier counts, repeat-visit intervals, and feature correlations.
  - `ColumnTransformer` with median imputation + `StandardScaler` on numeric channels and most-frequent + `OneHotEncoder` on `measurement_basis` and `track_type`.
  - Point-in-time lagged features (`prev_longitudinal_mm`, `recent_longitudinal_change_mm`, `observation_gap_days`, `days_since_last_maintenance`) gated strictly by `available_at <= prediction_time` and `maintenance_history_coverage`.
- **Unit II — Classification Baselines & Core Models** (`ml/training/train.py`):
  - Compares `MajorityBaseline`, documented `RuleBaseline`, class-weighted `LogisticRegression`, and class-weighted `DecisionTreeClassifier` on accuracy, macro F1, High recall, confusion matrix, and OvR ROC-AUC.
- **Unit III — Ensembles, Tuning & XAI** (`ml/training/train.py`, `ml/scoring/explainer.py`, `ml/vision/train_vision.py`):
  - `BaggingClassifier` (decision trees) tuned via `RandomizedSearchCV` on expanding forward-chaining date folds (`demo-v1.0.0`).
  - `HistGradientBoostingClassifier` selected over `RandomForestClassifier` and `ExtraTreesClassifier` on patch-level color, gradient/Sobel edge, texture histogram, and spatial geometry features (`vision-v1.0.0`).
  - Global held-out permutation importance at the original input feature level and local SHAP explanations mapping encoded columns back to user-facing measurements (`probability` vs `log_odds_margin`).
- **Unit IV — Regression (30-Day Horizon)**:
  - Compares `LastMeasurementBaseline`, tuned `Ridge`, and tuned `RandomForestRegressor` across `412` eligible repeat pairs (`334` train/val, `55` test) with known maintenance coverage and zero intervening geometry repairs.
- **Unit V — Time-Series Regression**:
  - Aggregates at most one comparable `EN_13848_D1_25M_CHORD` reading per segment per month (`18` observed months, `99.31%` mean panel coverage).
  - Rolling-origin backtest comparing `TrailingMovingAverage(3)` vs `statsmodels` `ARIMA`. SARIMA is skipped when fewer than 24 consecutive seasonal months exist.
- **Unit VI — Pipelines, Evaluation & Deployment**:
  - End-to-end `scikit-learn` `Pipeline` serialization (`artifacts/<version_tag>/`) with manifest, library versions, learning curve, validation curve, and fixed-capacity ($K=6$) priority queue replay.

## 3. Observed Evaluation Summary — Tabular & Time-Series (`demo-v1.0.0`)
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

## 4. Observed Evaluation Summary — Computer Vision (`vision-v1.0.0`)
Dataset root: `dataset/Multi-class defects in railway tracks/rail defects detection.yolov8/rail defects detection.v18i.yolov8` (`3,860` train patches, `2,837` validation patches, `1,492` held-out test patches across classes `1..9`; class `0` `Broken Rail / Weld Fracture` present in train only).

### Model Selection (Validation Split)
| Candidate Classifier | Val Accuracy | Val Macro F1 |
|---|---:|---:|
| `RandomForestClassifier` | 0.7363 | 0.7134 |
| `ExtraTreesClassifier` | 0.7363 | 0.6337 |
| **`HistGradientBoostingClassifier` (Selected)** | **0.7557** | **0.7502** |

### Held-Out Test Results (`vision-v1.0.0`, 1,492 Test Patches)
- **Test Accuracy**: `0.7761` (`77.61%`)
- **Test Macro F1**: `0.7390`
- **Critical Severity Recall**: `0.8885` (`88.85%`)
- Strongest classes: `Rail Head Flaking / Gauge Spalling` (F1 `0.9175`, support `298`), `Rail Head Squat / Shelling` (F1 `0.8834`, support `268`), `Head Check / Longitudinal Groove` (F1 `0.8627`, support `183`).

## 5. Operational Decision-Support Indices (`trackEngineering.ts`)
- **Track Quality Index (`TQI`, 1.2–9.9)**: Calibrated ride quality indicator inversely derived from longitudinal level deviation (`10 - longMm * 0.24`).
- **Temporary Speed Restriction (`TSR`) Advisory**: EN 13848-5 operational speed recommendation (`110/130 km/h Normal`, `80 km/h` Warning >10 mm, `60 km/h` or `40 km/h` Emergency when `High` or longitudinal >20 mm / twist >= 8 mm).
- **Composite Track Risk Index (`CTRI`, 0–100)**: Fuses geometry severity & classifier probability (`0–65 pts`) with linked Vision AI condition (`0–35 pts`).

## 6. Known Limitations
1. **Synthetic Tabular Provenance**: Seeded tabular labels follow a documented threshold rule with minor operational noise; production deployments require retraining on field corridor history.
2. **Test-Split Degradation Regime**: When held-out test cycles include nonlinear acceleration in high-deviation segments, `RidgeRegression` exhibits higher test MAE (`3.2423 mm`) than `LastMeasurementBaseline` (`1.6562 mm`).
3. **Vision Test Support for Class 0**: Class `0` (`Broken Rail / Weld Fracture`) has instances in `train` only in the provided YOLOv8 split, so test metrics (`0.7761` acc) span classes `1..9`.
4. **No Intervening Repair Assumption**: Segment forecasts assume no unrecorded tamping/resurfacing between `observed_at` and `forecast_target_date`; any `geometry_changed=true` event marks prior forecasts `stale_repair`.
