/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { User } from '@nextcloud/e2e-test-server'
import type { Page } from '@playwright/test'

import { readJpegInfo } from '../../support/exif.ts'
import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import { getRowForFile, openFile } from '../../support/filesUtils.ts'
import { getCloseButton, getEditButton, getViewer, getViewerName } from '../../support/viewerUtils.ts'
import { getFileContents } from '../../support/webdav.ts'

test.describe.serial('Open the new saved as image', () => {
	let page: Page
	let user: User

	test.beforeAll(async ({ browser }) => {
		({ page, user } = await setupFilesPage(browser, [
			{ fixture: 'image1.jpg', mimeType: 'image/jpeg' },
			// Cameras name their files in uppercase
			{ fixture: 'image1.jpg', mimeType: 'image/jpeg', target: '/ABC1234.JPG' },
			{ fixture: 'image1.jpg', mimeType: 'image/jpeg', target: '/ABC1234.JPEG' },
		]))
	})

	test.afterAll(async () => {
		await page.close()
	})

	test('See images in the list', async () => {
		await expect(getRowForFile(page, 'image1.jpg')).toContainText('image1 .jpg')
	})

	test('Open the viewer on file click', async () => {
		await openFile(page, 'image1.jpg')
		await expect(getViewer(page)).toBeVisible()
	})

	test('Open the image editor', async () => {
		await getEditButton(page).click()
	})

	test('Save the image', async () => {
		// Filerobot image editor (third-party) selectors.
		await page.locator('.FIE_topbar-save-button').click()
		const nameInput = page.locator('input[type="text"].SfxInput-Base')
		await nameInput.clear()
		await nameInput.fill('imageSave')
		await page.locator('.SfxModal-Container button[color="primary"].SfxButton-root')
			.filter({ hasText: 'Save' })
			.click()
		await page.locator('.FIE_topbar-close-button').click()

		await expect(getViewerName(page)).toContainText('imageSave.jpg')
		await getCloseButton(page).click()
	})

	test('See the new saved image in the list', async () => {
		await expect(getRowForFile(page, 'imageSave.jpg')).toContainText('imageSave .jpg')
	})

	for (const [sourceName, savedName] of [
		['ABC1234.JPG', 'imageSaveUppercase.JPG'],
		['ABC1234.JPEG', 'imageSaveUppercase.JPEG'],
	] as const) {
		test(`Save ${sourceName} as a JPEG`, async () => {
			await openFile(page, sourceName)
			await getEditButton(page).click()
			await page.locator('.FIE_topbar-save-button').click()

			const nameInput = page.locator('input[type="text"].SfxInput-Base')
			await nameInput.clear()
			await nameInput.fill(savedName.slice(0, savedName.lastIndexOf('.')))

			const upload = page.waitForResponse((response) => response.request().method() === 'PUT'
				&& decodeURIComponent(new URL(response.url()).pathname).endsWith(`/${savedName}`))
			await page.locator('.SfxModal-Container button[color="primary"].SfxButton-root')
				.filter({ hasText: 'Save' })
				.click()

			expect((await upload).ok()).toBe(true)

			// JPEG magic bytes, not PNG's
			const saved = await getFileContents(user, `/${savedName}`)
			expect(saved.subarray(0, 2)).toEqual(Buffer.from([0xFF, 0xD8]))

			await page.locator('.FIE_topbar-close-button').click()
			await getCloseButton(page).click()
		})
	}
})

test.describe('Keep the metadata of an edited JPEG', () => {
	test('Save a JPEG with Exif data as a new file', async ({ browser }) => {
		// 400x200 pixels with Orientation 6 (rotate 90° clockwise to display)
		const { page, user } = await setupFilesPage(browser, [
			{ fixture: 'image-exif.jpg', mimeType: 'image/jpeg' },
		])

		await openFile(page, 'image-exif.jpg')
		await getEditButton(page).click()
		await page.locator('.FIE_topbar-save-button').click()

		const nameInput = page.locator('input[type="text"].SfxInput-Base')
		await nameInput.clear()
		await nameInput.fill('image-exif-edited')

		const upload = page.waitForResponse((response) => response.request().method() === 'PUT'
			&& new URL(response.url()).pathname.endsWith('/image-exif-edited.jpg'))
		await page.locator('.SfxModal-Container button[color="primary"].SfxButton-root')
			.filter({ hasText: 'Save' })
			.click()
		expect((await upload).ok()).toBe(true)

		const { width, height, tags, thumbnailIfd } = readJpegInfo(await getFileContents(user, '/image-exif-edited.jpg'))
		// Make, Model and DateTimeOriginal
		expect(tags.get(0x010F)).toBe('Nextcloud')
		expect(tags.get(0x0110)).toBe('Viewer Test Camera')
		expect(tags.get(0x9003)).toBe('2024:01:02 03:04:05')
		// The saved pixels are upright, so the orientation must not rotate them again
		expect(height).toBeGreaterThan(width)
		expect(tags.get(0x0112)).toBe(1)
		// PixelXDimension and PixelYDimension
		expect(tags.get(0xA002)).toBe(width)
		expect(tags.get(0xA003)).toBe(height)
		// The thumbnail showed the unedited image
		expect(thumbnailIfd).toBe(0)

		await page.close()
	})
})
