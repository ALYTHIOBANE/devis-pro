// Navigateur : l'API synchrone de SQLite n'est pas disponible au démarrage (worker en cours de chargement),
// on utilise donc le localStorage du navigateur, avec la même interface.
const Storage = {
  getItemSync: (key: string): string | null => globalThis.localStorage?.getItem(key) ?? null,
  setItem: async (key: string, value: string) => {
    globalThis.localStorage?.setItem(key, value);
  },
};

export default Storage;
