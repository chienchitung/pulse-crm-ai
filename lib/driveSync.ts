import { Customer } from '../types';
import { Drive, DriveError, DriveFile, Subfolder } from './drive';
import { exportJSON, readCustomers } from './storage';
import { mergeRemote, snapshotOf } from './sync';

const FOLDER_NAME = 'PulseCRM AI';
const FILE_NAME = 'PulseCRM AI 客戶資料.json';
const BACKUP_PREFIX = 'PulseCRM AI 備份 ';
/** What the same files were called before the product was renamed. */
const OLD_FOLDER_NAME = 'Pulse CRM';
const OLD_FILE_NAME = 'Pulse CRM 客戶資料.json';
const OLD_BACKUP_PREFIX = 'Pulse CRM 備份 ';
export const BACKUPS_KEPT = 14;

/** The list as it was when this browser and Drive last agreed, and which revision of the file that was. */
export interface DriveBase { rev: string; customers: Customer[] }

export interface SyncInput {
  fileId?: string;
  base: DriveBase | null;
  local: Customer[];
  today: string;
  /** The day the last backup was made, if this browser knows. */
  backupDay?: string;
}
export interface SyncResult { file: DriveFile; base: DriveBase; backupDay?: string }

const sameList = (a: Customer[], b: Customer[]) => JSON.stringify(a) === JSON.stringify(b);

/** Never merges a file it cannot fully read: whatever was left out would then be written back as deleted. */
const readRemote = (text: string): Customer[] => {
  const read = readCustomers(text);
  let version: unknown;
  try { version = JSON.parse(text)?.version; } catch { /* reported below */ }
  if (!read || read.rejected || (typeof version === 'number' && version > 1)) throw new DriveError('unreadable');
  return read.customers;
};

export const mainFolder = async (drive: Drive) => (await drive.list('folder'))[0]?.id ?? drive.createFolder(FOLDER_NAME);

const SUBFOLDERS: Record<Subfolder, string> = { cards: '名片', documents: '文件', backups: '備份' };
/** A folder inside the main one, made when it is first needed. */
export const folderFor = async (drive: Drive, kind: Subfolder) =>
  (await drive.list(kind))[0]?.id ?? await drive.createFolder(SUBFOLDERS[kind], kind, await mainFolder(drive));

/** Gives files from before the product was renamed their new names. Names the user chose are left alone. */
const updateNames = async (drive: Drive, file: DriveFile) => {
  if (file.name !== OLD_FILE_NAME) return;
  for (const f of await drive.list('folder')) if (f.name === OLD_FOLDER_NAME) await drive.rename(f.id, FOLDER_NAME);
  for (const b of await drive.list('backup')) if (b.name.startsWith(OLD_BACKUP_PREFIX)) await drive.rename(b.id, BACKUP_PREFIX + b.name.slice(OLD_BACKUP_PREFIX.length));
  await drive.rename(file.id, FILE_NAME); // last, so that an interrupted run is finished by the next sync
};

/** Copies the file before the day's first change to it into "備份", and keeps the latest copies. */
const backUp = async (drive: Drive, file: DriveFile, today: string) => {
  const name = `${BACKUP_PREFIX}${today}.json`;
  const backups = await drive.list('backup');
  const main = await mainFolder(drive);
  const folder = await folderFor(drive, 'backups');
  // Backups used to be next to the customer file. Those the user moved elsewhere stay there.
  for (const b of backups) if (b.parents?.includes(main)) await drive.move(b.id, main, folder);
  if (backups.some(b => b.name === name)) return;
  await drive.backup(file.id, name, folder);
  for (const old of backups.slice(0, Math.max(0, backups.length + 1 - BACKUPS_KEPT))) await drive.trash(old.id);
};

/**
 * Brings this browser and the Drive file together: edits made on either side since they last agreed
 * are kept. Drive cannot refuse a write based on an outdated revision, so the revision is checked
 * right before writing; Drive's own version history covers the split second in between.
 */
export const syncWithDrive = async (drive: Drive, input: SyncInput): Promise<SyncResult> => {
  const { base, local, today } = input;
  let { backupDay } = input;
  const locate = async () => (input.fileId ? await drive.get(input.fileId) : null) ?? (await drive.list('customers'))[0];
  let file = await locate();
  if (!file) {
    file = await drive.create(FILE_NAME, await mainFolder(drive), exportJSON(local));
    return { file, base: { rev: file.headRevisionId, customers: local }, backupDay };
  }

  // Only the names: a failure here must not keep the user's work from being saved.
  try { await updateNames(drive, file); } catch (err) { if (err instanceof DriveError && err.problem === 'auth') throw err; }

  for (let attempt = 0; ; attempt++) {
    const remote = base && base.rev === file.headRevisionId ? base.customers : readRemote(await drive.read(file.id));
    const merged = mergeRemote(snapshotOf(base?.customers ?? []), local, remote);
    if (sameList(merged, remote)) return { file, base: { rev: file.headRevisionId, customers: remote }, backupDay };

    if (backupDay !== today) {
      // A failed backup must not keep the user's work from being saved.
      try { await backUp(drive, file, today); backupDay = today; } catch (err) { if (err instanceof DriveError && err.problem === 'auth') throw err; }
    }
    const now = await drive.get(file.id);
    if (now && now.headRevisionId !== file.headRevisionId && attempt < 3) { file = now; continue; } // another device saved meanwhile
    if (!now) throw new DriveError('other', 'The file was removed during the sync');
    const written = await drive.write(file.id, exportJSON(merged));
    return { file: written, base: { rev: written.headRevisionId, customers: merged }, backupDay };
  }
};
