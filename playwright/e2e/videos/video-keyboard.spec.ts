/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator, Page } from '@playwright/test'

import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import {
	expectViewerLoaded,
	getActiveMedia,
	getCloseButton,
	getViewer,
	getViewerName,
	goNext,
} from '../../support/viewerUtils.ts'

/**
 * Open the viewer through the API with the focus outside of it, like apps
 * embedding the viewer (e.g. Talk) do.
 *
 * @param page the page
 * @param path the file path
 */
async function openFromOutside(page: Page, path: string): Promise<void> {
	await page.evaluate((path) => {
		(document.activeElement as HTMLElement | null)?.blur()
		window.OCA.Viewer.open({ path })
	}, path)
	await expectViewerLoaded(page)
}

const isPaused = (video: Locator) => video.evaluate((el: HTMLVideoElement) => el.paused)
const currentTime = (video: Locator) => video.evaluate((el: HTMLVideoElement) => el.currentTime)

test.describe.serial('Control videos with the keyboard', () => {
	let page: Page

	test.beforeAll(async ({ browser }) => {
		({ page } = await setupFilesPage(browser, [
			{ fixture: 'image1.jpg', mimeType: 'image/jpeg' },
			// The longest video fixture, so it is still playing while the keys are pressed
			{ fixture: 'video2.mp4', mimeType: 'video/mp4' },
		]))
	})

	test.afterAll(async () => {
		await page.close()
	})

	test('Space and k toggle the playback of an opened video', async () => {
		await openFromOutside(page, '/video2.mp4')
		const video = getActiveMedia(page, 'video')
		await expect.poll(() => isPaused(video)).toBe(false)

		await page.keyboard.press('Space')
		await expect.poll(() => isPaused(video)).toBe(true)

		await page.keyboard.press('k')
		await expect.poll(() => isPaused(video)).toBe(false)
	})

	test('The arrows seek in the opened video', async () => {
		const video = getActiveMedia(page, 'video')
		await page.keyboard.press('Space')
		await expect.poll(() => isPaused(video)).toBe(true)
		const start = await currentTime(video)

		await page.keyboard.press('ArrowRight')
		await expect.poll(() => currentTime(video)).toBeGreaterThan(start + 5)

		await page.keyboard.press('ArrowLeft')
		await expect.poll(() => currentTime(video)).toBeLessThan(start + 1)
		await expect(getViewerName(page)).toContainText('video2.mp4')
	})

	test('Space toggles the playback of a video navigated to', async () => {
		await getCloseButton(page).click()
		await expect(getViewer(page)).toBeHidden()

		await openFromOutside(page, '/image1.jpg')
		await goNext(page)
		await expect(getViewerName(page)).toContainText('video2.mp4')
		const video = getActiveMedia(page, 'video')
		await expect.poll(() => isPaused(video)).toBe(false)

		await page.keyboard.press('Space')
		await expect.poll(() => isPaused(video)).toBe(true)
	})
})
