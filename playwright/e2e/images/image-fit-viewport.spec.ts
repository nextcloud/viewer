/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page, ViewportSize } from '@playwright/test'
import type { User } from '../../support/fixtures.ts'

import { createRandomUser, expect, loginUser, test } from '../../support/fixtures.ts'
import { openFile } from '../../support/filesUtils.ts'
import { expectViewerLoaded, getActiveMedia, getViewer } from '../../support/viewerUtils.ts'
import { uploadFile } from '../../support/webdav.ts'

// The preview size depends on the screen size, so keep it fixed while the viewport changes
const screen = { width: 1920, height: 1080 }

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

const getModalContainer = (page: Page) => getViewer(page).locator('.modal-container')

/**
 * Open image1.jpg in the viewer on a new page with the given viewport.
 *
 * @param browser the Playwright browser
 * @param user the user owning the image
 * @param viewport the viewport size of the new page
 */
async function openImage(browser: Browser, user: User, viewport: ViewportSize): Promise<Page> {
	const page = await browser.newPage({ viewport, screen })
	await loginUser(page, user)
	await page.goto('apps/files')
	await openFile(page, 'image1.jpg')
	await expectViewerLoaded(page)
	return page
}

test('Scales down an image with exactly the aspect ratio of the viewer', async ({ browser }) => {
	const user = await createRandomUser()
	await uploadFile(user, 'image1.jpg', 'image/jpeg')

	// Measure the space around the viewer content and the size of the loaded image
	const viewport = { width: 1280, height: 720 }
	const page = await openImage(browser, user, viewport)
	const { naturalWidth, naturalHeight } = await getActiveMedia(page, 'img').evaluate((img: HTMLImageElement) => ({
		naturalWidth: img.naturalWidth,
		naturalHeight: img.naturalHeight,
	}))
	const { clientWidth, clientHeight } = await getModalContainer(page).evaluate((el) => ({
		clientWidth: el.clientWidth,
		clientHeight: el.clientHeight,
	}))
	await page.close()

	// Size the viewer content area to the image aspect ratio, smaller than the image
	const divisor = gcd(naturalWidth, naturalHeight)
	const scale = Math.floor(Math.min(naturalHeight, 600) / (naturalHeight / divisor))
	expect(scale, 'the image aspect ratio must fit into the viewport').toBeGreaterThan(0)
	const width = scale * naturalWidth / divisor
	const height = scale * naturalHeight / divisor

	const fittedPage = await openImage(browser, user, {
		width: width + viewport.width - clientWidth,
		height: height + viewport.height - clientHeight,
	})
	const image = getActiveMedia(fittedPage, 'img')
	await expect(image).toHaveJSProperty('naturalWidth', naturalWidth)
	await expect(getModalContainer(fittedPage)).toHaveJSProperty('clientWidth', width)
	await expect(getModalContainer(fittedPage)).toHaveJSProperty('clientHeight', height)

	await expect(image).toHaveCSS('width', `${width}px`)
	await expect(image).toHaveCSS('height', `${height}px`)
	await fittedPage.close()
})
