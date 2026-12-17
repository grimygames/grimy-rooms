// Automatically discovers any PNG/WebP dropped into src/assets/ with zero 404s
const artModules = import.meta.glob(
  [
    '../assets/avatars/*.{png,webp}',
    '../assets/floors/*.{png,webp}',
    '../assets/props/*.{png,webp}'
  ],
  {
    eager: true,
    query: '?url',
    import: 'default'
  }
);

const customArtMap = new Map();

for (const [filePath, url] of Object.entries(artModules)) {
  const fileName = filePath.split('/').pop() || '';
  const key = fileName.replace(/\.(png|webp)$/i, '');
  if (key && typeof url === 'string') {
    customArtMap.set(key, url);
  }
}

export function getCustomArtEntries() {
  return Array.from(customArtMap.entries());
}

export function getCustomArtUrl(key) {
  return customArtMap.get(key) || null;
}