import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "";

test.describe("RailGuard AI end-to-end verification", () => {
  test("Login -> Overview -> CSV & Image Inspections -> Track Segments -> AI Predictions -> Priority Queue -> Work Order -> Analytics -> Settings", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByText("RailGuard AI").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Intelligent Railway Track Monitoring/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "00_railguard_login.png"), fullPage: true });
    }

    // 1. Inspector login & Overview (Control Room: Visual Cockpit, Playback, TSR/CTRI, Quick WO Modal, Brief PDF, Drawer)
    await page.getByRole("button", { name: /Inspector/i }).click();
    await expect(page.getByRole("heading", { name: /Corridor Operations Overview/i })).toBeVisible();
    await expect(page.getByText(/Synchronized TRV Sensor Traces/i)).toBeVisible();
    await expect(page.getByText(/Composite Track Risk \(CTRI\)/i)).toBeVisible();
    await page.getByRole("button", { name: /Play Run/i }).click();
    await expect(page.getByRole("button", { name: /Pause Run/i })).toBeVisible();
    await page.getByRole("button", { name: /Pause Run/i }).click();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_railguard_overview_1440.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /Geospatial Map/i }).click();
    await expect(page.getByText(/Corridor Geospatial Cluster View/i)).toBeVisible();
    await expect(page.getByText(/True GeoJSON/i)).toBeVisible();
    await page.getByRole("button", { name: "Track UP" }).click();
    await page.getByRole("button", { name: "Both Tracks" }).click();
    await page.getByRole("button", { name: "1.5×" }).first().click();
    await page.getByRole("button", { name: "1×", exact: true }).first().click();
    await page.getByRole("button", { name: /CREATE SCHEDULE \/ WORK ORDER/i }).click();
    await expect(page.getByRole("dialog", { name: /Quick Work Order Dispatch/i })).toBeVisible();
    await page.getByLabel("Close dispatch modal").click();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "09_railguard_cockpit_map.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /Dataset TQI Twin/i }).click();
    await expect(page.getByText(/Corridor Chainage Track Quality Index/i)).toBeVisible();
    await expect(page.getByText(/RailGuard Track Quality Index/i)).toBeVisible();
    await expect(page.getByText(/Tamping Reset ROI/i)).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "10_railguard_cockpit_tqi.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /Track Camera & Exceptions/i }).click();
    await page.getByRole("button", { name: /Shift Brief \/ PDF/i }).click();
    await expect(page.getByRole("dialog", { name: /Corridor Shift Handover PDF Brief/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "11_railguard_shift_brief.png") });
    }
    await page.getByLabel("Close brief modal").click();
    await page.getByRole("button", { name: /TRV 4-Channel Trace/i }).click();
    await expect(page.getByRole("heading", { name: /TRV Multi-Channel Geometry Strip Chart/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07_railguard_trv_waveform.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /Tolerance Bands/i }).click();
    await page.getByRole("button", { name: /Health & Trends/i }).click();
    await expect(page.getByRole("heading", { name: /Fleet Health Evolution/i })).toBeVisible();
    await page.getByRole("button", { name: /Dispatch & Sensors/i }).click();
    await expect(page.getByRole("heading", { name: /Maintenance Gang & Repair Dispatch Schedule/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /TRV Sensor Telemetry & Model Pipeline Matrix/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "08_railguard_dispatch_sensors.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /Live Operations/i }).click();
    await page.keyboard.press("Control+k");
    await expect(page.getByText(/Quick Commands/i)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.locator('button[title*="CORR-01-UP-0300"]').first().click();
    await expect(page.getByLabel("Segment quick telemetry drawer")).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06_railguard_overview_drawer.png") });
    }
    await page.getByLabel("Close segment drawer").click();

    // 2. Inspections: CSV invalid preview + Image Inspection tab (real trained model) + clean CSV commit
    await page.getByRole("link", { name: "Inspections", exact: true }).click();
    await page.getByRole("button", { name: /Image Inspection/i }).click();
    await expect(page.getByText(/Trained Vision Model \(vision-v1\.0\.0\)/i)).toBeVisible();
    await page.locator("button:has(img)").first().click();
    await page.getByRole("button", { name: /Run Detection/i }).click();
    await expect(page.getByText(/HistGradientBoostingClassifier \(vision-v1\.0\.0\)/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "1.75×" }).click();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05_railguard_vision_detection.png"), fullPage: true });
    }
    await page.getByRole("button", { name: /CSV Inspection/i }).click();

    await page.locator('input[type="file"]').setInputFiles(path.resolve("../data/sample/invalid_rows.csv"));
    await page.getByRole("button", { name: /Upload & Stage Preview/i }).click();
    await expect(page.getByText(/Validation Errors, Warnings & Duplicates/i)).toBeVisible();
    await expect(page.getByText(/CORR-99-UNKNOWN/i).first()).toBeVisible();

    const runTag = Date.now();
    const tmpCsv = path.join(os.tmpdir(), `clean_rg_${runTag}.csv`);
    fs.writeFileSync(
      tmpCsv,
      [
        "source_system,source_record_id,segment_code,inspected_at,measurement_basis,gauge_deviation_mm,longitudinal_level_abs_max_mm,alignment_deviation_mm,cross_level_mm,twist_mm,twist_base_m,segment_length_m,quality_flag,source_label",
        `TRV-CAR-02,RG-${runTag}-001,CORR-01-UP-0300,2026-12-01T09:00:00Z,EN_13848_D1_25M_CHORD,4.8,11.4,7.2,4.9,4.6,3.0,100.0,OK,`,
        `TRV-CAR-02,RG-${runTag}-002,CORR-01-DOWN-0200,2026-12-01T09:00:00Z,EN_13848_D1_25M_CHORD,9.6,17.8,12.6,8.4,7.9,3.0,100.0,OK,`,
      ].join("\n"),
      "utf-8"
    );
    await page.getByRole("link", { name: "All Imports" }).click();
    await page.locator('input[type="file"]').setInputFiles(tmpCsv);
    await page.getByRole("button", { name: /Upload & Stage Preview/i }).click();
    await page.getByRole("button", { name: /Commit 2 Accepted Row/i }).click();
    await expect(page.getByText(/Scoring queue complete/i)).toBeVisible({ timeout: 30_000 });
    fs.unlinkSync(tmpCsv);

    // 3. Track Segments & Segment Detail
    await page.getByRole("link", { name: "Track Segments", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Track Network & Segments/i })).toBeVisible();
    await page.getByRole("link", { name: "CORR-01-UP-0300" }).click();
    await expect(page.getByText(/Local SHAP Drivers/i)).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_railguard_segment_detail.png"), fullPage: true });
    }
    const corrInput = page.getByPlaceholder(/explain why you are overriding/i);
    if (await corrInput.isVisible()) {
      await corrInput.fill("RailGuard E2E verification check");
    }
    await page.getByRole("button", { name: /Confirm Grade|Submit Correction/i }).click();
    await expect(page.getByText(/Severity review recorded/i)).toBeVisible();

    // 4. AI Predictions Workbench
    await page.getByRole("link", { name: "AI Predictions", exact: true }).click();
    await expect(page.getByRole("heading", { name: /AI Predictions & Explainability Workbench/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03_railguard_ai_predictions.png"), fullPage: true });
    }

    // 5. Analytics & Reports
    await page.getByRole("link", { name: "Analytics & Reports", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Model Performance & Analytics Reports/i })).toBeVisible();

    // 6. Mobile 390px viewport check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /Open navigation/i }).click();
    await expect(page.getByRole("link", { name: "Priority Queue", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Priority Queue", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Maintenance Priority Queue/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /CORR-01-/i }).first()).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04_railguard_mobile_390.png"), fullPage: true });
    }

    // 6b. Possession & Tamping Simulator check
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("link", { name: "Tamping Simulator", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Possession & Tamping Simulator/i })).toBeVisible();
    await page.getByRole("button", { name: /Recover Line Speed/i }).click();

    // 7. Planner creates & closes Work Order
    await page.getByRole("button", { name: /Sign out/i }).click();
    await page.getByRole("button", { name: /Planner/i }).click();
    await page.getByRole("link", { name: "Priority Queue", exact: true }).click();
    await page.getByRole("button", { name: /Create Work Order/i }).first().click();
    await expect(page.getByRole("heading", { name: /Work Order #/i })).toBeVisible();
    await page.getByRole("button", { name: /Mark In Progress/i }).click();
    await expect(page.getByText(/In Progress/i).first()).toBeVisible();
    await page.getByPlaceholder(/Describe work performed/i).fill("Mechanized tamping completed in RailGuard E2E");
    await page.getByRole("button", { name: /Close Work Order/i }).click();
    await expect(page.getByText(/Geometry Changed — Pre-Repair Forecast Stale/i)).toBeVisible();

    // 8. Admin Settings page
    await page.getByRole("button", { name: /Sign out/i }).click();
    await page.getByRole("button", { name: /Administrator/i }).click();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: /System Administration & Settings/i })).toBeVisible();
    await expect(page.getByText(/demo-v1\.0\.0/i).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
