import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Écrit un fichier texte dans le cache puis ouvre la feuille de partage (e-mail, WhatsApp, Drive…). */
export async function shareTextFile(name: string, content: string, mimeType: string, uti: string, dialogTitle: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Le partage de fichiers n’est pas disponible sur cet appareil.');
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType, UTI: uti, dialogTitle });
}
