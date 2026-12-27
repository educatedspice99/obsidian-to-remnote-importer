// SDK 0.0.46 wraps alias responses in PluginRem, discarding aliasId because
// the current client returns { aliasId, text } rather than a Rem with _id.
// Use the same permission-checked RPC transport without that response wrapper.
export async function confirmedAliasId(rem, text) {
  const raw = typeof rem.call === 'function';
  const alias = raw ? await rem.call('getOrCreateAliasWithText', { aliasText: [text] })
    : await rem.getOrCreateAliasWithText([text]);
  const id = alias?.aliasId ?? alias?._id;
  if (!id) throw new Error('RemNote did not return an alias ID.');
  const aliases = raw ? await rem.call('getAliases') : await rem.getAliases();
  if (!Array.isArray(aliases) || !aliases.some(item => (item?.aliasId ?? item?._id) === id))
    throw new Error('RemNote did not confirm alias creation.');
  return id;
}

export function aliasIdForLabel(aliases, label) {
  if (!aliases || !label) return undefined;
  if (Object.hasOwn(aliases, label)) return aliases[label];
  const normalized = label.normalize('NFC').toLocaleLowerCase();
  const matches = Object.entries(aliases).filter(([name]) => name.normalize('NFC').toLocaleLowerCase() === normalized);
  const ids = [...new Set(matches.map(([, id]) => id))];
  return ids.length === 1 ? ids[0] : undefined;
}
