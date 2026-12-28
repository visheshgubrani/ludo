const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const engineForbiddenDirs = ['app', 'screens', 'components', 'state', 'storage', 'theme'];

const engineForbiddenPatterns = [
  {
    group: [
      'react',
      'react/*',
      'react-dom',
      'react-native',
      'react-native/*',
      'react-native-*',
      '@react-native*',
      'expo',
      'expo-*',
      '@expo/*',
    ],
    message: 'src/engine/ must stay pure TypeScript with zero React, React Native, or Expo imports.',
  },
  {
    group: [
      'node:*',
      'assert',
      'buffer',
      'child_process',
      'cluster',
      'crypto',
      'dgram',
      'dns',
      'events',
      'fs',
      'fs/*',
      'http',
      'http2',
      'https',
      'net',
      'os',
      'path',
      'process',
      'readline',
      'stream',
      'timers',
      'tls',
      'url',
      'util',
      'worker_threads',
      'zlib',
    ],
    message: 'src/engine/ must stay runtime-agnostic with zero Node.js built-in imports.',
  },
  {
    group: engineForbiddenDirs.flatMap((dir) => [
      `@/${dir}`,
      `@/${dir}/*`,
      `src/${dir}`,
      `src/${dir}/*`,
      `../${dir}`,
      `../${dir}/*`,
      `../**/${dir}`,
      `../**/${dir}/*`,
    ]),
    message: 'src/engine/ must not import from UI, state, storage, or theme modules.',
  },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  {
    files: ['src/engine/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: engineForbiddenPatterns,
        },
      ],
    },
  },
]);
