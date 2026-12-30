/** The endings, or whole names, of the files that each drawing in file-icons.svg stands for. */
const types = {
  typescript: 'ts mts cts',
  'typescript-react': 'tsx',
  javascript: 'js mjs cjs',
  'javascript-react': 'jsx',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  html: 'html htm',
  css: 'css',
  sass: 'scss sass',
  less: 'less',
  json: 'json jsonl ndjson json5',
  yaml: 'yaml yml',
  toml: 'toml',
  xml: 'xml',
  config: 'ini conf cfg env',
  csv: 'csv tsv',
  database: 'sql db sqlite',
  markdown: 'md markdown mdx',
  text: 'txt',
  log: 'log',
  pdf: 'pdf',
  'ms-word': 'doc docx',
  'ms-excel': 'xls xlsx',
  'ms-powerpoint': 'ppt pptx',
  jupyter: 'ipynb',
  diff: 'diff patch',
  license: 'license',
  image: 'png jpg jpeg gif webp avif bmp ico heic',
  svg: 'svg',
  video: 'mp4 webm mov m4v',
  audio: 'mp3 wav ogg m4a flac aac',
  font: 'woff woff2 ttf otf',
  '3d': 'glb gltf obj stl',
  python: 'py',
  bash: 'sh bash zsh',
  go: 'go',
  rust: 'rs',
  java: 'java',
  kotlin: 'kt kts',
  swift: 'swift',
  c: 'c h',
  cpp: 'cpp cc hpp',
  csharp: 'cs',
  ruby: 'rb',
  php: 'php',
  lua: 'lua',
  r: 'r',
  graphql: 'graphql gql',
  docker: 'dockerfile',
  makefile: 'makefile',
  zip: 'zip gz tar tgz 7z rar',
  lock: 'lock',
}
const icons = new Map(
  Object.entries(types).flatMap(([icon, names]) => names.split(' ').map((name) => [name, icon])),
)

export function FileIcon({ path }: { path: string }) {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const icon = icons.get(name.slice(name.lastIndexOf('.') + 1)) ?? 'file'
  return (
    <svg aria-hidden="true">
      <use href={`/file-icons.svg#${icon}`} />
    </svg>
  )
}
