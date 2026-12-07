// Aplatit un message "chat" Minecraft (string, objet JSON ou texte JSON) en texte brut
function chatText(x) {
  if (x == null) return '';
  if (typeof x === 'string') {
    const t = x.trim();
    if (t.startsWith('{') || t.startsWith('[')) { try { return chatText(JSON.parse(t)); } catch { /* texte brut */ } }
    return x.replace(/§./g, '');
  }
  if (Array.isArray(x)) return x.map(chatText).join('');
  let out = '';
  if (typeof x.text === 'string') out += x.text;
  if (typeof x.translate === 'string' && !out) out += x.translate;
  if (x.value !== undefined) out += chatText(x.value);
  if (x.extra) out += chatText(x.extra);
  if (x.with) out += ' ' + chatText(x.with);
  return out.replace(/§./g, '');
}
module.exports = { chatText };
