/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator, Page } from '@playwright/test'

import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import { openFile } from '../../support/filesUtils.ts'
import {
	expectViewerLoaded,
	getActiveMedia,
	getMenuItem,
	getViewer,
	openHeaderMenu,
} from '../../support/viewerUtils.ts'

/**
 * The Plyr container of the active video.
 *
 * @param page the page
 */
const getPlayer = (page: Page): Locator => getViewer(page).locator('.viewer__file--active .plyr')

/**
 * Computed cursor of the element at the centre of the viewport, i.e. over the playing video.
 *
 * @param page the page
 */
const getCursorOverVideo = (page: Page): Promise<string | undefined> => page.evaluate(() => {
	const element = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
	return element ? getComputedStyle(element).cursor : undefined
})

/**
 * Move the mouse over the video, then keep it still until Plyr hides its controls.
 *
 * @param page the page
 */
async function expectCursorHiddenAfterIdle(page: Page): Promise<void> {
	const { width, height } = page.viewportSize()!
	await page.mouse.move(width / 2 - 20, height / 2 - 20)
	await page.mouse.move(width / 2, height / 2)
	await expect(getPlayer(page)).toHaveClass(/plyr--hide-controls/)
	await expect.poll(() => getCursorOverVideo(page)).toBe('none')
}

test.describe('Hide the cursor during full screen video playback', () => {
	let page: Page

	test.beforeEach(async ({ browser }) => {
		({ page } = await setupFilesPage(browser, [
			{ fixture: 'video2.mp4', mimeType: 'video/mp4' },
		]))
		await openFile(page, 'video2.mp4')
		await expectViewerLoaded(page)
		await expect(getActiveMedia(page, 'video')).toBeVisible()
		await expect.poll(() => getActiveMedia(page, 'video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
	})

	test.afterEach(async () => {
		await page?.close()
	})

	test('in the player full screen mode', async () => {
		// Plyr only shows its controls while the mouse moves over the player
		await getPlayer(page).hover()
		await getPlayer(page).locator('button[data-plyr="fullscreen"]').click()
		await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains('plyr'))).toBe(true)

		await expectCursorHiddenAfterIdle(page)
	})

	test('in the viewer full screen mode', async () => {
		await openHeaderMenu(page)
		await getMenuItem(page, 'Full screen').click()
		await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)

		await expectCursorHiddenAfterIdle(page)
	})
})
