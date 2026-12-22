// The audio store: the visitor's recording as a Blob in IndexedDB, keyed by Project id, so
// a reload keeps it. The audio never leaves the browser. See design.md "Project data".

/**
 * Keeps one audio Blob per Project in IndexedDB database "grumble", store "audio".
 *
 * Every method returns a Promise and rejects with an Error whose message is fit to show
 * the visitor.
 */
export class AudioStore {
  static DB_NAME = "grumble";
  static STORE = "audio";

  /**
   * :param factory: An IDBFactory. Defaults to globalThis.indexedDB. For tests.
   */
  constructor(factory = globalThis.indexedDB) {
    this.factory = factory;
    this.db = null;
  }

  /** :return: A Promise of the open database. */
  open() {
    if (this.db) return Promise.resolve(this.db);
    if (!this.factory) return Promise.reject(new Error("This browser cannot keep the audio between visits."));
    return new Promise((resolve, reject) => {
      const request = this.factory.open(AudioStore.DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(AudioStore.STORE);
      request.onsuccess = () => {
        this.db = request.result;
        this.db.onclose = () => { this.db = null; };
        resolve(this.db);
      };
      request.onerror = () => reject(new Error("This browser could not open its audio storage."));
      request.onblocked = () => reject(new Error("The audio storage is in use by another tab."));
    });
  }

  /**
   * Keep the audio of a Project, replacing an earlier one.
   *
   * :param id: The Project's id.
   * :param blob: The audio file.
   */
  async put(id, blob) {
    await this.run("readwrite", (store) => store.put(blob, id), "This browser could not save the audio.");
  }

  /**
   * :param id: The Project's id.
   * :return: The audio Blob, or null when there is none.
   */
  async get(id) {
    const blob = await this.run("readonly", (store) => store.get(id), "This browser could not read the saved audio.");
    return blob ?? null;
  }

  /** Remove the audio of a Project. Removing what is not there is fine. */
  async delete(id) {
    await this.run("readwrite", (store) => store.delete(id), "This browser could not delete the saved audio.");
  }

  run(mode, work, failure) {
    return this.open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(AudioStore.STORE, mode);
      const request = work(tx.objectStore(AudioStore.STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error(failure));
    }));
  }
}
