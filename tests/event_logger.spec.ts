import { test, expect } from '@playwright/test';
import {
  advanceEventLogSlot,
  buildYouTubeChapters,
  convertEventLogToDraftProgram,
  createLocalEventLog,
  endEventLog,
  getSlotElapsedSeconds,
  getTotalLogElapsedSeconds,
  mergeSlotWithPrevious,
  nudgeActiveBoundary,
  trimFinalSlot,
} from '../services/eventLogService';

test.describe('Event Logger — Pure Timing Math & Fail-Safes', () => {
  test('Boundary nudge (-30s) slides split cleanly while preserving exact total runtime & clamping >= 5s', () => {
    const base = createLocalEventLog('local-workspace', 'Patrick');
    const t0 = base.startedAt;
    // Advance after 10m35s (635s)
    const afterSplit = advanceEventLogSlot(base, t0 + 635_000, 'Patrick');
    const now = t0 + 640_000; // Slot 2 is 5s in; total = 640s

    expect(afterSplit.slots).toHaveLength(2);
    expect(afterSplit.slots[0].durationSeconds).toBe(635);
    expect(getSlotElapsedSeconds(afterSplit.slots[1], afterSplit, now)).toBe(5);
    expect(getTotalLogElapsedSeconds(afterSplit, now)).toBe(640);

    // Nudge active slot start 30s earlier
    const nudged = nudgeActiveBoundary(afterSplit, -30, now);
    expect(nudged.slots[0].durationSeconds).toBe(605);
    expect(getSlotElapsedSeconds(nudged.slots[1], nudged, now)).toBe(35);
    expect(getTotalLogElapsedSeconds(nudged, now)).toBe(640); // Total runtime strictly invariant!

    // Clamp test: trying to pull back 9999s must leave previous slot with at least 5s
    const clamped = nudgeActiveBoundary(nudged, -9999, now);
    expect(clamped.slots[0].durationSeconds).toBe(5);
    expect(getTotalLogElapsedSeconds(clamped, now)).toBe(640);
  });

  test('Merge accidental split, Trim Final Slot fail-safe, YouTube chapters, and Convert to Draft rounding', () => {
    const base = createLocalEventLog('local-workspace', 'Patrick');
    const t0 = base.startedAt;
    let log = advanceEventLogSlot(base, t0 + 620_000, 'Patrick'); // Slot 1: 10m20s
    log.slots[0].title = 'Opening Prayer';
    log.slots[0].speaker = 'Pastor Daniel';
    log.slots[0].category = 'Prayer';

    // Accidental tap 3s later, then merge back into active slot 2
    log = advanceEventLogSlot(log, t0 + 623_000, 'Patrick');
    expect(log.slots).toHaveLength(3);
    log = mergeSlotWithPrevious(log, 2, t0 + 625_000);
    expect(log.slots).toHaveLength(2);

    // Simulate user forgetting to hit End for 5 hours -> trim final slot cleanly to 25m
    log.slots[1].title = 'Keynote Message';
    log.slots[1].category = 'Keynote';
    const trimmed = trimFinalSlot(log, 25 * 60, t0 + 18_000_000);
    expect(trimmed.status).toBe('completed');
    expect(trimmed.slots[1].durationSeconds).toBe(1500);

    // YouTube chapters
    const chapters = buildYouTubeChapters(trimmed);
    expect(chapters).toContain('00:00 Opening Prayer — Pastor Daniel');
    expect(chapters).toContain('10:20 Keynote Message');

    // Convert to Draft (Nearest 1m vs Nearest 5m)
    const draft1m = convertEventLogToDraftProgram(trimmed, 1, 'local-workspace');
    expect(draft1m.status).toBe('draft');
    expect(draft1m.slots[0].durationMinutes).toBe(10); // 10m20s -> 10m
    expect(draft1m.slots[1].durationMinutes).toBe(25);

    const draft5m = convertEventLogToDraftProgram(trimmed, 5, 'local-workspace');
    expect(draft5m.slots[0].durationMinutes).toBe(10);
    expect(draft5m.slots[1].durationMinutes).toBe(25);

    // Ensure endEventLog freezes active slot
    const quick = endEventLog(createLocalEventLog(), Date.now() + 90_000);
    expect(quick.status).toBe('completed');
    expect(quick.slots[0].durationSeconds).toBeGreaterThanOrEqual(89);
  });
});

