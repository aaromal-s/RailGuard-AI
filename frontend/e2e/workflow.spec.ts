import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "";

test.describe("End-to-end railway track inspection to work-order closure", () => {
  test("Inspector upload -> score -> verify, Planner queue -> work order -> close, Admin, desktop and mobile", async ({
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
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "00_landing_signin.png"), fullPage: true });
    }

    // 1. Inspector sign in
    await page.getByRole("button", { name: /Inspector/i }).click();
    await expect(page.getByRole("heading", { name: /Corridor Operations Overview/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_overview_desktop_1440.png"), fullPage: true });
    }

    // 2. Upload invalid CSV first to check error preview
    await page.getByRole("link", { name: "Inspections", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles(path.resolve("../data/sample/invalid_rows.csv"));
    await page.getByRole("button", { name: /Upload & Stage Preview/i }).click();
    await expect(page.getByText(/Validation Errors, Warnings & Duplicates/i)).toBeVisible();
    await expect(page.getByText(/CORR-99-UNKNOWN/i).first()).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_import_validation_errors.png"), fullPage: true });
    }

    // 3. Upload clean CSV (unique IDs per test run so worker scoring always executes), commit, wait for worker
    const runTag = Date.now();
    const tmpCsv = path.join(os.tmpdir(), `clean_e2e_${runTag}.csv`);
    fs.writeFileSync(
      tmpCsv,
      [
        "source_system,source_record_id,segment_code,inspected_at,measurement_basis,gauge_deviation_mm,longitudinal_level_abs_max_mm,alignment_deviation_mm,cross_level_mm,twist_mm,twist_base_m,segment_length_m,quality_flag,source_label",
        `TRV-CAR-02,E2E-${runTag}-001,CORR-01-UP-0300,2026-12-01T09:00:00Z,EN_13848_D1_25M_CHORD,4.8,11.4,7.2,4.9,4.6,3.0,100.0,OK,`,
        `TRV-CAR-02,E2E-${runTag}-002,CORR-01-DOWN-0200,2026-12-01T09:00:00Z,EN_13848_D1_25M_CHORD,9.6,17.8,12.6,8.4,7.9,3.0,100.0,OK,`,
      ].join("\n"),
      "utf-8"
    );
    await page.getByRole("link", { name: "All Imports" }).click();
    await page.locator('input[type="file"]').setInputFiles(tmpCsv);
    await page.getByRole("button", { name: /Upload & Stage Preview/i }).click();
    await page.getByRole("button", { name: /Commit 2 Accepted Row/i }).click();
    await expect(page.getByText(/Scoring queue complete/i)).toBeVisible({ timeout: 30_000 });
    fs.unlinkSync(tmpCsv);

    // 4. Open Track Network & Segment Detail, verify SHAP & confirm/correct grade
    await page.getByRole("link", { name: "Track Network" }).click();
    await expect(page.getByRole("heading", { name: /Track Network/i })).toBeVisible();
    await page.getByRole("link", { name: "CORR-01-UP-0300" }).click();
    await expect(page.getByText(/Local SHAP Drivers/i)).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03_segment_detail_shap.png"), fullPage: true });
    }
    const corrInput = page.getByPlaceholder(/explain why you are overriding/i);
    if (await corrInput.isVisible()) {
      await corrInput.fill("Browser E2E verification escalation check");
    }
    await page.getByRole("button", { name: /Confirm Grade|Submit Correction/i }).click();
    await expect(page.getByText(/Severity review recorded/i)).toBeVisible();

    // 5. Analytics pages: Corridor Trends & Model Metrics
    await page.getByRole("link", { name: "Corridor Trends" }).click();
    await expect(page.getByRole("heading", { name: /Corridor Trend/i })).toBeVisible();
    await page.getByRole("link", { name: "Model Metrics" }).click();
    await expect(page.getByRole("heading", { name: /Model Performance/i })).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04_model_metrics_desktop.png"), fullPage: true });
    }

    // 6. Switch to mobile 390px viewport and check navigation + Priority Queue
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /Open navigation/i }).click();
    await expect(page.getByRole("link", { name: "Priority Queue" })).toBeVisible();
    await page.getByRole("link", { name: "Priority Queue" }).click();
    await expect(page.getByRole("heading", { name: /Maintenance Priority Queue/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /CORR-01-/i }).first()).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05_priority_queue_mobile_390.png"), fullPage: true });
    }

    // 7. Switch back to 1440px, sign out, sign in as Planner, create & close Work Order
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: /Sign out/i }).click();
    await page.getByRole("button", { name: /Planner/i }).click();
    await page.getByRole("link", { name: "Priority Queue", exact: true }).click();
    const createBtn = page.getByRole("button", { name: /Create Work Order/i }).first();
    await createBtn.click();
    await expect(page.getByRole("heading", { name: /Work Order #/i })).toBeVisible();
    await page.getByRole("button", { name: /Mark In Progress/i }).click();
    await expect(page.getByText(/In Progress/i).first()).toBeVisible();
    await page.getByPlaceholder(/Describe work performed/i).fill("Mechanized tamping completed in browser E2E test");
    await page.getByRole("button", { name: /Close Work Order/i }).click();
    await expect(page.getByText(/Geometry Changed — Pre-Repair Forecast Stale/i)).toBeVisible();

    // 8. Sign out, sign in as Administrator, check Administration
    await page.getByRole("button", { name: /Sign out/i }).click();
    await page.getByRole("button", { name: /Administrator/i }).click();
    await page.getByRole("link", { name: "Administration" }).click();
    await expect(page.getByRole("heading", { name: /System Administration/i })).toBeVisible();
    await expect(page.getByText(/demo-v1\.0\.0/i).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
