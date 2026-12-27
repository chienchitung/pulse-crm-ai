import { imageWithin } from './documents';
import { DriveError, driveClient } from './drive';
import { freshToken } from './googleAuth';
import { mainFolder } from './driveSync';

// Photos of business cards: made small enough to read, and kept on the user's own Drive.

const CARDS_FOLDER = '名片';
/** Enough for the small print on a card, at a few hundred KB. */
const CARD_SIDE = 1800;
const CARD_BYTES = 1_200_000;

export const prepareCard = (file: File): Promise<File | null> => imageWithin(file, CARD_SIDE, 800, CARD_BYTES);

/** Saves the photo in "PulseCRM AI/名片" on the user's Drive. */
export const saveCard = async (photo: File, name: string): Promise<{ id: string; link: string }> => {
  const token = await freshToken();
  if (!token) throw new DriveError('auth');
  const drive = driveClient(token);
  const folder = (await drive.list('cards'))[0]?.id ?? await drive.createFolder(CARDS_FOLDER, 'cards', await mainFolder(drive));
  const file = await drive.createPhoto(`${name.replace(/[\\/:*?"<>|\n]/g, ' ').trim()}.jpg`, folder, photo);
  return { id: file.id, link: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view` };
};
