/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { createRandomUser, expect, loginUser, test } from '../../support/fixtures.ts'
import { openFile } from '../../support/filesUtils.ts'
import { visitPublicShare } from '../../support/shareUtils.ts'
import { expectViewerLoaded, getActiveMedia } from '../../support/viewerUtils.ts'
import { getUserApi, Permission, ShareType, uploadFile } from '../../support/webdav.ts'

// Keep preview requests on the page, where they can be routed
test.use({ serviceWorkers: 'block' })

/**
 * Answer every preview request with a 256px preview, as a server does
 * whose admin capped previews with `preview_max_x` and `preview_max_y`.
 *
 * @param page the page
 */
async function capPreviews(page: Page): Promise<void> {
	await page.route(/\/(core\/preview|apps\/files_sharing\/publicpreview\/)/, (route) => {
		const url = new URL(route.request().url())
		url.searchParams.set('x', '256')
		url.searchParams.set('y', '256')
		return route.continue({ url: url.toString() })
	})
}

/**
 * Zoom into the middle of the shown image with the mouse wheel.
 *
 * @param page the page
 * @param steps how many wheel steps to zoom in
 */
async function zoomIn(page: Page, steps: number): Promise<void> {
	const box = await getActiveMedia(page, 'img').boundingBox()
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
	for (let i = 0; i < steps; i++) {
		await page.mouse.wheel(0, -100)
	}
}

const naturalWidth = (page: Page) => getActiveMedia(page, 'img')
	.evaluate((image: HTMLImageElement) => image.naturalWidth)

test.describe('Show the original image when its preview is too small', () => {
	test('Loads the original when zooming into a preview the server capped', async ({ page }) => {
		const user = await createRandomUser()
		await uploadFile(user, 'image1.jpg', 'image/jpeg')
		await loginUser(page, user)
		await capPreviews(page)
		const originalRequests: string[] = []
		page.on('request', (request) => {
			if (request.method() === 'GET' && request.url().endsWith('/image1.jpg')) {
				originalRequests.push(request.url())
			}
		})
		await page.goto('apps/files')

		await openFile(page, 'image1.jpg')
		await expectViewerLoaded(page)
		const image = getActiveMedia(page, 'img')
		await expect(image).toHaveAttribute('src', /\/core\/preview/)

		await zoomIn(page, 5)
		await expect(image).toHaveAttribute('src', /\/remote\.php\/dav\/files\/.+\/image1\.jpg$/)
		await expect.poll(() => naturalWidth(page)).toBe(3000)
		// Shown from the download that preloaded it, not fetched again
		expect(originalRequests).toHaveLength(1)
		// In place of the 256px wide preview, at the zoom it was shown at
		expect(Math.round((await image.boundingBox())!.width)).toBe(Math.round(256 * 1.1 ** 5))
	})

	test('Loads the original when zooming into a tall image', async ({ page }) => {
		const user = await createRandomUser()
		await uploadFile(user, 'image-tall.png', 'image/png')
		await loginUser(page, user)
		await page.goto('apps/files')

		await openFile(page, 'image-tall.png')
		await expectViewerLoaded(page)
		const image = getActiveMedia(page, 'img')
		await expect(image).toHaveAttribute('src', /\/core\/preview/)

		// The preview has the pixels for a fivefold zoom, but not for more
		await zoomIn(page, 30)
		await expect(image).toHaveAttribute('src', /\/remote\.php\/dav\/files\/.+\/image-tall\.png$/)
		await expect.poll(() => naturalWidth(page)).toBe(400)
	})

	test('Keeps the preview when the share hides downloads', async ({ page }) => {
		const user = await createRandomUser()
		await uploadFile(user, 'image1.jpg', 'image/jpeg')
		const api = await getUserApi(user)
		const created = await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
			data: { path: '/image1.jpg', shareType: ShareType.Link, permissions: Permission.READ },
		})
		const { id, token } = (await created.json()).ocs.data
		const updated = await api.put(`/ocs/v2.php/apps/files_sharing/api/v1/shares/${id}?format=json`, {
			data: { hideDownload: 'true' },
		})
		expect(updated.ok()).toBeTruthy()
		await api.dispose()

		const originalRequests: string[] = []
		page.on('request', (request) => {
			if (request.method() === 'GET' && request.url().includes('/public.php/dav/files/')) {
				originalRequests.push(request.url())
			}
		})
		await capPreviews(page)
		// A single-file share opens the viewer automatically on load
		await visitPublicShare(page, token)
		await expectViewerLoaded(page)
		await zoomIn(page, 30)

		await expect(getActiveMedia(page, 'img')).toHaveAttribute('src', /\/apps\/files_sharing\/publicpreview\//)
		await page.waitForTimeout(1000)
		expect(originalRequests).toEqual([])
	})
})
