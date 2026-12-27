import { Customer, DriveLink } from '../types';
import { imageWithin } from './documents';
import { Drive, DriveError, driveClient } from './drive';
import { freshToken } from './googleAuth';
import { mainFolder } from './driveSync';

// Files that belong to a customer: photos of business cards and documents that were read.
// They are kept on the user's own Drive, and go to its trash together with the customer or log entry.

const FOLDERS = { cards: '名片', documents: '文件' } as const;
/** Enough for the small print on a card, at a few hundred KB. */
const CARD_SIDE = 1800;
const CARD_BYTES = 1_200_000;

export const prepareCard = (file: File): Promise<File | null> => imageWithin(file, CARD_SIDE, 800, CARD_BYTES);

const connect = async () => {
  const token = await freshToken();
  if (!token) throw new DriveError('auth');
  return driveClient(token);
};
const folderFor = async (drive: Drive, kind: keyof typeof FOLDERS) =>
  (await drive.list(kind))[0]?.id ?? await drive.createFolder(FOLDERS[kind], kind, await mainFolder(drive));
const linkTo = (file: { id: string; webViewLink?: string }) => ({ id: file.id, link: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view` });

/** Saves the photo in "PulseCRM AI/名片" on the user's Drive. */
export const saveCard = async (photo: File, name: string): Promise<{ id: string; link: string }> => {
  const drive = await connect();
  return linkTo(await drive.createPhoto(`${name.replace(/[\\/:*?"<>|\n]/g, ' ').trim()}.jpg`, await folderFor(drive, 'cards'), photo));
};

/** Saves the original file, under its own name, in "PulseCRM AI/文件" on the user's Drive. */
export const saveDocument = async (file: File): Promise<DriveLink> => {
  const drive = await connect();
  return { ...linkTo(await drive.createDocument(file, await folderFor(drive, 'documents'))), name: file.name };
};

/** The Drive files that go away with these customers. */
export const filesOf = (customers: Customer[]): string[] =>
  customers.flatMap(c => [c.card?.id, ...c.interactions.map(i => i.file?.id)]).filter((id): id is string => !!id);

/** Moves files to the trash of the user's Drive, or back out of it. */
export const setTrashed = async (ids: string[], trashed: boolean) => {
  const drive = await connect();
  for (const id of ids) await (trashed ? drive.trash(id) : drive.untrash(id));
};
