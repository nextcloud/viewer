/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { createRandomUser, expect, test } from '../../support/fixtures.ts'
import { visitPublicShare } from '../../support/shareUtils.ts'
import {
	expectActiveSource,
	expectViewerLoaded,
	getCloseButton,
	getMenuItem,
	getMenuToggle,
	getViewerName,
	openHeaderMenu,
} from '../../support/viewerUtils.ts'
import { createLinkShare, uploadFile } from '../../support/webdav.ts'

test.describe('See shared single file with link share', () => {
	let imageToken: string
	let videoToken: string

	test.beforeAll(async () => {
		const user = await createRandomUser()
		await uploadFile(user, 'image1.jpg', 'image/jpeg')
		await uploadFile(user, 'video1.mp4', 'video/mp4')
		imageToken = await createLinkShare(user, '/image1.jpg')
		videoToken = await createLinkShare(user, '/video1.mp4')
	})

	test('Opens the shared image in the viewer', async ({ page }) => {
		const imageResponse = page.waitForResponse(
			(r) => r.url().includes('/apps/files_sharing/publicpreview/') && r.status() === 200,
		)
		// A single-file share opens the viewer automatically on load.
		await visitPublicShare(page, imageToken)
		await imageResponse

		await expectViewerLoaded(page)
		await expectActiveSource(page, 'img', '/apps/files_sharing/publicpreview/')
		await expect(getMenuToggle(page)).toBeVisible()
		await expect(getCloseButton(page)).toBeVisible()
	})

	test('Shows the shared file name in the viewer header', async ({ page }) => {
		await visitPublicShare(page, imageToken)
		await expectViewerLoaded(page)

		await expect(getViewerName(page)).toHaveText('image1.jpg')
		// The header actions belong on the right, next to the name
		const toggle = await getMenuToggle(page).boundingBox()
		expect(toggle!.x).toBeGreaterThan(page.viewportSize()!.width / 2)
		await openHeaderMenu(page)
		await expect(getMenuItem(page, 'Download')).toBeVisible()
	})

	test('Opens the shared video in the viewer', async ({ page }) => {
		const videoResponse = page.waitForResponse((r) => r.url().includes('/public.php/dav/files/'))
		// A single-file share opens the viewer automatically on load.
		await visitPublicShare(page, videoToken)
		await videoResponse

		await expectViewerLoaded(page)
		await expectActiveSource(page, 'video', `/public.php/dav/files/${videoToken}`)
		await expect(getMenuToggle(page)).toBeVisible()
		await expect(getCloseButton(page)).toBeVisible()
	})

	test('Opens the shared image before the page finished loading', async ({ page }) => {
		// Deferred scripts run in document order and DOMContentLoaded waits for all of them,
		// so a slow last script lets the files app open the shared file before the event fires
		await page.route('**/playwright-delay-dom-content-loaded.js', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 3000))
			await route.fulfill({ contentType: 'text/javascript', body: '' })
		})
		await page.route(`**/s/${imageToken}`, async (route) => {
			const response = await route.fetch()
			const body = await response.text()
			const nonce = body.match(/nonce="([^"]+)"/)?.[1] ?? ''
			await route.fulfill({
				response,
				body: body.replace('</body>', `<script defer nonce="${nonce}" src="/playwright-delay-dom-content-loaded.js"></script></body>`),
			})
		})

		await visitPublicShare(page, imageToken)

		await expectViewerLoaded(page)
		await expectActiveSource(page, 'img', '/apps/files_sharing/publicpreview/')
		await expect(page.getByText('There is no plugin available to display this file type')).toHaveCount(0)
	})

	test('Registers handlers queued before and after the viewer initialized', async ({ page }) => {
		// Apps queue their handlers from init scripts, which can also run after the viewer one,
		// e.g. on public shares where they are only added once the share page is rendered
		const queueHandler = (id: string) => `
			window._oca_viewer_handlers ??= new Map()
			window._oca_viewer_handlers.set('${id}', { id: '${id}', mimes: ['application/x-${id}'], component: {} })
		`
		await page.route('**/playwright-early-handler.js', async (route) => {
			await route.fulfill({ contentType: 'text/javascript', body: queueHandler('early') })
		})
		await page.route('**/playwright-late-handler.js', async (route) => {
			await route.fulfill({
				contentType: 'text/javascript',
				body: queueHandler('late') + `
					document.documentElement.dataset.registeredHandlers = ['early', 'late']
						.filter((id) => window.OCA.Viewer.mimetypes.includes('application/x-' + id))
						.join(' ')
				`,
			})
		})
		await page.route(`**/s/${imageToken}`, async (route) => {
			const response = await route.fetch()
			const body = await response.text()
			const nonce = body.match(/nonce="([^"]+)"/)?.[1] ?? ''
			const script = (name: string) => `<script defer nonce="${nonce}" src="/playwright-${name}-handler.js"></script>`
			await route.fulfill({
				response,
				body: body.replace(/<script[^>]+viewer-init\.mjs[^>]*><\/script>/, (viewerInit) => script('early') + viewerInit + script('late')),
			})
		})

		await visitPublicShare(page, imageToken)

		await expect(page.locator('html')).toHaveAttribute('data-registered-handlers', 'early late')
	})
})
