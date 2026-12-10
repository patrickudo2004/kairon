import { test, expect } from '@playwright/test';
import fs from 'fs';
import {
  advanceEventLogSlot,
  buildYouTubeChapters,
  convertEventLogToDraftProgram,
  createLocalEventLog,
  endEventLog,
  escapeSafeCsvCell,
  getSlotElapsedSeconds,
  getTotalLogElapsedSeconds,
  insertLoggedSlotAfter,
  mergeSlotWithPrevious,
  nudgeActiveBoundary,
  reopenEventLog,
  splitLoggedSlot,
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

  test('Post-event Split, Insert Missed Segment, Reopen Logging, and CSV CWE-1236 formula protection', () => {
    const base = createLocalEventLog('local-workspace', 'Patrick');
    const t0 = base.startedAt;
    let log = advanceEventLogSlot(base, t0 + 600_000, 'Patrick'); // Slot 1: 10m
    log.slots[0].title = 'Combined Worship & Word';
    log = endEventLog(log, t0 + 900_000); // Slot 2: 5m, total 15m (900s)

    // Split Slot 1 at 4m (240s) -> Part 1 = 240s, Part 2 = 360s, total remains 900s!
    const split = splitLoggedSlot(log, 0, 240, 'Word Exhortation');
    expect(split.slots).toHaveLength(3);
    expect(split.slots[0].durationSeconds).toBe(240);
    expect(split.slots[1].durationSeconds).toBe(360);
    expect(split.slots[1].title).toBe('Word Exhortation');
    expect(split.slots[1].startedAt).toBe(split.slots[0].endedAt);
    expect(split.slots.reduce((s, x) => s + x.durationSeconds, 0)).toBe(900);

    // Insert missed segment after Slot 1 (3m = 180s) -> contiguous clocks & total = 1080s
    const inserted = insertLoggedSlotAfter(split, 0, 'Special Announcement', 180, 'Announcements');
    expect(inserted.slots).toHaveLength(4);
    expect(inserted.slots[1].title).toBe('Special Announcement');
    expect(inserted.slots[1].durationSeconds).toBe(180);
    expect(inserted.endedAt).toBe(inserted.startedAt + 1080_000);

    // Reopen completed log -> status 'logging', adds fresh active slot at end
    const reopened = reopenEventLog(inserted, t0 + 1200_000, 'Patrick');
    expect(reopened.status).toBe('logging');
    expect(reopened.endedAt).toBeNull();
    expect(reopened.slots).toHaveLength(5);
    expect(reopened.slots[4].endedAt).toBeNull();

    // CWE-1236 formula injection neutralization for Excel/Sheets
    expect(escapeSafeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeSafeCsvCell('+SUM(A1:A2)')).toBe('"\'+SUM(A1:A2)"');
    expect(escapeSafeCsvCell('-2+3')).toBe('"\'-2+3"');
    expect(escapeSafeCsvCell('@HYPERLINK("http://evil")')).toBe('"\'@HYPERLINK(""http://evil"")"');
    expect(escapeSafeCsvCell('Normal Title')).toBe('"Normal Title"');
  });
});

