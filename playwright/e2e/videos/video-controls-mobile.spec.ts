/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { devices, type Locator, type Page } from '@playwright/test'

import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import { openFile } from '../../support/filesUtils.ts'
import {
	expectNavArrows,
	expectViewerLoaded,
	getActiveMedia,
	getViewer,
	getViewerName,
} from '../../support/viewerUtils.ts'

// In portrait the video spans the full width, so the player controls sit
// where the modal navigation arrows are.
test.use({ ...devices['Pixel 7'] })

/**
 * Tap the centre of the given element with the touchscreen, regardless of
 * which element is on top there.
 *
 * @param page the page
 * @param locator the element to tap
 */
async function tapCenter(page: Page, locator: Locator): Promise<void> {
	const box = await locator.boundingBox()
	expect(box).not.toBeNull()
	await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2)
}

test.describe.serial('Video player controls on a small touch screen', () => {
	let page: Page

	const getPlayer = () => getViewer(page).locator('.viewer__file--active .plyr')
	const getControl = (name: 'play' | 'fullscreen') => getPlayer().locator(`.plyr__controls [data-plyr="${name}"]`)

	/** Pause the video so the player shows its controls. */
	async function pauseAndShowControls(): Promise<void> {
		await getActiveMedia(page, 'video').evaluate((video: HTMLVideoElement) => video.pause())
		await expect(getPlayer()).toHaveClass(/plyr--paused/)
		await expect(getPlayer()).not.toHaveClass(/plyr--hide-controls/)
		// Wait for the controls to slide back in
		await expect(getPlayer().locator('.plyr__controls')).toHaveCSS('transform', 'none')
	}

	test.beforeAll(async ({ browser }) => {
		({ page } = await setupFilesPage(browser, [
			{ fixture: 'video1.mp4', mimeType: 'video/mp4' },
			{ fixture: 'video2.mp4', mimeType: 'video/mp4' },
		]))
		await openFile(page, 'video1.mp4')
		await expectViewerLoaded(page)
		await expectNavArrows(page)
		// The opening transition scales the modal content, which temporarily changes its stacking
		await expect(getViewer(page).locator('.modal-container')).toHaveCSS('transform', 'none')
	})

	test.afterAll(async () => {
		await page.close()
	})

	test('Tapping play starts the video instead of going to the previous file', async () => {
		await pauseAndShowControls()
		await tapCenter(page, getControl('play'))

		await expect(getPlayer()).toHaveClass(/plyr--playing/)
		await expect(getViewerName(page)).toHaveText('video1.mp4')
	})

	test('Tapping fullscreen opens the player in fullscreen instead of going to the next file', async () => {
		await pauseAndShowControls()
		await tapCenter(page, getControl('fullscreen'))

		await expect.poll(() => getPlayer().evaluate((player) => document.fullscreenElement === player)).toBe(true)
		await expect(getViewerName(page)).toHaveText('video1.mp4')
	})
})