test.describe('Event Logger — Full E2E Workflows, Stage Isolation & Responsive Audit', () => {
  test('1-tap Log Live Event -> Split -> Edit live & previous slots -> Hold-to-End -> Report -> Share Link -> Create Draft Event', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('kairon_booth_mode', 'true');
    });

    await page.goto('/?testBypass=true', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.removeItem('kairon_offline_event_logs'));

    // Open dedicated Event Logger section from Sidebar (separate from My Programs)
    const sidebarLink = page.locator('aside a', { hasText: 'Event Logger' });
    await expect(sidebarLink).toBeVisible();
    await sidebarLink.click();
    await expect(page).toHaveURL(/\/logger/);

    // 1-tap instant start with zero upfront form
    await page.getByRole('button', { name: /Log Live Event/i }).click();
    await expect(page).toHaveURL(/\/logger\/local-log-/);
    await expect(page.getByTestId('logger-active-clock')).toBeVisible();

    // Edit Slot 1 live while counting up
    await page.fill('#event-log-title', 'Annual Convention Night 1');
    await page.fill('#active-slot-title', 'Opening Prayer');
    await page.fill('#active-slot-speaker', 'Pastor Daniel');
    await page.locator('section[aria-label="Active Counting-Up Slot"] button', { hasText: 'Prayer' }).click();

    await page.waitForTimeout(1500);

    // Tap Next Slot -> banks Slot 1 and starts Slot 2
    await page.getByTestId('logger-next-slot-btn').click();
    await expect(page.getByTestId('logged-slot-card-1')).toBeVisible();

    // Label Slot 2 live
    await page.fill('#active-slot-title', 'Choir Ministration');
    await page.locator('section[aria-label="Active Counting-Up Slot"] button', { hasText: 'Worship' }).click();

    // Expand previous Slot 1 inline while Slot 2 keeps counting up (stopwatch bar remains visible!)
    await page.getByTestId('logged-slot-card-1').locator('button').first().click();
    await expect(page.getByTestId('logger-next-slot-btn')).toBeVisible();
    const prevNotes = page.getByTestId('logged-slot-card-1').locator('textarea');
    await prevNotes.fill('Strong congregation response');

    // Stage Isolation Check: Top Studio Header must NOT switch to LIVE for an Event Log!
    await expect(page.locator('header').getByText('LIVE', { exact: true })).toHaveCount(0);

    // Hold-to-End (1.2s) -> navigates to As-Run Timing Report
    const endBtn = page.locator('button', { hasText: /^End$/i }).first();
    const box = await endBtn.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1400);
    await page.mouse.up();

    await expect(page).toHaveURL(/\/logger\/local-log-.*\/report/);
    await expect(page.getByRole('heading', { name: 'Annual Convention Night 1' })).toBeVisible();
    await expect(page.getByText('Time Distribution by Category')).toBeVisible();

    // Preview Video Chapters
    await page.getByRole('button', { name: /Preview Video Chapters/i }).click();
    await expect(page.getByTestId('youtube-chapters-preview')).toContainText('00:00 Opening Prayer — Pastor Daniel');

    // Enable Public Report Share Link & verify read-only standalone /log/:slug renders cleanly
    await page.getByRole('button', { name: /Share Report/i }).click();
    await page.getByTestId('toggle-public-report-btn').click();
    const shareInput = page.getByLabel('Shareable Event Log report URL');
    await expect(shareInput).toBeVisible();
    const shareUrl = await shareInput.inputValue();
    const slugPath = new URL(shareUrl).pathname;

    // Create Draft Event -> promotes into normal Program Editor in My Programs!
    await page.getByTestId('report-create-draft-btn').click();
    await page.getByRole('button', { name: /Create & Open Editor/i }).click();
    await expect(page).toHaveURL(/\/editor/);
    await expect(page.locator('input[value*="Annual Convention Night 1"]').first()).toBeVisible({ timeout: 8000 });

    // Visit the public shareable Timing Report link directly (zero edit buttons!)
    await page.goto(slugPath, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Annual Convention Night 1' })).toBeVisible();
    await expect(page.getByText(/Logged with Kairon Studio/i)).toBeVisible();
    await expect(page.getByTestId('report-create-draft-btn')).toHaveCount(0);
  });

  test('Mobile (390x844) & Tablet (768x1024): zero horizontal overflow and sticky stopwatch bar stays pinned', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('kairon_booth_mode', 'true');
    });

    for (const vp of [
      { name: 'Mobile', width: 390, height: 844 },
      { name: 'Tablet', width: 768, height: 1024 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/logger?testBypass=true', { waitUntil: 'networkidle' });
      await page.evaluate(() => localStorage.removeItem('kairon_offline_event_logs'));
      const hubOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(hubOverflow, `${vp.name} /logger overflowed by ${hubOverflow}px`).toBeLessThanOrEqual(6);

      await page.getByRole('button', { name: /Log Live Event/i }).click();
      await expect(page).toHaveURL(/\/logger\/local-log-/);

      // Tap Next Slot twice to create scrollable content
      await page.getByTestId('logger-next-slot-btn').click();
      await page.waitForTimeout(200);
      await page.getByTestId('logger-next-slot-btn').click();

      const liveOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(liveOverflow, `${vp.name} live logger overflowed by ${liveOverflow}px`).toBeLessThanOrEqual(6);

      // Scroll main down and verify Next Slot button remains visible in viewport (sticky top bar!)
      await page.evaluate(() => {
        const m = document.querySelector('main');
        if (m) m.scrollTop = 450;
      });
      await page.waitForTimeout(150);
      const nextBtnBox = await page.getByTestId('logger-next-slot-btn').boundingBox();
      expect(nextBtnBox, `${vp.name} sticky Next Slot button disappeared on scroll`).not.toBeNull();
      expect(nextBtnBox!.y).toBeGreaterThanOrEqual(0);
      expect(nextBtnBox!.y).toBeLessThan(200);
    }
  });
});
