import assert from 'node:assert/strict';
export function sdk() {
  let kb = 'obsidian-import-test';
  const rems = new Map(), local = new Map(), powerups = new Map(), slots = new Map(), schemas = new Map();
  const create = async () => {
    const rem = { _id: `rem-${rems.size}`, text: [], children: [], powerups: new Set(), properties: {}, aliases: [], tags: new Set(), included: [],
      setText: async value => { rem.text = value; },
      setBackText: async value => { rem.backText = value; },
      setParent: async (id, position) => {
        if (rem.parent) rems.get(rem.parent).children = rems.get(rem.parent).children.filter(x => x !== rem._id);
        rem.parent = id; const children = rems.get(id).children;
        children.splice(position ?? children.length, 0, rem._id);
      },
      getParentRem: async () => rems.get(rem.parent),
      setIsListItem: async value => { rem.numbered = value; },
      setIsCardItem: async value => { rem.cardItem = value; },
      setIsDocument: async value => { rem.document = value; },
      setType: async value => {
        assert.ok(value === 'DEFAULT_TYPE' || value === 1 || value === 2, 'RemNote accepts DEFAULT_TYPE, 1, or 2');
        rem.type = value === 'DEFAULT_TYPE' ? 0 : value;
      },
      setIsFolder: async value => { rem.folder = value; },
      setFontSize: async value => { rem.fontSize = value; },
      setIsQuote: async value => { rem.quote = value; },
      setIsCollapsed: async (value, portalId) => { assert.ok(portalId, 'SDK requires portalId'); rem.collapsed = value; },
      setTodoStatus: async value => { rem.todo = value; },
      addPowerup: async code => { rem.powerups.add(code); },
      setPowerupProperty: async (code, slot, value) => { rem.properties[slots.get(`${code}:${slot}`)?._id ?? `${code}:${slot}`] = value; },
      getPowerupProperty: async (code, slot) => (rem.properties[slots.get(`${code}:${slot}`)?._id ?? `${code}:${slot}`] ?? []).join(''),
      addTag: async id => { rem.tag = id; rem.tags.add(id); },
      setTagPropertyValue: async (id, value) => { rem.properties[id] = value; },
      getOrCreateAliasWithText: async value => {
        rem.alias = value;
        let alias = rem.aliases.find(a => a.text.join('') === value.join(''));
        if (!alias) { alias = { aliasId: `alias-${rem._id}-${rem.aliases.length}`, text: value }; rem.aliases.push(alias); }
        return alias;
      },
      getAliases: async () => rem.aliases,
      addToPortal: async portal => { const p = typeof portal === 'string' ? rems.get(portal) : portal; if (!p.included.includes(rem._id)) p.included.push(rem._id); },
      getPortalDirectlyIncludedRem: async () => rem.included.map(id => rems.get(id)),
      expand: async () => { rem.expanded = true; },
      setPracticeDirection: async value => { rem.direction = value; },
      getChildrenRem: async () => rem.children.map(id => rems.get(id)),
    };
    rems.set(rem._id, rem); return rem;
  };
  const plugin = {
    date: { getDailyDoc: async date => {
      const rem = await create(); await rem.setText([`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`]); return rem;
    } },
    kb: { getCurrentKnowledgeBaseData: async () => ({ _id: kb, name: kb }) },
    storage: { getLocal: async key => structuredClone(local.get(key)),
      setLocal: async (key, value) => { local.set(key, structuredClone(value)); } },
    app: { waitForInitialSync: async () => {}, transaction: async callback => callback(), registerPowerup: async schema => {
      for (const slot of schema.options.slots) {
        assert.ok(slot.selectSourceType === undefined || slot.selectSourceType === 'any' || slot.selectSourceType === 'relation',
          'Installed RemNote accepts an omitted select source, any, or relation; numeric 0 is invalid');
      }
      schemas.set(schema.code, schema);
      if (!powerups.has(schema.code)) powerups.set(schema.code, await create());
      for (const slot of schema.options.slots) if (!slots.has(`${schema.code}:${slot.code}`)) {
        const rem = await create(); rem.schema = slot; slots.set(`${schema.code}:${slot.code}`, rem);
        for (const label of Object.values(slot.enumValues ?? {})) {
          const option = await create(); await option.setText([label]); await option.setParent(rem._id);
        }
      }
    } },
    powerup: { getPowerupByCode: async code => powerups.get(code), getPowerupSlotByCode: async (owner, code) => slots.get(`${owner}:${code}`) },
    rem: { createRem: create, findOne: async id => rems.get(id),
      findByName: async (name, parent) => [...rems.values()].find(r => (r.parent ?? null) === parent && r.text.join('') === name.join('')),
      createPortal: async () => { const rem = await create(); rem.portal = true; return rem; } },
    richText: {
      parseFromMarkdown: async text => /^!\[\]\(data:/.test(text)
        ? [{ i: 'i', url: '%LOCAL_FILE%fixture.webp' }] : [text],
      image: url => ({ value: async () => [{ i: 'i', url }] }),
      audio: url => ({ value: async () => [{ i: 'a', url, onlyAudio: true }] }),
      code: (text, language) => ({ value: async () => [{ i: 'm', text, code: language }] }),
      toHTML: async rich => `<span data-test-rich="${encodeURIComponent(JSON.stringify(rich))}">${rich.map(p => typeof p === 'string' ? p : p.text ?? '').join('')}</span>`,
      parseAndInsertHtml: async (html, parent) => {
        const table = await create(); table.html = html; await table.setParent(parent._id);
        const values = [...html.matchAll(/data-test-rich="([^"]+)"/g)].map(m => JSON.parse(decodeURIComponent(m[1])));
        for (const value of values.length ? values : [['Table cell']]) {
          const cell = await create(); await cell.setText(value); await cell.setParent(table._id);
        }
      },
    },
  };
  return { plugin, rems, slots, schemas, local, switchKb: value => { kb = value; } };
}
