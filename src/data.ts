import type { CommandFolder, CommandTemplate } from './types'
import { COMMAND_TEMPLATE_APPEND_CR_DEFAULT } from './mechanics'

/**
 * Clean release data (issue #14).
 *
 * The published build must not seed demo commands or folders: a fresh install
 * starts with an empty personal workspace. The record shape below is kept in
 * the type system and in `hydrate*`, so profiles exported by older builds and
 * the native command store still import correctly.
 */
export const COMMAND_TEMPLATES: CommandTemplate[] = []

/** Native folder records (command-folders.json); a fresh profile has none. */
export const COMMAND_FOLDER_RECORDS: CommandFolder[] = []

export function commandFolderName(folders: readonly CommandFolder[], id: string): string {
  return folders.find((folder) => folder.id === id)?.name ?? '未分类'
}

/**
 * Migrates the pre-native shape (a free-text `folder` name) to the native
 * parentId record and fills the two fields the earlier build did not store.
 * Profiles created before the clean-data change still contain their commands,
 * so nothing a person actually saved is discarded.
 */
export function hydrateCommandTemplates(
  stored: readonly (CommandTemplate & { folder?: string })[],
): CommandTemplate[] {
  return stored.map((command, index) => {
    const legacyFolder = COMMAND_FOLDER_RECORDS.find((folder) => folder.name === command.folder)
    return {
      ...command,
      parentId: command.parentId ?? legacyFolder?.id ?? '',
      order: Number.isFinite(command.order) ? command.order : index + 1,
      appendCarriageReturn: command.appendCarriageReturn ?? COMMAND_TEMPLATE_APPEND_CR_DEFAULT,
    }
  })
}

export function hydrateCommandFolders(
  stored: readonly (CommandFolder & { count?: number })[],
): CommandFolder[] {
  return stored
    .filter((folder) => folder.id && folder.id !== 'all')
    .map((folder, index) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId ?? '',
      order: Number.isFinite(folder.order) ? folder.order : index + 1,
    }))
}

export const LOG_LEVEL_COLORS: Record<string, string> = {
  INFO: '#38bdf8',
  WARN: '#ffcc00',
  ERROR: '#ff5f57',
  DEBUG: '#b06dff',
  TRACE: '#808080',
}
