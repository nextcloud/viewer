/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { User } from '@nextcloud/e2e-test-server'
import type { Page } from '@playwright/test'

import { readFileSync } from 'node:fs'
import { expect, setupFilesPage, test } from '../../support/fixtures.ts'
import { getRowForFile, openFile } from '../../support/filesUtils.ts'
import { getCloseButton, getEditButton, getViewer, getViewerName } from '../../support/viewerUtils.ts'
import { fixturePath, getFileContents } from '../../support/webdav.ts'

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

test.describe('Close the image editor after saving changes', () => {
	test('Does not ask to discard the saved changes', async ({ browser }) => {
		const { page, user } = await setupFilesPage(browser, [
			{ fixture: 'image1.jpg', mimeType: 'image/jpeg' },
		])

		// Routing disables the HTTP cache: a cached image makes the browser send
		// conditional headers on the overwrite check's HEAD, which fails with 412.
		await page.route('**/*', (route) => route.continue())

		await openFile(page, 'image1.jpg')
		await getEditButton(page).click()

		// Filerobot image editor (third-party) selectors.
		await page.locator('.FIE_flip-x-tool-button').click()
		await page.locator('.FIE_topbar-save-button').click()
		await page.locator('.SfxModal-Container button[color="primary"].SfxButton-root')
			.filter({ hasText: 'Save' })
			.click()

		const upload = page.waitForResponse((response) => response.request().method() === 'PUT'
			&& decodeURIComponent(new URL(response.url()).pathname).endsWith('/image1.jpg'))
		await page.getByRole('dialog', { name: 'Confirm overwrite' })
			.getByRole('button', { name: 'Overwrite' })
			.click()
		expect((await upload).ok()).toBe(true)
		await expect(page.getByText('Image saved')).toBeVisible()

		await page.locator('.FIE_topbar-close-button').click()
		await expect(page.locator('.FIE_root')).toHaveCount(0)
		await expect(page.getByText('Discard changes')).toHaveCount(0)
		await expect(getViewer(page)).toBeVisible()

		const saved = await getFileContents(user, '/image1.jpg')
		expect(saved.equals(readFileSync(fixturePath('image1.jpg')))).toBe(false)

		await getCloseButton(page).click()
		await page.close()
	})
})
