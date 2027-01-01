// Lightweight SillyTavern runtime mock for standalone Node ESM tests
export function installStMock({ chat = [], characters = [] } = {}) {
  const ctx = {
    chatId: 'test-chat-v4513',
    chat: [...chat],
    characters: [...characters],
    characterId: 0,
    name1: '玩家',
    name2: '林夕',
    chatMetadata: {},
    extensionSettings: {},
    saveMetadata: async () => {},
    saveSettingsDebounced: () => {},
    setExtensionPrompt: () => {},
  };
  globalThis.SillyTavern = { getContext: () => ctx };
  globalThis.window = globalThis.window || globalThis;
  globalThis.localStorage = globalThis.localStorage || {
    _m: new Map(),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  return ctx;
}
