/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Locator, Page } from '@playwright/test'

import { escapeRegExp, expect, setupFilesPage, test } from '../support/fixtures.ts'
import { openFile } from '../support/filesUtils.ts'
import { expectViewerLoaded, getActiveMedia, getViewer } from '../support/viewerUtils.ts'

const media = [
	{ fixture: 'video1.mp4', mimeType: 'video/mp4', type: 'video' },
	{ fixture: 'audio.mp3', mimeType: 'audio/mpeg', type: 'audio' },
] as const

/**
 * Open the media file in the viewer while holding back its stream, so the
 * viewer stays in its loading state until `release` is called.
 *
 * @param browser the Playwright browser to open a page from
 * @param fixture the media file to upload and open
 * @param mimeType the media mime type
 */
async function openWithHeldStream(browser: Browser, fixture: string, mimeType: string): Promise<{ page: Page, player: Locator, release: () => void }> {
	const { page } = await setupFilesPage(browser, [{ fixture, mimeType }])

	const sourceRegExp = new RegExp(`/remote\\.php/dav/files/[^/]+/${escapeRegExp(fixture)}$`)
	let release!: () => void
	const released = new Promise<void>((resolve) => { release = resolve })
	await page.route(sourceRegExp, async (route) => {
		if (route.request().method() === 'GET') {
			await released
		}
		await route.continue()
	})
	const sourceRequest = page.waitForRequest((r) => r.method() === 'GET' && sourceRegExp.test(r.url()))

	await openFile(page, fixture)
	await sourceRequest

	const player = getViewer(page).locator('.viewer__file--active .plyr')
	await expect(player).toHaveCount(1)
	return { page, player, release }
}

for (const { fixture, mimeType, type } of media) {
	test.describe(`Loading ${fixture}`, () => {
		test('The player is hidden behind the loading spinner until the media is loaded', async ({ browser }) => {
			const { page, player, release } = await openWithHeldStream(browser, fixture, mimeType)

			await expect(getViewer(page)).toHaveClass(/icon-loading/)
			await expect(player).toBeHidden()

			release()
			await expectViewerLoaded(page)
			await expect(player).toBeVisible()
			await expect(player.getByRole('button', { name: 'Play' }).first()).toBeVisible()

			await page.close()
		})

		test('The player is shown when the browser suspends loading', async ({ browser }) => {
			const { page, player, release } = await openWithHeldStream(browser, fixture, mimeType)
			await expect(player).toBeHidden()

			// Browsers that do not preload (e.g. iOS Safari) only fetch on play
			await getActiveMedia(page, type).dispatchEvent('suspend')
			await expect(getViewer(page)).not.toHaveClass(/icon-loading/)
			await expect(player).toBeVisible()
			await expect(player.getByRole('button', { name: 'Play' }).first()).toBeVisible()

			release()
			await page.close()
		})
	})
}
