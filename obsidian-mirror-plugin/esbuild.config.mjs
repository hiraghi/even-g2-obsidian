import esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: ['obsidian', '@codemirror/view', '@codemirror/state'],
  format: 'cjs',
  platform: 'node',
  target: 'es2018',
  outfile: 'main.js',
});
