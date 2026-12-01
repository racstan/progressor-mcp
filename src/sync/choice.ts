// Which projects sync (plan sync). An empty list means every project; otherwise only the keys in it.

/** Whether a project's plan syncs, given the chosen keys (empty = every project). */
export const isChosen = (list: string[], key: string): boolean => list.length === 0 || list.includes(key);

/** The list with a key added (from "every project" this gives just that one). */
export const addChosen = (list: string[], key: string): string[] => (list.includes(key) ? list : [...list, key]);

/** The list without a key. */
export const removeChosen = (list: string[], key: string): string[] => list.filter((k) => k !== key);
