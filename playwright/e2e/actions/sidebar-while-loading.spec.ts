/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page, Route } from '@playwright/test'

import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import { getRowForFile, openFile } from '../../support/filesUtils.ts'
import { closeSidebar, getSidebar, getSidebarName, openSidebarFromViewer } from '../../support/sidebarUtils.ts'
import {
	expectViewerLoaded,
	getActiveMedia,
	getCloseButton,
	getMenuItem,
	getViewer,
	openHeaderMenu,
} from '../../support/viewerUtils.ts'

/**
 * Hold every preview request until the returned release function is called,
 * so the viewer stays in its loading state.
 * Routed on the context as previews are fetched through the server's service worker.
 *
 * @param page the page
 */
async function holdPreviews(page: Page): Promise<() => Promise<void>> {
	const held: Route[] = []
	let released = false
	const handler = async (route: Route) => {
		if (released) {
			await route.continue()
		} else {
			held.push(route)
		}
	}
	const isPreview = (url: URL) => url.pathname.endsWith('/core/preview')
	await page.context().route(isPreview, handler)
	return async () => {
		released = true
		await Promise.all(held.map((route) => route.continue()))
		await page.context().unroute(isPreview, handler)
	}
}

/**
 * Assert the sidebar shows the given file and the loaded image is laid out beside it.
 *
 * @param page the page
 * @param fileName the file shown in the sidebar
 */
async function expectImageBesideSidebar(page: Page, fileName: string): Promise<void> {
	await expect(getSidebar(page)).toBeVisible()
	await expect(getSidebarName(page)).toContainText(fileName)
	await expect(getViewer(page)).toHaveAttribute('style', /width: \d+(\.\d+)?px/)
	await expect(async () => {
		const image = await getActiveMedia(page, 'img').boundingBox()
		const sidebar = await getSidebar(page).boundingBox()
		expect(image!.width).toBeGreaterThan(0)
		expect(image!.x + image!.width).toBeLessThanOrEqual(sidebar!.x + 1)
	}).toPass()
}

/**
 * Close the sidebar and the viewer.
 *
 * @param page the page
 */
async function closeAll(page: Page): Promise<void> {
	await closeSidebar(page)
	await expect(getSidebar(page)).not.toBeVisible()
	await getCloseButton(page).click()
	await expect(getViewer(page)).toHaveCount(0)
}

test.describe.serial('Open the sidebar while the image is loading', () => {
	let page: Page
	const pageErrors: string[] = []

	test.beforeAll(async ({ browser }) => {
		({ page } = await setupFilesPage(browser, [1, 2, 3, 4].map((i) => ({
			fixture: `image${i}.jpg`,
			mimeType: 'image/jpeg',
		}))))
		page.on('pageerror', (error) => pageErrors.push(error.message))
		for (const i of [1, 2, 3, 4]) {
			await expect(getRowForFile(page, `image${i}.jpg`)).toBeVisible()
		}
	})

	test.afterAll(async () => {
		await page.close()
	})

	test('Sidebar opened while loading stays open once the image is loaded', async () => {
		const release = await holdPreviews(page)
		await openFile(page, 'image1.jpg')
		await expect(getViewer(page)).toHaveClass(/icon-loading/)

		await openSidebarFromViewer(page)
		await expect(getSidebar(page)).toBeVisible()
		await expect(getSidebarName(page)).toContainText('image1.jpg')
		await expect(getViewer(page)).toHaveClass(/icon-loading/)

		await release()
		await expectViewerLoaded(page)
		await expectImageBesideSidebar(page, 'image1.jpg')
		await openHeaderMenu(page)
		await expect(getMenuItem(page, 'Full screen')).toBeVisible()
		await expect(getMenuItem(page, 'Open sidebar')).toHaveCount(0)
		await openHeaderMenu(page)
		await expect(getMenuItem(page, 'Full screen')).not.toBeVisible()

		await closeAll(page)
	})

	test('Image loaded right after clicking "Open sidebar" still opens the sidebar', async () => {
		const release = await holdPreviews(page)
		await openFile(page, 'image3.jpg')
		await expect(getViewer(page)).toHaveClass(/icon-loading/)

		await openSidebarFromViewer(page)
		await release()

		await expectViewerLoaded(page)
		await expectImageBesideSidebar(page, 'image3.jpg')

		await closeAll(page)
		expect(pageErrors).toEqual([])
	})
})
