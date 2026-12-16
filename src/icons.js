export function icon(id) {
  if (id === 'blank') return '';
  const source = new URL(`./assets/cards/${id}.svg`, import.meta.url);
  return `<img src="${source.href}" alt="" draggable="false">`;
}
