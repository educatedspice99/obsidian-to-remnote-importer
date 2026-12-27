// These are source metadata fields, not RemNote's automatic Created/Updated fields.
import { references } from './model.mjs';
export const propertyCode = name => `yaml-${Array.from(new TextEncoder().encode(name), b => b.toString(16).padStart(2, '0')).join('')}`;
export const propertyText = value => value == null ? '' : Array.isArray(value)
  ? value.map(propertyText).filter(Boolean).join('; ')
  : typeof value === 'object' ? Object.entries(value).map(([k, v]) => `${k}: ${propertyText(v)}`).join('; ')
  : String(value);

export function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(value)) return null;
  const day = value.slice(0, 10), [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.toISOString().slice(0, 10) !== day || !Number.isFinite(Date.parse(value))) return null;
  return day;
}
export const populated = v => v != null && propertyText(v).trim() !== '';
export const nativeField = name => /^(tags?|aliases|alias)$/i.test(name);
export function noteReference(value) {
  if (typeof value !== 'string') return false;
  const refs = references(value.trim());
  return refs.length === 1 && !refs[0].embed && refs[0].kind !== 'footnote' && refs[0].raw === value.trim()
    && !/^[a-z][a-z\d+.-]*:/i.test(refs[0].target)
    && !/\.(?:png|jpe?g|webp|gif|svg|pdf|m4a|mp3|aac|3gp|docx)(?:#|$)/i.test(refs[0].target);
}
const typeOf = v => typeof v === 'boolean' ? 'checkbox'
  : typeof v === 'number' && Number.isFinite(v) ? 'number'
  : dateValue(v) ? v.length === 10 ? 'date' : 'text'
  : noteReference(v) ? 'single_select'
  : typeof v === 'string' && /^https?:\/\/\S+$/i.test(v) ? 'url'
  : Array.isArray(v) && v.every(x => ['string', 'number', 'boolean'].includes(typeof x))
    && !v.some(x => typeof x === 'string' && (/^https?:\/\//i.test(x) || (references(x).length && !noteReference(x)))) ? 'multi_select'
  : 'text';

export function configureMetadata(plan, { timestampSource = 'yaml', createdKey = 'created', modifiedKey = 'modified' } = {}) {
  if (!['yaml', 'file', 'yaml-or-file'].includes(timestampSource)) throw new Error('Unknown timestamp source.');
  createdKey = createdKey.trim();
  modifiedKey = modifiedKey.trim();
  if (!createdKey || !modifiedKey || createdKey === modifiedKey) throw new Error('Choose two different timestamp property names.');
  if (nativeField(createdKey) || nativeField(modifiedKey)) throw new Error('Timestamp property names cannot be tags or aliases.');
  const warnings = [], notes = plan.notes.map(note => {
    const properties = { ...note.properties };
    for (const [kind, name] of [['created', createdKey], ['modified', modifiedKey]]) {
      const yaml = Object.hasOwn(properties, name) ? properties[name] : undefined;
      if (timestampSource !== 'file' && populated(yaml) && !dateValue(yaml)) {
        delete properties[name];
        warnings.push({ path: note.path, kind: 'metadata', detail: `${name}: invalid source date; Date value left unset. Source files are unchanged.` });
        continue;
      }
      if (timestampSource === 'yaml') continue;
      if (timestampSource === 'yaml-or-file' && dateValue(yaml)) continue;
      const file = note.fileDates?.[kind];
      if (dateValue(file)) Object.defineProperty(properties, name, { value: file, enumerable: true, configurable: true, writable: true });
      else {
        delete properties[name];
        warnings.push({ path: note.path, kind: 'metadata', detail: `File ${kind} date unavailable; ${name} will be empty.` });
      }
    }
    return { ...note, properties };
  });
  const fields = [...new Set(notes.flatMap(n => Object.keys(n.properties)))].filter(name => !nativeField(name)).sort().flatMap(name => {
    const values = notes.filter(n => Object.hasOwn(n.properties, name)).map(n => n.properties[name]).filter(populated);
    if (!values.length) return [];
    const types = new Set(values.map(typeOf));
    const type = types.size === 1 ? [...types][0]
      : [...types].every(type => ['single_select', 'multi_select'].includes(type)) ? 'multi_select' : 'text';
    const select = ['single_select', 'multi_select'].includes(type);
    const items = select ? values.flatMap(value => Array.isArray(value) ? value : [value]) : [];
    const hasLinks = items.some(noteReference);
    // Source timestamps use a single native Date field, as requested. Its value
    // references the source calendar day; custom Date fields do not retain time.
    return [{ name, code: propertyCode(name), type: [createdKey, modifiedKey].includes(name) && values.every(dateValue) ? 'date' : type,
      ...(select ? { selectSourceType: hasLinks ? 'any' : 0,
        options: [...new Set(items.filter(value => !noteReference(value)).map(String).filter(value => value.trim()))].sort() } : {}) }];
  });
  return { ...plan, notes, metadata: { fields, timestampSource, createdKey, modifiedKey },
    issues: [...(plan.issues ?? []), ...warnings], fingerprint: `${plan.fingerprint}:metadata-v3:${JSON.stringify({ timestampSource, createdKey, modifiedKey,
      ...(timestampSource !== 'yaml' ? { fileDates: notes.map(n => n.fileDates) } : {}) })}` };
}

export async function metadataSchemaCode(fields) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields)));
  return `obsidian-metadata-v4-${Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')}`;
}

export const fieldsForNote = (plan, note) => plan.metadata.fields.filter(field => Object.hasOwn(note.properties, field.name) && populated(note.properties[field.name]));