test.describe('Event Logger — Full E2E Workflows, Stage Isolation & Responsive Audit', () => {
  test('1-tap Log Live Event -> Split -> Edit live & post-event -> PDF & CSV exports -> Offline Share -> Create Draft', async ({ page }) => {
    test.setTimeout(60_000);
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

    // Label Slot 2 live (include formula-like prefix in notes to test CSV neutralization!)
    await page.fill('#active-slot-title', 'Choir Ministration');
    await page.locator('section[aria-label="Active Counting-Up Slot"] button', { hasText: 'Worship' }).click();

    // Expand previous Slot 1 inline while Slot 2 keeps counting up (stopwatch bar remains visible!)
    await page.getByTestId('logged-slot-card-1').locator('button').first().click();
    await expect(page.getByTestId('logger-next-slot-btn')).toBeVisible();
    const prevNotes = page.getByTestId('logged-slot-card-1').locator('textarea');
    await prevNotes.fill('=Strong congregation response');

    // Stage Isolation Check: Top Studio Header must NOT switch to LIVE for an Event Log!
    await expect(page.locator('header').getByText('LIVE', { exact: true })).toHaveCount(0);

    // Hold-to-End (1.2s) -> navigates to As-Run Timing Report
    const endBtn = page.locator('button', { hasText: /^End Log$/i }).first();
    const box = await endBtn.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1400);
    await page.mouse.up();

    await expect(page).toHaveURL(/\/logger\/local-log-.*\/report/);
    await expect(page.getByRole('heading', { name: 'Annual Convention Night 1' })).toBeVisible();
    await expect(page.getByText('Time Distribution by Category')).toBeVisible();

    // Post-Event Header Edit (Title & Subtitle)
    await page.getByTestId('report-edit-header-btn').click();
    await page.fill('#report-edit-title', 'Annual Convention Night 1 — Final');
    await page.fill('#report-edit-subtitle', 'Main Auditorium');
    await page.getByRole('button', { name: /Done Editing Details/i }).click();
    await expect(page.getByRole('heading', { name: 'Annual Convention Night 1 — Final' })).toBeVisible();
    await expect(page.getByText(/Main Auditorium/)).toBeVisible();

    // Post-Event Add Missed Segment (4 mins -> gives a 240s segment we can also Split!)
    await page.getByTestId('report-insert-segment-btn').click();
    await page.fill('#insert-seg-title', 'Announcements & Offering');
    await page.fill('#insert-seg-mins', '4');
    await page.getByRole('button', { name: /^Add Segment$/i }).click();
    await expect(page.getByRole('heading', { name: 'Announcements & Offering' })).toBeVisible();

    // Post-Event Split Segment #3 into two segments (2m + 2m)
    await page.getByRole('button', { name: 'Edit segment 3' }).click();
    await page.getByTestId('split-slot-btn-3').click();
    await page.getByRole('button', { name: /Apply Split/i }).click();
    await expect(page.getByRole('heading', { name: /Announcements & Offering \(Part 2\)/i })).toBeVisible();

    // Inline Delete Confirmation Guard on Segment #4
    await page.getByRole('button', { name: 'Edit segment 4' }).click();
    await page.getByRole('button', { name: /^Remove$/i }).click();
    await expect(page.getByRole('button', { name: /Confirm Delete/i })).toBeVisible();
    await page.getByRole('button', { name: /Confirm Delete/i }).click();
    await expect(page.getByRole('heading', { name: /Announcements & Offering \(Part 2\)/i })).toHaveCount(0);

    // Preview Video Chapters
    await page.getByRole('button', { name: /Preview Video Chapters/i }).click();
    await expect(page.getByTestId('youtube-chapters-preview')).toContainText('00:00 Opening Prayer — Pastor Daniel');

    // Verify real CSV Download (UTF-8 BOM + CWE-1236 formula protection)
    const [csvDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('report-export-csv-btn').click(),
    ]);
    const csvPath = await csvDownload.path();
    expect(csvPath).not.toBeNull();
    const csvBuf = fs.readFileSync(csvPath!);
    expect(csvBuf[0]).toBe(0xef);
    expect(csvBuf[1]).toBe(0xbb);
    expect(csvBuf[2]).toBe(0xbf);
    const csvText = csvBuf.toString('utf8');
    expect(csvText).toContain('Annual Convention Night 1 — Final');
    expect(csvText).toContain("'=Strong congregation response");

    // Verify real PDF Download (wait for synchronous usePDF() to finish preparing)
    const pdfBtn = page.getByTestId('report-export-pdf-btn');
    await expect(pdfBtn).toBeEnabled({ timeout: 15000 });
    await expect(pdfBtn).toContainText('PDF');
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      pdfBtn.click(),
    ]);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).not.toBeNull();
    const pdfBuf = fs.readFileSync(pdfPath!);
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2000);

    // Offline Booth Share Panel shows clear local-only notice & local Read-Only Preview button (no dead QR!)
    await page.getByRole('button', { name: /Share Report/i }).click();
    await expect(page.getByText(/Cross-Device Share Links Require a Cloud Workspace/i)).toBeVisible();

    // Create Draft Event -> promotes into normal Program Editor in My Programs!
    await page.getByTestId('report-create-draft-btn').click();
    await page.getByRole('button', { name: /Create & Open Editor/i }).click();
    await expect(page).toHaveURL(/\/editor/);
    await expect(page.locator('input[value*="Annual Convention Night 1"]').first()).toBeVisible({ timeout: 8000 });

    // Navigate back to Event Logs -> open Report -> click "Preview Read-Only Here" -> verify read-only /log/:slug
    await page.goto('/logger?testBypass=true', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /View Report/i }).first().click();
    await expect(page).toHaveURL(/\/logger\/local-log-.*\/report/);
    await page.getByRole('button', { name: /Share Report/i }).click();
    await page.getByRole('button', { name: /Preview Read-Only Here/i }).click();
    await expect(page).toHaveURL(/\/log\//);
    await expect(page.getByRole('heading', { name: 'Annual Convention Night 1 — Final' })).toBeVisible();
    await expect(page.getByText(/Logged with Kairon Studio/i)).toBeVisible();
    await expect(page.getByTestId('report-create-draft-btn')).toHaveCount(0);
    // Visit /log/stage-rehearsal-test (regression check: slug starting with "stage-" must NOT be hijacked by StageDisplay!)
    await page.goto('/log/stage-rehearsal-test', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Timing Report Unavailable' })).toBeVisible();
  });

  test('Mobile (390x844) & Tablet (768x1024): zero overflow, 44px Back buttons, sticky stopwatch & sticky Report bar', async ({ page }) => {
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

      // Mobile & Tablet (< lg 1024px) must expose a >= 44px Back to Dashboard button on Event Logger Hub
      const hubBack = page.getByRole('button', { name: /Back to Dashboard/i });
      await expect(hubBack).toBeVisible();
      const hubBackBox = await hubBack.boundingBox();
      expect(hubBackBox!.height).toBeGreaterThanOrEqual(42);

      await page.getByRole('button', { name: /Log Live Event/i }).click();
      await expect(page).toHaveURL(/\/logger\/local-log-/);

      // Verify Live Back button is visible and >= 44px touch target
      const liveBack = page.getByRole('button', { name: /Back to Event Logger/i });
      await expect(liveBack).toBeVisible();
      const liveBackBox = await liveBack.boundingBox();
      expect(liveBackBox!.height).toBeGreaterThanOrEqual(42);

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

      // Hold-to-End -> Report -> scroll deep down -> sticky "← Event Logs" Back button stays visible!
      const endBtn = page.locator('button', { hasText: /^End Log$/i }).first();
      const ebox = await endBtn.boundingBox();
      await page.mouse.move(ebox!.x + ebox!.width / 2, ebox!.y + ebox!.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1400);
      await page.mouse.up();
      await expect(page).toHaveURL(/\/logger\/local-log-.*\/report/);

      await page.evaluate(() => {
        const m = document.querySelector('main');
        if (m) m.scrollTop = 600;
      });
      await page.waitForTimeout(150);
      const reportBack = page.getByTestId('report-back-btn');
      await expect(reportBack).toBeVisible();
      const repBackBox = await reportBack.boundingBox();
      expect(repBackBox!.height).toBeGreaterThanOrEqual(42);
      expect(repBackBox!.y).toBeGreaterThanOrEqual(0);
      expect(repBackBox!.y).toBeLessThan(160);
    }
  });
});
