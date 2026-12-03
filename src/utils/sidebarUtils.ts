/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { isRTL } from '@nextcloud/l10n'

/**
 * Width left for the viewer next to the opened Files sidebar.
 *
 * The sidebar sits on the inline-end side of the page: on the right in
 * left-to-right languages and on the left in right-to-left ones. The viewer
 * modal is anchored on the inline-start side, so it may take everything
 * between that edge of the viewport and the sidebar.
 *
 * @param sidebar the sidebar element
 * @param rtl whether the page is laid out right-to-left
 * @return the available width in pixels
 */
export function getViewerWidthBesideSidebar(sidebar: Element, rtl: boolean = isRTL()): number {
	const { left, right } = sidebar.getBoundingClientRect()
	return Math.max(0, rtl ? window.innerWidth - right : left)
}
