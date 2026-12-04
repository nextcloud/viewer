/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { devices } from '@playwright/test'
import { createRandomUser, expect, loginUser, test } from '../support/fixtures.ts'
import { openFile } from '../support/filesUtils.ts'
import { expectViewerLoaded, getViewer } from '../support/viewerUtils.ts'
import { uploadFile } from '../support/webdav.ts'

test.use({ ...devices['Pixel 7'] })

test('Content taller than the viewer is not pushed under the header', async ({ page }) => {
	const user = await createRandomUser()
	await uploadFile(user, 'image1.jpg', 'image/jpeg')
	await loginUser(page, user)
	await page.goto('apps/files')

	await openFile(page, 'image1.jpg')
	await expectViewerLoaded(page)

	// Handlers sized with 100vh (e.g. Text) overflow the viewer on mobile
	// browsers, where 100vh includes the collapsible address bar.
	await page.addStyleTag({ content: '.viewer .viewer__file--active { height: calc(100vh - var(--header-height) + 56px) !important; }' })
	await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)))

	const header = await getViewer(page).locator('.modal-header').boundingBox()
	const content = await getViewer(page).locator('.viewer__file--active').boundingBox()
	expect(content!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
})
