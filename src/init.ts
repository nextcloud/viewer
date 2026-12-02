/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import type { IHandler } from './api_package/index.ts'

import { registerViewerAction } from './files_actions/viewerAction'
import ViewerService from './services/Viewer.js'

// Register the files action
registerViewerAction()

// Init Viewer Service
window.OCA = window.OCA ?? {}
window.OCA.Viewer = new ViewerService()
window.OCA.Viewer.version = appVersion

/**
 * Registers handlers as soon as they are queued, so OCA.Viewer.mimetypes is complete
 * before the files app evaluates the enabled() callback of the file action.
 * The init scripts queueing them can also run after this one, e.g. on public shares.
 */
class HandlerQueue extends Map<string, IHandler> {

	set(id: string, handler: IHandler) {
		super.set(id, handler)
		if (!window.OCA.Viewer.availableHandlers.some((h) => h.id === id)) {
			window.OCA.Viewer.registerHandler(handler)
		}
		return this
	}

}

window._oca_viewer_handlers = new HandlerQueue(window._oca_viewer_handlers ?? [])
